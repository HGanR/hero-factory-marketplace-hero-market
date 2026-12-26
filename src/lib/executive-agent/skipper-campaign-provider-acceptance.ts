import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

import {
  withSkipperCommercialDb,
} from "./skipper-commercial-db";

import {
  inspectLockedSkipperCampaignExecutionFence,
} from "./skipper-campaign-execution-fence";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  normalizeSkipperCampaignActiveTransmissionAuthority,
} from "./skipper-campaign-active-transmission-authority";

export type CampaignProviderAcceptanceReceipt =
  Readonly<{
    reservationId: string;
    attemptId: string;
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    registrationClaimId: string;
    memberId: number;
    messageDigest: string;
    providerMessageId: string;
    providerThreadId: string;
    journalVersion: 1;
    campaignMetadataVersion: 2;
    attemptStatus: "provider_accepted";
    notificationStatus: "SENT";
    queueStatus: "sent";
    commitConfirmed: true;
    transmissionAuthorized: false;
    automaticRetryAllowed: false;
    ownershipReleaseAllowed: false;
  }>;

const ATTEMPT_FIELDS = [
  "reservationId",
  "attemptId",
  "campaignRunId",
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
  "memberId",
  "messageDigest",
  "journalVersion",
  "campaignMetadataVersion",
  "status",
  "commitConfirmed",
  "transmissionAuthorized",
  "automaticRetryAllowed",
] as const;

function snapshotExact(
  input: unknown,
  fields: readonly string[]
): Record<string, unknown> | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return null;

  const keys = Reflect.ownKeys(input);

  if (keys.length !== fields.length) return null;

  const result: Record<string, unknown> =
    Object.create(null);

  for (const field of fields) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, field);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) return null;

    result[field] = descriptor.value;
  }

  return Object.freeze(result);
}

function matchesInteger(
  value: unknown,
  expected: number
): boolean {
  return value === expected ||
    value === String(expected);
}

function requireOneMutation(
  result: unknown,
  code: string
): void {
  if (
    (result as {
      affectedRows?: unknown;
    } | null)?.affectedRows !== 1
  ) {
    throw new Error(code);
  }
}

/**
 * Internal accounting for a provider response already
 * obtained through the trusted transmission boundary.
 *
 * The caller must establish successful HTTP acceptance
 * before supplying provider evidence. A journal receipt
 * or syntactically valid provider identifier alone is
 * not independent proof of provider acceptance.
 *
 * This adapter deliberately does not reauthorize sending.
 * Revocation after transmission must not erase evidence
 * of an already accepted message.
 *
 * Requires active scheduler ownership and an exact,
 * committed, unresolved version-two transmission attempt.
 *
 * No provider calls, dispatch, retry, historical recovery,
 * ownership release or public API integration.
 */
