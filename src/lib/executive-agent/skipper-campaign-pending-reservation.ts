import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  SKIPPER_REGISTRATION_TEMPLATE,
} from "./skipper-registration-outreach-template";

import {
  inspectLockedSkipperCampaignExecutionFence,
} from "./skipper-campaign-execution-fence";

import {
  normalizeSkipperCampaignActiveTransmissionAuthority,
  type SkipperCampaignActiveTransmissionAuthority,
} from "./skipper-campaign-active-transmission-authority";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  SKIPPER_EMAIL_CONSENT_VERSION,
} from "@/lib/marketplace/skipper-email-verification-store";

type ReservationTransaction = Parameters<
  typeof inspectLockedSkipperCampaignExecutionFence
>[0];

export type LockedCampaignPendingReservation =
  Readonly<
    SkipperCampaignActiveTransmissionAuthority & {
      reservationId: string;
      reservationStatus: "PENDING";
      campaignMetadataVersion: 2;
      messageDigest: string;
      schedulerLockedInTransaction: true;
      transmissionAuthorized: false;
      commitConfirmed: false;
    }
  >;

function matchesInteger(
  value: unknown,
  expected: number
): boolean {
  return value === expected ||
    value === String(expected);
}

/**
 * Read-only locked pending campaign reservation inspection.
 *
 * Requires a caller-owned active transaction.
 *
 * Scheduler ownership is locked before campaign
 * eligibility and claim evidence are inspected.
 *
 * This inspection does not create a reservation,
 * authorize provider transmission, commit a transaction,
 * release ownership or authorize historical recovery.
 */
