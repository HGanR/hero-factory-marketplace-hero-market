import "server-only";

import { sql } from "drizzle-orm";

import {
  parseSkipperDatabaseInteger
} from "./skipper-database-integer";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";


import {
  SKIPPER_EMAIL_CONSENT_VERSION
} from "@/lib/marketplace/skipper-email-verification-store";

export type SkipperCampaignAuthorization = {
  campaignRequestId: string;
  authorizedBy: number;
  authorityGeneration: string;
  authorizedAfter: number;
  enrolledAfter: number;
  effectiveAfter: number;
  mode: "autonomous";
};

/**
 * Read-only pending-account campaign authorization gate.
 *
 * Does not grant authority, claim work, approve accounts,
 * or transmit correspondence.
 *
 * Must be rechecked immediately before execution.
 */
export async function getActiveSkipperCampaignAuthorization(
  campaignRequestId: string,
  memberId: number,
  recipientEmail: string,
  signal?: AbortSignal
): Promise<SkipperCampaignAuthorization | null> {

  if (
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED !== "true" ||
    process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED !== "true"
  ) return null;

  if (
    !isSkipperAuthorityGeneration(campaignRequestId)
  ) return null;

  if (
    !Number.isSafeInteger(memberId) ||
    memberId <= 0
  ) return null;

  if (
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 254 ||
    recipientEmail !== recipientEmail.trim().toLowerCase() ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(recipientEmail)
  ) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  signal?.throwIfAborted();

  try {
    const [rows] = await withSkipperCommercialDb(
      db => db.execute(sql`
        SELECT
          s.requestId AS campaignRequestId,
          a.authorizedBy,
          a.authorityGeneration,
          UNIX_TIMESTAMP(a.authorizedAt)
            AS authorizedAfter,
          UNIX_TIMESTAMP(e.enrolledAt)
            AS enrolledAfter

        FROM skipper_autonomous_correspondence_authorizations a

        INNER JOIN skipper_campaign_authority_bindings b
          ON b.authorityGeneration = a.authorityGeneration

        INNER JOIN skipper_campaign_scopes s
          ON s.requestId = b.requestId

        INNER JOIN skipper_governance_requests g
          ON g.requestId = s.requestId

        INNER JOIN skipper_campaign_recipient_snapshots snap
          ON snap.requestId = s.requestId

        INNER JOIN skipper_campaign_authority_bindings initialBinding
          ON initialBinding.authorityGeneration =
             snap.initialAuthorityGeneration
          AND initialBinding.requestId = s.requestId

        INNER JOIN skipper_campaign_recipients r
          ON r.requestId = s.requestId
          AND r.memberId = ${memberId}

        INNER JOIN skipper_registration_outreach_queue q
          ON q.memberId = r.memberId
          AND q.campaignRequestId = s.requestId

        INNER JOIN marketplace_users admin
          ON admin.id = a.authorizedBy

        INNER JOIN marketplace_users member
          ON member.id = ${memberId}

        INNER JOIN skipper_autonomous_correspondence_enrollments e
          ON e.memberId = member.id

        INNER JOIN skipper_correspondence_preferences p
          ON p.memberId = member.id

        INNER JOIN skipper_email_verifications v
          ON v.memberId = member.id

        WHERE a.workflow = 'registration_outreach'
          AND a.authorityKind = 'campaign'

          AND s.requestId = ${campaignRequestId}
          AND (
            (s.fingerprintVersion = 2 AND s.specialistConsultationEnabled IS NULL)
            OR (s.fingerprintVersion = 3
              AND s.specialistConsultationEnabled IS NOT NULL
              AND s.specialistConsultationEnabled IN (0, 1))
          )
          AND s.audience = 'pending_accounts'
          AND s.adminUserId = a.authorizedBy
          AND s.durationHours BETWEEN 1 AND 720
          AND s.repliesEnabled IN (0, 1)
          AND s.notificationsEnabled IN (0, 1)

          AND g.status = 'committed'
          AND g.action = 'grant'
          AND g.workflow = 'registration_outreach'
          AND g.adminUserId = s.adminUserId
          AND g.requestFingerprint = s.requestFingerprint
          AND g.auditId IS NOT NULL
          AND g.resolvedAt IS NOT NULL
          AND g.rejectionCode IS NULL
          AND g.resultingAuthorityGeneration =
              snap.initialAuthorityGeneration

          AND snap.recipientCount > 0
          AND snap.completedAt >= a.authorizedAt
          AND snap.completedAt <= g.resolvedAt
          AND g.resolvedAt <= UTC_TIMESTAMP()
          AND r.selectedAt >= a.authorizedAt
          AND r.selectedAt <= snap.completedAt

          AND TIMESTAMPDIFF(
            SECOND, a.authorizedAt, a.expiresAt
          ) = s.durationHours * 3600

          AND member.isApproved = 0
          AND BINARY r.recipientEmail =
              BINARY ${recipientEmail}

          AND q.status IN ('queued', 'processing')
          AND q.dueAt <= UTC_TIMESTAMP()
          AND q.createdAt >= e.enrolledAt

          AND BINARY admin.username = ${adminUsername}
          AND admin.isActive = 1
          AND admin.isApproved = 1

          AND a.revokedAt IS NULL
          AND a.suspendedAt IS NULL
          AND a.authorizedAt <= UTC_TIMESTAMP()
          AND a.expiresAt > UTC_TIMESTAMP()

          AND e.revokedAt IS NULL
          AND e.enrolledAt <= UTC_TIMESTAMP()
          AND e.consentVersion =
              ${SKIPPER_EMAIL_CONSENT_VERSION}

          AND p.suppressedAt IS NULL
          AND p.consentRecordedAt IS NOT NULL
          AND p.consentRecordedAt <= UTC_TIMESTAMP()
          AND p.consentRecordedAt = e.consentRecordedAt

          AND v.revokedAt IS NULL
          AND v.consumedAt IS NOT NULL
          AND v.createdAt <= v.consumedAt
          AND v.consumedAt < v.expiresAt
          AND v.consumedAt <= e.enrolledAt
          AND v.consentVersion = e.consentVersion

          AND e.consentRecordedAt <= v.createdAt

          AND BINARY member.email =
              BINARY ${recipientEmail}

          AND NOT EXISTS (
            SELECT 1
            FROM marketplace_users duplicateMember
            WHERE duplicateMember.id <> member.id
              AND BINARY LOWER(TRIM(duplicateMember.email)) =
                  BINARY ${recipientEmail}
          )

          AND BINARY e.recipientEmail =
              BINARY ${recipientEmail}

          AND BINARY p.recipientEmail =
              BINARY ${recipientEmail}

          AND BINARY v.recipientEmail =
              BINARY ${recipientEmail}

        LIMIT 2
      `),
      signal
    );

    signal?.throwIfAborted();

    if (
      !Array.isArray(rows) ||
      rows.length !== 1
    ) return null;

    if (
      !rows[0] ||
      typeof rows[0] !== "object" ||
      Array.isArray(rows[0])
    ) return null;

    const row = rows[0] as {
      campaignRequestId?: unknown;
      authorizedBy?: unknown;
      authorityGeneration?: unknown;
      authorizedAfter?: unknown;
      enrolledAfter?: unknown;
    };

    if (
      !isSkipperAuthorityGeneration(
        row.authorityGeneration
      )
    ) return null;

    if (
      row.campaignRequestId !== campaignRequestId ||
      row.authorityGeneration === campaignRequestId
    ) return null;

    const authorityGeneration =
      row.authorityGeneration;

    const authorizedBy = parseSkipperDatabaseInteger(row.authorizedBy);
    const authorizedAfter = parseSkipperDatabaseInteger(row.authorizedAfter);
    const enrolledAfter = parseSkipperDatabaseInteger(row.enrolledAfter);

    const now = Math.floor(Date.now() / 1000);

    if (
      !Number.isSafeInteger(authorizedBy) ||
      authorizedBy <= 0 ||
      authorizedBy > 2147483647 ||
      !Number.isSafeInteger(authorizedAfter) ||
      authorizedAfter <= 0 ||
      authorizedAfter > now ||
      !Number.isSafeInteger(enrolledAfter) ||
      enrolledAfter <= 0 ||
      enrolledAfter > now
    ) return null;

    return Object.freeze({
      campaignRequestId,
      authorizedBy,
      authorityGeneration,
      authorizedAfter,
      enrolledAfter,
      effectiveAfter: Math.max(
        authorizedAfter,
        enrolledAfter
      ),
      mode: "autonomous"
    });

  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

/**
 * Revalidate a campaign against its previously obtained
 * authority generation.
 *
 * Never substitute a newer generation or fall back to
 * legacy standing or pilot authority.
 */
export async function revalidateSkipperCampaignAuthorization(
  campaignRequestId: string,
  memberId: number,
  recipientEmail: string,
  expectedAuthorityGeneration: string,
  signal?: AbortSignal
): Promise<SkipperCampaignAuthorization | null> {
  signal?.throwIfAborted();

  if (
    !isSkipperAuthorityGeneration(campaignRequestId) ||
    !isSkipperAuthorityGeneration(expectedAuthorityGeneration) ||
    campaignRequestId === expectedAuthorityGeneration
  ) return null;

  const authorization =
    await getActiveSkipperCampaignAuthorization(
      campaignRequestId,
      memberId,
      recipientEmail,
      signal
    );

  signal?.throwIfAborted();

  if (
    !authorization ||
    authorization.campaignRequestId !== campaignRequestId ||
    authorization.authorityGeneration !==
      expectedAuthorityGeneration
  ) return null;

  return authorization;
}
