import "server-only";

import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  campaignRegistrationEnabled
} from "./skipper-campaign-registration-claim";

import {
  SKIPPER_EMAIL_CONSENT_VERSION
} from "@/lib/marketplace/skipper-email-verification-store";

export type SkipperCampaignCandidate = Readonly<{
  campaignRequestId: string;
  memberId: number;
  recipientEmail: string;
}>;

/**
 * Discover a bounded batch of eligible campaign tasks.
 *
 * Discovery is advisory and read-only.
 * Every candidate still requires an atomic claim and
 * exact-generation revalidation before transmission.
 */
export async function listSkipperCampaignCandidates(
  campaignRequestId: string,
  expectedAuthorityGeneration: string,
  expectedAuthorizedBy: number,
  signal?: AbortSignal
): Promise<readonly SkipperCampaignCandidate[]> {
  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !isSkipperAuthorityGeneration(campaignRequestId) ||
    !isSkipperAuthorityGeneration(
      expectedAuthorityGeneration
    ) ||
    expectedAuthorityGeneration === campaignRequestId ||
    !Number.isSafeInteger(expectedAuthorizedBy) ||
    expectedAuthorizedBy <= 0 ||
    expectedAuthorizedBy > 2147483647
  ) return Object.freeze([]);

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return Object.freeze([]);

  const [rows] = await withSkipperCommercialDb(
    db => db.execute(sql`
SELECT DISTINCT
          s.requestId AS campaignRequestId,
          member.id AS memberId,
          r.recipientEmail AS recipientEmail,
          q.dueAt AS dueAt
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
          AND r.memberId = r.memberId

        INNER JOIN skipper_registration_outreach_queue q
          ON q.memberId = r.memberId
          AND q.campaignRequestId = s.requestId

        INNER JOIN marketplace_users admin
          ON admin.id = a.authorizedBy

        INNER JOIN marketplace_users member
          ON member.id = r.memberId

        INNER JOIN skipper_autonomous_correspondence_enrollments e
          ON e.memberId = member.id

        INNER JOIN skipper_correspondence_preferences p
          ON p.memberId = member.id

        INNER JOIN skipper_email_verifications v
          ON v.memberId = member.id

        WHERE a.workflow = 'registration_outreach'
          AND a.authorityKind = 'campaign'

          AND s.requestId = ${campaignRequestId}
          AND BINARY a.authorityGeneration =
              BINARY ${expectedAuthorityGeneration}
          AND a.authorizedBy = ${expectedAuthorizedBy}
          AND q.campaignRunId IS NULL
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
              BINARY r.recipientEmail

          AND q.status = 'queued'
          AND q.claimId IS NULL
          AND q.claimedAt IS NULL
          AND q.completedAt IS NULL
          AND q.reservationId IS NULL
          AND q.authorityGeneration IS NULL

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
              BINARY r.recipientEmail

          AND NOT EXISTS (
            SELECT 1
            FROM marketplace_users duplicateMember
            WHERE duplicateMember.id <> member.id
              AND BINARY LOWER(TRIM(duplicateMember.email)) =
                  BINARY r.recipientEmail
          )

          AND BINARY e.recipientEmail =
              BINARY r.recipientEmail

          AND BINARY p.recipientEmail =
              BINARY r.recipientEmail

          AND BINARY v.recipientEmail =
              BINARY r.recipientEmail

          AND NOT EXISTS (
            SELECT 1
            FROM email_notifications history
            WHERE (
              history.userId = member.id
              OR BINARY LOWER(TRIM(history.recipientEmail)) =
                 BINARY r.recipientEmail
            )
            AND (
              history.status = 'BOUNCED'
              OR (
                history.emailType = 'SKIPPER_OUTREACH'
                AND history.status IN ('PENDING', 'SENT')
              )
            )
          )

        ORDER BY q.dueAt ASC, member.id ASC
        LIMIT 10
    `),
    signal
  );

  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) {
    return Object.freeze([]);
  }

  if (!Array.isArray(rows) || rows.length > 10) {
    throw new Error("CAMPAIGN_CANDIDATE_RESULT_INVALID");
  }

  const candidates: SkipperCampaignCandidate[] = [];
  const members = new Set<number>();
  const addresses = new Set<string>();

  for (const value of rows) {
    signal?.throwIfAborted();

    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      throw new Error("CAMPAIGN_CANDIDATE_ROW_INVALID");
    }

    const row = value as {
      campaignRequestId?: unknown;
      memberId?: unknown;
      recipientEmail?: unknown;
    };

    const memberId =
      typeof row.memberId === "number"
        ? row.memberId
        : typeof row.memberId === "string" &&
          /^[1-9][0-9]*$/.test(row.memberId)
          ? Number(row.memberId)
          : NaN;

    const recipientEmail = row.recipientEmail;

    if (
      row.campaignRequestId !== campaignRequestId ||
      !Number.isSafeInteger(memberId) ||
      memberId <= 0 ||
      typeof recipientEmail !== "string" ||
      recipientEmail.length < 3 ||
      recipientEmail.length > 254 ||
      recipientEmail !==
        recipientEmail.trim().toLowerCase() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) ||
      /[\x00-\x1f\x7f]/.test(recipientEmail)
    ) {
      throw new Error("CAMPAIGN_CANDIDATE_ROW_INVALID");
    }

    if (
      members.has(memberId) ||
      addresses.has(recipientEmail)
    ) {
      throw new Error("CAMPAIGN_CANDIDATE_DUPLICATE");
    }

    members.add(memberId);
    addresses.add(recipientEmail);

    candidates.push(Object.freeze({
      campaignRequestId,
      memberId,
      recipientEmail
    }));
  }

  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) {
    return Object.freeze([]);
  }

  return Object.freeze(candidates);
}