export async function
inspectLockedSkipperCampaignPendingReservation(
  transaction: ReservationTransaction,
  input: unknown,
  reservationId: unknown,
  signal?: AbortSignal
): Promise<LockedCampaignPendingReservation | null> {
  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) {
    return null;
  }

  const reviewed =
    normalizeSkipperCampaignActiveTransmissionAuthority(
      input
    );

  if (!reviewed) return null;

  const {
    campaignRunId,
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    adminUserId,
    approvalId,
    memberId,
    recipientEmail,
  } = reviewed;

  if (
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/
      .test(recipientEmail)
  ) return null;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    typeof reservationId !== "string" ||
    reservationId !== expectedReservationId
  ) return null;

  const {
    subject,
    bodyText,
    purpose,
  } = SKIPPER_REGISTRATION_TEMPLATE;

  if (
    purpose !== "initial_outreach" ||
    typeof subject !== "string" ||
    !subject.trim() ||
    typeof bodyText !== "string" ||
    !bodyText.trim()
  ) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  const fence =
    await inspectLockedSkipperCampaignExecutionFence(
      transaction,
      campaignRunId,
      signal
    );

  signal?.throwIfAborted();

  if (
    !fence ||
    fence.runId !== campaignRunId ||
    fence.stage !== "registration_outreach" ||
    fence.ownershipVerified !== true ||
    fence.schedulerLockedInTransaction !== true ||
    !campaignRegistrationEnabled()
  ) return null;

  const [rows] = await transaction.execute(sql`
        SELECT
          q.memberId,
          q.campaignRunId,
          q.campaignRequestId,
          q.authorityGeneration,
          q.claimId,
          q.reservationId,
          q.status AS queueStatus,
          r.recipientEmail,
          a.authorizedBy,

          notification.id AS notificationId,
          notification.userId AS notificationUserId,
          notification.recipientEmail AS notificationRecipient,
          notification.emailType AS notificationType,
          notification.status AS notificationStatus,
          notification.sentAt AS notificationSentAt,
          notification.subject AS reservationSubject,
          notification.body AS reservationBody,

          CAST(notification.metadata AS CHAR)
            AS reservationMetadata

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

        INNER JOIN skipper_commercial_scheduler_lock scheduler
          ON scheduler.lockId = 'skipper-commercial'
          AND BINARY scheduler.ownerId =
              BINARY q.campaignRunId

        INNER JOIN skipper_commercial_scheduler_runs execution
          ON BINARY execution.runId =
             BINARY q.campaignRunId

        INNER JOIN email_notifications notification
          ON BINARY notification.id =
             BINARY q.reservationId
          AND notification.userId = q.memberId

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

          AND q.status = 'processing'
          AND BINARY q.claimId = BINARY ${registrationClaimId}
          AND q.claimedAt IS NOT NULL
          AND q.claimedAt <= UTC_TIMESTAMP()
          AND q.claimedAt >= g.resolvedAt
          AND q.claimedAt >= q.dueAt

          AND scheduler.acquiredAt IS NOT NULL
          AND scheduler.acquiredAt <= q.claimedAt

          AND execution.status = 'running'
          AND execution.stage = 'registration_outreach'
          AND execution.startedAt IS NOT NULL
          AND execution.startedAt <= q.claimedAt
          AND execution.completedAt IS NULL
          AND q.completedAt IS NULL
          AND BINARY q.reservationId =
              BINARY ${reservationId}

          AND notification.emailType = 'SKIPPER_OUTREACH'
          AND notification.status = 'PENDING'
          AND notification.sentAt IS NULL

          AND BINARY notification.recipientEmail =
              BINARY ${recipientEmail}

          AND BINARY notification.subject =
              BINARY ${subject}

          AND BINARY notification.body =
              BINARY ${bodyText}

          AND CASE
            WHEN JSON_VALID(notification.metadata) = 1 THEN

              BINARY JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.campaignRunId'
              )) = BINARY ${campaignRunId}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.campaignRequestId'
              )) = BINARY ${campaignRequestId}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.authorityGeneration'
              )) = BINARY ${authorityGeneration}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.registrationClaimId'
              )) = BINARY ${registrationClaimId}

              AND BINARY JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.approvalId'
              )) = BINARY ${approvalId}

              AND JSON_TYPE(JSON_EXTRACT(
                notification.metadata, '$.authorizedBy'
              )) = 'INTEGER'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.authorizedBy'
              )) = ${String(adminUserId)}

              AND JSON_TYPE(JSON_EXTRACT(
                notification.metadata, '$.campaignMetadataVersion'
              )) = 'INTEGER'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.campaignMetadataVersion'
              )) = '2'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.authorizationMode'
              )) = 'campaign_registration'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.purpose'
              )) = 'initial_outreach'

              AND JSON_TYPE(JSON_EXTRACT(
                notification.metadata, '$.reconciliationRequired'
              )) = 'BOOLEAN'

              AND JSON_UNQUOTE(JSON_EXTRACT(
                notification.metadata, '$.reconciliationRequired'
              )) = 'true'

            ELSE FALSE
          END
          AND BINARY q.authorityGeneration =
              BINARY ${authorityGeneration}

          AND BINARY q.campaignRequestId =
              BINARY ${campaignRequestId}
          AND BINARY q.campaignRunId =
              BINARY ${campaignRunId}
          AND BINARY a.authorityGeneration =
              BINARY ${authorityGeneration}
          AND a.authorizedBy = ${adminUserId}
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
                AND (
                  BINARY history.id <>
                    BINARY ${reservationId}
                  OR history.status <> 'PENDING'
                )
              )
            )
          )
        LIMIT 2
        FOR UPDATE
    `);

  signal?.throwIfAborted();

  if (
    !campaignRegistrationEnabled() ||
    !Array.isArray(rows) ||
    rows.length !== 1
  ) return null;

  const value = rows[0];

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) return null;

  const row = value as Record<string, unknown>;

  if (
    !matchesInteger(row.memberId, memberId) ||
    !matchesInteger(row.authorizedBy, adminUserId) ||
    row.campaignRunId !== campaignRunId ||
    row.campaignRequestId !== campaignRequestId ||
    row.authorityGeneration !== authorityGeneration ||
    row.claimId !== registrationClaimId ||
    row.recipientEmail !== recipientEmail ||
    row.queueStatus !== "processing" ||
    row.reservationId !== reservationId ||
    row.notificationId !== reservationId ||
    !matchesInteger(
      row.notificationUserId,
      memberId
    ) ||
    row.notificationRecipient !== recipientEmail ||
    row.notificationType !== "SKIPPER_OUTREACH" ||
    row.notificationStatus !== "PENDING" ||
    row.notificationSentAt !== null ||
    row.reservationSubject !== subject ||
    row.reservationBody !== bodyText
  ) return null;

  signal?.throwIfAborted();

  const expectedMetadata: Record<string, unknown> = {
    approvalId,
    purpose,
    authorizationMode: "campaign_registration",
    registrationClaimId,
    authorizedBy: adminUserId,
    campaignRequestId,
    authorityGeneration,
    campaignRunId,
    campaignMetadataVersion: 2,
    reconciliationRequired: true,
  };

  if (
    typeof row.reservationMetadata !== "string" ||
    row.reservationMetadata.length > 8192
  ) return null;

  let parsedMetadata: unknown;

  try {
    parsedMetadata = JSON.parse(
      row.reservationMetadata
    );
  } catch {
    return null;
  }

  if (
    !parsedMetadata ||
    typeof parsedMetadata !== "object" ||
    Array.isArray(parsedMetadata)
  ) return null;

  const metadata =
    parsedMetadata as Record<string, unknown>;

  if (
    Object.keys(metadata).length !==
      Object.keys(expectedMetadata).length
  ) return null;

  for (
    const [key, value] of
      Object.entries(expectedMetadata)
  ) {
    if (
      !Object.prototype.hasOwnProperty.call(
        metadata,
        key
      ) ||
      metadata[key] !== value
    ) return null;
  }

  signal?.throwIfAborted();

  if (!campaignRegistrationEnabled()) {
    return null;
  }

  return Object.freeze({
    ...reviewed,
    reservationId,
    reservationStatus: "PENDING" as const,
    campaignMetadataVersion: 2 as const,

    messageDigest: createHash("sha256")
      .update(JSON.stringify([
        "skipper-campaign-message-v1",
        recipientEmail,
        subject,
        bodyText,
        purpose
      ]), "utf8")
      .digest("hex"),

    schedulerLockedInTransaction: true as const,
    transmissionAuthorized: false as const,
    commitConfirmed: false as const,
  });
}
