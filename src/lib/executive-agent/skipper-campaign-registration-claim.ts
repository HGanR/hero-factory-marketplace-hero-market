import "server-only";

import { randomUUID } from "node:crypto";

import {
  inspectLockedSkipperCampaignExecutionFence,
} from "./skipper-campaign-execution-fence";
import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb
} from "./skipper-commercial-db";

import {
  isSkipperAuthorityGeneration
} from "./skipper-authority-generation";

import {
  getActiveSkipperCampaignAuthorization
} from "./skipper-campaign-authorization";

import {
  SKIPPER_EMAIL_CONSENT_VERSION
} from "@/lib/marketplace/skipper-email-verification-store";

export type SkipperCampaignClaim = Readonly<{
  campaignRunId: string;
  campaignRequestId: string;
  memberId: number;
  recipientEmail: string;
  authorityGeneration: string;
  authorizedBy: number;
  claimId: string;
}>;

export function campaignRegistrationEnabled(): boolean {
  return (
    process.env.SKIPPER_REGISTRATION_WORKER_ENABLED === "true" &&
    process.env.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED === "true" &&
    process.env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED === "true" &&
    process.env.SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED === "true" &&
    process.env.SKIPPER_EMAIL_VERIFICATION_ENABLED === "true" &&
    process.env.SKIPPER_OUTREACH_SEND_ENABLED === "true" &&
    process.env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED === "true"
  );
}

/**
 * Atomically claim one campaign-owned registration task.
 *
 * No email transmission or automatic retry occurs here.
 */
export async function claimSkipperCampaignRegistration(
  runId: string,
  campaignRequestId: string,
  memberId: number,
  recipientEmail: string,
  expectedAuthorityGeneration: string,
  expectedAuthorizedBy: number,
  signal?: AbortSignal
): Promise<SkipperCampaignClaim | null> {
  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !isSkipperAuthorityGeneration(runId) ||
    !isSkipperAuthorityGeneration(campaignRequestId) ||
    runId === campaignRequestId ||
    !isSkipperAuthorityGeneration(
      expectedAuthorityGeneration
    ) ||
    expectedAuthorityGeneration === runId ||
    expectedAuthorityGeneration === campaignRequestId ||
    !Number.isSafeInteger(expectedAuthorizedBy) ||
    expectedAuthorizedBy <= 0 ||
    expectedAuthorizedBy > 2147483647 ||
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 254 ||
    recipientEmail !== recipientEmail.trim().toLowerCase()
  ) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  const grant = await getActiveSkipperCampaignAuthorization(
    campaignRequestId,
    memberId,
    recipientEmail,
    signal
  );

  signal?.throwIfAborted();

  if (
    !grant ||
    grant.campaignRequestId !== campaignRequestId ||
    !isSkipperAuthorityGeneration(grant.authorityGeneration) ||
    grant.authorityGeneration === campaignRequestId ||
    grant.authorityGeneration === runId ||
    !Number.isSafeInteger(grant.authorizedBy) ||
    grant.authorizedBy <= 0 ||
    grant.authorizedBy > 2147483647 ||
    !campaignRegistrationEnabled()
  ) return null;

  // Never substitute a different persisted campaign grant
  // for the generation and executive selected by the
  // current scheduler execution.
  if (
    grant.authorityGeneration !== expectedAuthorityGeneration ||
    grant.authorizedBy !== expectedAuthorizedBy
  ) {
    throw new Error("CAMPAIGN_CLAIM_SELECTION_CHANGED");
  }

  const claimId = randomUUID();

  if (
    claimId === runId ||
    claimId === campaignRequestId ||
    claimId === grant.authorityGeneration
  ) {
    throw new Error("CAMPAIGN_CLAIM_IDENTITY_COLLISION");
  }

  return withSkipperCommercialDb(
    db => db.transaction(async transaction => {
      signal?.throwIfAborted();

      if (!campaignRegistrationEnabled()) {
        return null;
      }

      const fence =
        await inspectLockedSkipperCampaignExecutionFence(
          transaction,
          runId,
          signal
        );

      signal?.throwIfAborted();

      if (
        !fence ||
        fence.runId !== runId ||
        fence.ownershipVerified !== true ||
        fence.schedulerLockedInTransaction !== true ||
        fence.stage !== "registration_outreach" ||
        !campaignRegistrationEnabled()
      ) return null;

      const [result] = await transaction.execute(sql`
        UPDATE skipper_autonomous_correspondence_authorizations a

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

        SET q.status = 'processing',
            q.claimId = ${claimId},
            q.claimedAt = UTC_TIMESTAMP(),
            q.authorityGeneration = ${grant.authorityGeneration},
            q.campaignRunId = ${runId}

        WHERE a.workflow = 'registration_outreach'
          AND a.authorityKind = 'campaign'

          AND BINARY a.authorityGeneration =
              BINARY ${expectedAuthorityGeneration}
          AND a.authorizedBy = ${expectedAuthorizedBy}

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

          AND q.status = 'queued'
          AND q.claimId IS NULL
          AND q.claimedAt IS NULL
          AND q.completedAt IS NULL
          AND q.reservationId IS NULL
          AND q.authorityGeneration IS NULL
          AND q.campaignRunId IS NULL
          AND a.authorityGeneration = ${grant.authorityGeneration}
          AND a.authorizedBy = ${grant.authorizedBy}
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

          AND NOT EXISTS (
            SELECT 1
            FROM email_notifications history
            WHERE (
              history.userId = member.id
              OR BINARY LOWER(TRIM(history.recipientEmail)) =
                 BINARY ${recipientEmail}
            )
            AND (
              history.status = 'BOUNCED'
              OR (
                history.emailType = 'SKIPPER_OUTREACH'
                AND history.status IN ('PENDING', 'SENT')
              )
            )
          )
    `);

  signal?.throwIfAborted();

  const affectedRows =
    (result as { affectedRows?: unknown })?.affectedRows;

  if (affectedRows === 0) return null;

  if (affectedRows !== 1) {
    throw new Error("CAMPAIGN_CLAIM_OUTCOME_UNCONFIRMED");
  }

  if (!campaignRegistrationEnabled()) {
    throw new Error("CAMPAIGN_EXECUTION_DISABLED");
  }

  signal?.throwIfAborted();

  return Object.freeze({
    campaignRunId: runId,
    campaignRequestId,
    memberId,
    recipientEmail,
    authorityGeneration: grant.authorityGeneration,
    authorizedBy: grant.authorizedBy,
    claimId
  });
    }),
    signal
  );
}