export async function accountSkipperCampaignProviderAcceptance(
  authorityInput: unknown,
  attemptInput: unknown,
  providerInput: unknown,
  signal?: AbortSignal
): Promise<CampaignProviderAcceptanceReceipt | null> {
  signal?.throwIfAborted();

  const authority =
    normalizeSkipperCampaignActiveTransmissionAuthority(
      authorityInput
    );

  const attempt = snapshotExact(
    attemptInput,
    ATTEMPT_FIELDS
  );

  const provider = snapshotExact(
    providerInput,
    ["id", "threadId"]
  );

  if (!authority || !attempt || !provider) return null;

  const {
    campaignRunId,
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    approvalId,
    adminUserId,
    memberId,
    recipientEmail,
  } = authority;

  const {
    reservationId,
    attemptId,
    messageDigest,
  } = attempt;

  const providerMessageId = provider.id;
  const providerThreadId = provider.threadId;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    typeof reservationId !== "string" ||
    reservationId !== expectedReservationId ||

    typeof attemptId !== "string" ||
    !isSkipperAuthorityGeneration(attemptId) ||
    attemptId === campaignRunId ||
    attemptId === campaignRequestId ||
    attemptId === authorityGeneration ||
    attemptId === registrationClaimId ||

    typeof messageDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(messageDigest) ||

    attempt.campaignRunId !== campaignRunId ||
    attempt.campaignRequestId !== campaignRequestId ||
    attempt.authorityGeneration !== authorityGeneration ||
    attempt.registrationClaimId !== registrationClaimId ||
    attempt.memberId !== memberId ||

    attempt.journalVersion !== 1 ||
    attempt.campaignMetadataVersion !== 2 ||
    attempt.status !== "intent_recorded" ||
    attempt.commitConfirmed !== true ||
    attempt.transmissionAuthorized !== false ||
    attempt.automaticRetryAllowed !== false ||

    typeof providerMessageId !== "string" ||
    !/^[A-Za-z0-9_-]{1,191}$/.test(providerMessageId) ||

    typeof providerThreadId !== "string" ||
    !/^[A-Za-z0-9_-]{1,191}$/.test(providerThreadId)
  ) return null;

  signal?.throwIfAborted();

  const outcome = await withSkipperCommercialDb(
    db => db.transaction(async transaction => {
      signal?.throwIfAborted();

      // Scheduler and execution journal are locked first.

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
        fence.transmissionAuthorized !== false ||
        fence.recoveryAuthorized !== false ||
        fence.ownershipReleaseAllowed !== false ||
        fence.commitConfirmed !== false
      ) {
        throw new Error(
          "CAMPAIGN_ACCEPTANCE_FENCE_UNAVAILABLE"
        );
      }

      // Inspect historical attempt identity and message
      // evidence, not permission to initiate another send.

      const [rows] = await transaction.execute(sql`
        SELECT
          j.reservationId,
          j.attemptId,
          j.campaignRunId,
          j.campaignRequestId,
          j.authorityGeneration,
          j.registrationClaimId,
          j.approvalId,
          j.memberId,
          j.authorizedBy,
          j.messageDigest,
          j.journalVersion,
          j.campaignMetadataVersion,
          j.status AS attemptStatus,
          j.recordedAt,
          j.providerAcceptedAt,
          j.providerMessageId,
          j.providerThreadId,

          q.status AS queueStatus,
          q.claimedAt,
          q.completedAt,

          r.recipientEmail,

          e.id AS notificationId,
          e.userId AS notificationUserId,
          e.recipientEmail AS notificationRecipient,
          e.emailType AS notificationType,
          e.status AS notificationStatus,
          e.sentAt AS notificationSentAt,
          e.subject AS reservationSubject,
          e.body AS reservationBody,
          e.metadata AS reservationMetadata

        FROM skipper_campaign_transmission_attempts j

        INNER JOIN skipper_registration_outreach_queue q
          ON q.memberId = j.memberId
          AND BINARY q.campaignRunId =
              BINARY j.campaignRunId
          AND BINARY q.campaignRequestId =
              BINARY j.campaignRequestId
          AND BINARY q.authorityGeneration =
              BINARY j.authorityGeneration
          AND BINARY q.claimId =
              BINARY j.registrationClaimId
          AND BINARY q.reservationId =
              BINARY j.reservationId

        INNER JOIN skipper_campaign_recipients r
          ON BINARY r.requestId =
              BINARY j.campaignRequestId
          AND r.memberId = j.memberId

        INNER JOIN email_notifications e
          ON BINARY e.id =
              BINARY j.reservationId
          AND e.userId = j.memberId

        WHERE BINARY j.reservationId =
              BINARY ${reservationId}

          AND BINARY j.attemptId =
              BINARY ${attemptId}

          AND BINARY j.campaignRunId =
              BINARY ${campaignRunId}

          AND BINARY j.campaignRequestId =
              BINARY ${campaignRequestId}

          AND BINARY j.authorityGeneration =
              BINARY ${authorityGeneration}

          AND BINARY j.registrationClaimId =
              BINARY ${registrationClaimId}

          AND BINARY j.approvalId =
              BINARY ${approvalId}

          AND j.memberId = ${memberId}
          AND j.authorizedBy = ${adminUserId}

          AND BINARY j.messageDigest =
              BINARY ${messageDigest}

          AND j.journalVersion = 1
          AND j.campaignMetadataVersion = 2
          AND j.status = 'intent_recorded'

          AND j.recordedAt IS NOT NULL
          AND j.recordedAt <= UTC_TIMESTAMP(6)

          AND j.providerAcceptedAt IS NULL
          AND j.providerMessageId IS NULL
          AND j.providerThreadId IS NULL
          AND j.reviewedAt IS NULL
          AND j.outcomeCode IS NULL

          AND q.status = 'processing'
          AND q.claimedAt IS NOT NULL
          AND q.claimedAt <= j.recordedAt
          AND q.claimedAt <= UTC_TIMESTAMP()
          AND q.completedAt IS NULL

          AND BINARY r.recipientEmail =
              BINARY ${recipientEmail}

          AND BINARY e.recipientEmail =
              BINARY ${recipientEmail}

          AND e.emailType = 'SKIPPER_OUTREACH'
          AND e.status = 'PENDING'
          AND e.sentAt IS NULL

          AND NOT EXISTS (
            SELECT 1
            FROM skipper_campaign_transmission_attempts previous
            WHERE BINARY previous.providerMessageId =
                  BINARY ${providerMessageId}
          )

        LIMIT 2
        FOR UPDATE
      `);

      signal?.throwIfAborted();

      if (
        !Array.isArray(rows) ||
        rows.length !== 1
      ) {
        throw new Error(
          "CAMPAIGN_ACCEPTANCE_EVIDENCE_UNAVAILABLE"
        );
      }

      const value = rows[0];

      if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value)
      ) {
        throw new Error(
          "CAMPAIGN_ACCEPTANCE_EVIDENCE_INVALID"
        );
      }

      const row =
        value as Record<string, unknown>;

      if (
        row.reservationId !== reservationId ||
        row.attemptId !== attemptId ||
        row.campaignRunId !== campaignRunId ||
        row.campaignRequestId !== campaignRequestId ||
        row.authorityGeneration !== authorityGeneration ||
        row.registrationClaimId !== registrationClaimId ||
        row.approvalId !== approvalId ||

        !matchesInteger(row.memberId, memberId) ||
        !matchesInteger(row.authorizedBy, adminUserId) ||
        row.messageDigest !== messageDigest ||
        !matchesInteger(row.journalVersion, 1) ||
        !matchesInteger(row.campaignMetadataVersion, 2) ||

        row.attemptStatus !== "intent_recorded" ||
        row.recordedAt == null ||
        row.providerAcceptedAt !== null ||
        row.providerMessageId !== null ||
        row.providerThreadId !== null ||

        row.queueStatus !== "processing" ||
        row.claimedAt == null ||
        row.completedAt !== null ||

        row.recipientEmail !== recipientEmail ||
        row.notificationId !== reservationId ||
        !matchesInteger(
          row.notificationUserId, memberId
        ) ||
        row.notificationRecipient !== recipientEmail ||
        row.notificationType !== "SKIPPER_OUTREACH" ||
        row.notificationStatus !== "PENDING" ||
        row.notificationSentAt !== null ||

        typeof row.reservationSubject !== "string" ||
        !row.reservationSubject.trim() ||

        typeof row.reservationBody !== "string" ||
        !row.reservationBody.trim() ||

        typeof row.reservationMetadata !== "string" ||
        row.reservationMetadata.length > 8192
      ) {
        throw new Error(
          "CAMPAIGN_ACCEPTANCE_EVIDENCE_MISMATCH"
        );
      }

      const subject = row.reservationSubject;
      const bodyText = row.reservationBody;
      const rawMetadata = row.reservationMetadata;

      const purpose = "initial_outreach";

      const expectedDigest = createHash("sha256")
        .update(JSON.stringify([
          "skipper-campaign-message-v1",
          recipientEmail,
          subject,
          bodyText,
          purpose
        ]), "utf8")
        .digest("hex");

      if (expectedDigest !== messageDigest) {
        throw new Error(
          "CAMPAIGN_ACCEPTANCE_MESSAGE_DIGEST_MISMATCH"
        );
      }

      const expectedMetadata = {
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

      let parsed: unknown;

      try {
        parsed = JSON.parse(rawMetadata);
      } catch {
        throw new Error(
          "CAMPAIGN_ACCEPTANCE_METADATA_INVALID"
        );
      }

      const metadata = snapshotExact(
        parsed,
        Object.keys(expectedMetadata)
      );

      if (!metadata) {
        throw new Error(
          "CAMPAIGN_ACCEPTANCE_METADATA_INVALID"
        );
      }

      for (
        const [key, expected] of
          Object.entries(expectedMetadata)
      ) {
        if (metadata[key] !== expected) {
          throw new Error(
            "CAMPAIGN_ACCEPTANCE_METADATA_MISMATCH"
          );
        }
      }

      const completedMetadata = JSON.stringify({
        ...expectedMetadata,
        transmissionAttemptId: attemptId,
        messageDigest,
        gmailMessageId: providerMessageId,
        gmailThreadId: providerThreadId,
        reconciliationRequired: false,
      });

      signal?.throwIfAborted();

      // 1. Confirm the exact transmission attempt.

      const [journalUpdated] =
        await transaction.execute(sql`
          UPDATE skipper_campaign_transmission_attempts

          SET status = 'provider_accepted',
              providerAcceptedAt = UTC_TIMESTAMP(6),
              providerMessageId = ${providerMessageId},
              providerThreadId = ${providerThreadId}

          WHERE BINARY reservationId =
                BINARY ${reservationId}

            AND BINARY attemptId =
                BINARY ${attemptId}

            AND BINARY campaignRunId =
                BINARY ${campaignRunId}

            AND BINARY campaignRequestId =
                BINARY ${campaignRequestId}

            AND BINARY authorityGeneration =
                BINARY ${authorityGeneration}

            AND BINARY registrationClaimId =
                BINARY ${registrationClaimId}

            AND BINARY approvalId =
                BINARY ${approvalId}

            AND memberId = ${memberId}
            AND authorizedBy = ${adminUserId}

            AND BINARY messageDigest =
                BINARY ${messageDigest}

            AND journalVersion = 1
            AND campaignMetadataVersion = 2
            AND status = 'intent_recorded'

            AND recordedAt <= UTC_TIMESTAMP(6)
            AND providerAcceptedAt IS NULL
            AND providerMessageId IS NULL
            AND providerThreadId IS NULL
            AND reviewedAt IS NULL
            AND outcomeCode IS NULL
        `);

      requireOneMutation(
        journalUpdated,
        "CAMPAIGN_ACCEPTANCE_JOURNAL_UNCONFIRMED"
      );

      signal?.throwIfAborted();

      // 2. Confirm the exact pending notification.
      //
      // Deliberately truncate the journal timestamp
      // to whole seconds for the notification record.

      const [notificationUpdated] =
        await transaction.execute(sql`
          UPDATE email_notifications e

          INNER JOIN skipper_campaign_transmission_attempts j
            ON BINARY j.reservationId =
                BINARY e.id
            AND j.memberId = e.userId

          SET e.status = 'SENT',
              e.sentAt = CAST(
                DATE_FORMAT(
                  j.providerAcceptedAt,
                  '%Y-%m-%d %H:%i:%s'
                ) AS DATETIME
              ),
              e.metadata = ${completedMetadata}

          WHERE BINARY e.id =
                BINARY ${reservationId}

            AND e.userId = ${memberId}

            AND BINARY e.recipientEmail =
                BINARY ${recipientEmail}

            AND e.emailType = 'SKIPPER_OUTREACH'
            AND e.status = 'PENDING'
            AND e.sentAt IS NULL

            AND BINARY e.subject =
                BINARY ${subject}

            AND BINARY e.body =
                BINARY ${bodyText}

            AND BINARY e.metadata =
                BINARY ${rawMetadata}

            AND BINARY j.attemptId =
                BINARY ${attemptId}

            AND BINARY j.campaignRunId =
                BINARY ${campaignRunId}

            AND BINARY j.messageDigest =
                BINARY ${messageDigest}

            AND j.status = 'provider_accepted'
            AND j.providerAcceptedAt IS NOT NULL

            AND BINARY j.providerMessageId =
                BINARY ${providerMessageId}

            AND BINARY j.providerThreadId =
                BINARY ${providerThreadId}
        `);

      requireOneMutation(
        notificationUpdated,
        "CAMPAIGN_ACCEPTANCE_NOTIFICATION_UNCONFIRMED"
      );

      signal?.throwIfAborted();

      // 3. Complete the exact registration claim only
      // when the journal and notification agree.

      const [queueUpdated] =
        await transaction.execute(sql`
          UPDATE skipper_registration_outreach_queue q

          INNER JOIN skipper_campaign_transmission_attempts j
            ON j.memberId = q.memberId
            AND BINARY j.reservationId =
                BINARY q.reservationId
            AND BINARY j.campaignRunId =
                BINARY q.campaignRunId
            AND BINARY j.campaignRequestId =
                BINARY q.campaignRequestId
            AND BINARY j.authorityGeneration =
                BINARY q.authorityGeneration
            AND BINARY j.registrationClaimId =
                BINARY q.claimId

          INNER JOIN email_notifications e
            ON BINARY e.id =
                BINARY j.reservationId
            AND e.userId = q.memberId

          INNER JOIN skipper_campaign_recipients r
            ON BINARY r.requestId =
                BINARY q.campaignRequestId
            AND r.memberId = q.memberId

          SET q.status = 'sent',
              q.completedAt = UTC_TIMESTAMP()

          WHERE q.memberId = ${memberId}

            AND BINARY q.campaignRunId =
                BINARY ${campaignRunId}

            AND BINARY q.campaignRequestId =
                BINARY ${campaignRequestId}

            AND BINARY q.authorityGeneration =
                BINARY ${authorityGeneration}

            AND BINARY q.claimId =
                BINARY ${registrationClaimId}

            AND BINARY q.reservationId =
                BINARY ${reservationId}

            AND q.status = 'processing'
            AND q.claimedAt IS NOT NULL
            AND q.claimedAt <= j.recordedAt
            AND q.completedAt IS NULL

            AND BINARY j.attemptId =
                BINARY ${attemptId}

            AND BINARY j.messageDigest =
                BINARY ${messageDigest}

            AND j.status = 'provider_accepted'

            AND BINARY j.providerMessageId =
                BINARY ${providerMessageId}

            AND BINARY j.providerThreadId =
                BINARY ${providerThreadId}

            AND BINARY r.recipientEmail =
                BINARY ${recipientEmail}

            AND BINARY e.recipientEmail =
                BINARY ${recipientEmail}

            AND e.emailType = 'SKIPPER_OUTREACH'
            AND e.status = 'SENT'

            AND e.sentAt IS NOT NULL
            AND e.sentAt >= q.claimedAt
            AND e.sentAt <= UTC_TIMESTAMP()

            AND e.sentAt = CAST(
              DATE_FORMAT(
                j.providerAcceptedAt,
                '%Y-%m-%d %H:%i:%s'
              ) AS DATETIME
            )

            AND BINARY e.metadata =
                BINARY ${completedMetadata}
        `);

      requireOneMutation(
        queueUpdated,
        "CAMPAIGN_ACCEPTANCE_QUEUE_UNCONFIRMED"
      );

      signal?.throwIfAborted();

      return Object.freeze({
        reservationId,
        attemptId,
        campaignRunId,
        campaignRequestId,
        authorityGeneration,
        registrationClaimId,
        memberId,
        messageDigest,
        providerMessageId,
        providerThreadId,
        journalVersion: 1 as const,
        campaignMetadataVersion: 2 as const,
        attemptStatus: "provider_accepted" as const,
        notificationStatus: "SENT" as const,
        queueStatus: "sent" as const,
      });
    }),
    signal
  );

  signal?.throwIfAborted();

  return Object.freeze({
    ...outcome,
    commitConfirmed: true as const,
    transmissionAuthorized: false as const,
    automaticRetryAllowed: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
