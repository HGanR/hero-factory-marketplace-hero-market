import "server-only";

import { sql } from "drizzle-orm";

import {
  inspectLockedSkipperCampaignReplyScope,
} from "./skipper-campaign-reply-scope";

import {
  inspectLockedSkipperCampaignReplyOwnership,
} from "./skipper-campaign-reply-ownership";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

import {
  SKIPPER_EMAIL_CONSENT_VERSION,
} from "@/lib/marketplace/skipper-email-verification-store";

import { createHash } from "node:crypto";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  deriveSkipperCampaignIncomingId,
} from "./skipper-incoming-message-ownership";

type ReplyTransaction = Parameters<
  typeof inspectLockedSkipperCampaignReplyScope
>[0];

function enabled(): boolean {
  return (
    process.env.SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED
      === "true"
  );
}

/**
 * Verify a persisted incoming message against its
 * original authorized recipient and current consent.
 *
 * Evidence only. Caller must retain the transaction.
 * No content retrieval, queue mutation or delivery.
 */
export async function
inspectLockedSkipperCampaignReplyRecipient(
  transaction: ReplyTransaction,
  runId: string,
  incomingId: string,
  signal: AbortSignal
) {
  signal.throwIfAborted();

  if (
    !enabled() ||
    !isSkipperAuthorityGeneration(runId) ||
    typeof incomingId !== "string" ||
    !/^[a-f0-9]{64}$/.test(incomingId)
  ) return null;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  const replyScope =
    await inspectLockedSkipperCampaignReplyScope(
      transaction,
      runId,
      signal
    );

  signal.throwIfAborted();

  if (!replyScope) return null;

  const scope = replyScope.scope;

  function assertCurrent(): void {
    signal.throwIfAborted();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername ||
      scope.expiresAt <= Math.floor(Date.now() / 1000)
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_RECIPIENT_AUTHORITY_LOST"
      );
    }
  }

  assertCurrent();

  const result = await transaction.execute(sql`
      SELECT
        i.id AS incomingId,
        i.mailboxKey,
        i.agentId,
        i.campaignRequestId,
        i.authorityGeneration,
        i.incomingRunId,
        i.outboundReservationId,
        i.registrationAttemptId,
        i.authorizedBy,
        i.memberId,
        i.providerMessageId,
        i.providerThreadId,
        i.originalProviderMessageId,
        i.receivedAtMs,
        i.providerAcceptedAtMs,
        r.recipientEmail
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

      INNER JOIN email_notifications outbound
        ON BINARY outbound.id =
            BINARY j.reservationId
        AND outbound.userId = j.memberId

      INNER JOIN skipper_campaign_recipients r
        ON BINARY r.requestId =
            BINARY j.campaignRequestId
        AND r.memberId = j.memberId

      INNER JOIN marketplace_users member
        ON member.id = j.memberId

      INNER JOIN skipper_autonomous_correspondence_enrollments enrollment
        ON enrollment.memberId = member.id

      INNER JOIN skipper_correspondence_preferences preferences
        ON preferences.memberId = member.id

      INNER JOIN skipper_email_verifications verification
        ON verification.memberId = member.id

      INNER JOIN skipper_campaign_incoming_correspondence i
        ON BINARY i.outboundReservationId =
            BINARY j.reservationId
        AND BINARY i.registrationAttemptId =
            BINARY j.attemptId
        AND BINARY i.campaignRequestId =
            BINARY j.campaignRequestId
        AND BINARY i.authorityGeneration =
            BINARY j.authorityGeneration
        AND i.authorizedBy = j.authorizedBy
        AND i.memberId = j.memberId
        AND BINARY i.originalProviderMessageId =
            BINARY j.providerMessageId
        AND BINARY i.providerThreadId =
            BINARY j.providerThreadId

      WHERE BINARY j.campaignRequestId =
            BINARY ${scope.campaignRequestId}

        AND BINARY j.authorityGeneration =
            BINARY ${scope.authorityGeneration}

        AND j.authorizedBy = ${scope.authorizedBy}

        AND j.status = 'provider_accepted'
        AND j.journalVersion = 1
        AND j.campaignMetadataVersion = 2

        AND j.providerMessageId IS NOT NULL
        AND j.providerThreadId IS NOT NULL

        AND j.providerAcceptedAt >=
            FROM_UNIXTIME(${scope.authorizedAfter})

        AND j.providerAcceptedAt <
            FROM_UNIXTIME(${scope.expiresAt})

        AND j.providerAcceptedAt <= UTC_TIMESTAMP(6)

        AND q.status = 'sent'
        AND q.completedAt IS NOT NULL

        AND outbound.emailType = 'SKIPPER_OUTREACH'
        AND outbound.status = 'SENT'
        AND outbound.sentAt IS NOT NULL

        AND BINARY outbound.recipientEmail =
            BINARY r.recipientEmail

        AND BINARY member.email =
            BINARY r.recipientEmail

        AND enrollment.revokedAt IS NULL
        AND enrollment.enrolledAt <= UTC_TIMESTAMP()

        AND enrollment.consentVersion =
            ${SKIPPER_EMAIL_CONSENT_VERSION}

        AND BINARY enrollment.recipientEmail =
            BINARY r.recipientEmail

        AND preferences.suppressedAt IS NULL
        AND preferences.consentRecordedAt IS NOT NULL
        AND preferences.consentRecordedAt <= UTC_TIMESTAMP()

        AND preferences.consentRecordedAt =
            enrollment.consentRecordedAt

        AND BINARY preferences.recipientEmail =
            BINARY r.recipientEmail

        AND verification.revokedAt IS NULL
        AND verification.consumedAt IS NOT NULL

        AND verification.createdAt <=
            verification.consumedAt

        AND verification.consumedAt <
            verification.expiresAt

        AND verification.consumedAt <=
            enrollment.enrolledAt

        AND verification.consentVersion =
            enrollment.consentVersion

        AND enrollment.consentRecordedAt <=
            verification.createdAt

        AND BINARY verification.recipientEmail =
            BINARY r.recipientEmail

        AND NOT EXISTS (
          SELECT 1
          FROM marketplace_users duplicateMember
          WHERE duplicateMember.id <> member.id
            AND BINARY LOWER(TRIM(duplicateMember.email)) =
                BINARY r.recipientEmail
        )

        AND NOT EXISTS (
          SELECT 1
          FROM skipper_campaign_transmission_attempts otherAttempt

          WHERE BINARY otherAttempt.reservationId <>
                BINARY j.reservationId

            AND BINARY otherAttempt.providerThreadId =
                BINARY j.providerThreadId
        )

        AND NOT EXISTS (
          SELECT 1
          FROM email_notifications history

          WHERE BINARY history.id <>
                BINARY j.reservationId

            AND history.emailType = 'SKIPPER_OUTREACH'
            AND history.status = 'SENT'

            AND BINARY (
              CASE
                WHEN JSON_VALID(history.metadata)
                THEN JSON_UNQUOTE(
                  JSON_EXTRACT(
                    history.metadata,
                    '$.gmailThreadId'
                  )
                )
                ELSE NULL
              END
            ) = BINARY j.providerThreadId
        )


        AND BINARY i.id = BINARY ${incomingId}
        AND i.encryptionBindingVersion = 1
        AND i.contentVersion = 1
        AND i.senderAddressMatched = 1
        AND i.cryptographicAuthenticationVerified = 0
        AND i.untrustedContent = 1

        AND i.providerMessageId <>
            i.originalProviderMessageId

        AND i.providerAcceptedAtMs =
            FLOOR(
              UNIX_TIMESTAMP(j.providerAcceptedAt) * 1000
            )

        AND i.receivedAtMs > i.providerAcceptedAtMs

        AND i.receivedAtMs <
            ${scope.expiresAt * 1000}

        AND i.receivedAtMs <=
            FLOOR(
              UNIX_TIMESTAMP(UTC_TIMESTAMP(6)) * 1000
            )

      LIMIT 2
      FOR UPDATE
  `);

  assertCurrent();

  const rows = Array.isArray(result)
    ? result[0]
    : null;

  if (!Array.isArray(rows)) {
    throw new Error(
      "CAMPAIGN_REPLY_RECIPIENT_UNCONFIRMED"
    );
  }

  if (rows.length === 0) return null;

  if (rows.length !== 1) {
    throw new Error(
      "CAMPAIGN_REPLY_RECIPIENT_AMBIGUOUS"
    );
  }

  const raw = rows[0];

  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw)
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_RECIPIENT_INVALID"
    );
  }

  const row: Record<string, unknown> =
    Object.create(null);

  for (const field of [
    "incomingId",
    "mailboxKey",
    "agentId",
    "campaignRequestId",
    "authorityGeneration",
    "incomingRunId",
    "outboundReservationId",
    "registrationAttemptId",
    "authorizedBy",
    "memberId",
    "providerMessageId",
    "providerThreadId",
    "originalProviderMessageId",
    "receivedAtMs",
    "providerAcceptedAtMs",
    "recipientEmail",
  ]) {
    const descriptor =
      Object.getOwnPropertyDescriptor(raw, field);

    if (
      !descriptor ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_RECIPIENT_INVALID"
      );
    }

    row[field] = descriptor.value;
  }

  const memberId =
    parseSkipperDatabaseInteger(row.memberId);

  const authorizedBy =
    parseSkipperDatabaseInteger(row.authorizedBy);

  const receivedAtMs =
    parseSkipperDatabaseInteger(row.receivedAtMs);

  const providerAcceptedAtMs =
    parseSkipperDatabaseInteger(
      row.providerAcceptedAtMs
    );

  const recipientEmail = row.recipientEmail;

  const expectedReservationId =
    "skipper-" + createHash("sha256")
      .update(JSON.stringify([
        memberId,
        "initial"
      ]))
      .digest("hex");

  if (
    row.incomingId !== incomingId ||
    !isSkipperAuthorityGeneration(
      row.incomingRunId
    ) ||
    !isSkipperAuthorityGeneration(
      row.registrationAttemptId
    ) ||
    new Set([
      row.incomingRunId,
      row.registrationAttemptId,
      row.campaignRequestId,
      row.authorityGeneration,
    ]).size !== 4 ||
    row.registrationAttemptId === runId ||
    row.campaignRequestId !==
      scope.campaignRequestId ||
    row.authorityGeneration !==
      scope.authorityGeneration ||
    authorizedBy !== scope.authorizedBy ||
    !Number.isSafeInteger(memberId) ||
    memberId <= 0 ||
    row.outboundReservationId !==
      expectedReservationId ||
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 254 ||
    recipientEmail !==
      recipientEmail.trim().toLowerCase() ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/
      .test(recipientEmail) ||
    typeof row.mailboxKey !== "string" ||
    typeof row.agentId !== "string" ||
    typeof row.providerMessageId !== "string" ||
    typeof row.providerThreadId !== "string" ||
    typeof row.originalProviderMessageId !== "string" ||
    !/^[A-Za-z0-9_-]{1,191}$/
      .test(row.originalProviderMessageId) ||
    row.providerMessageId ===
      row.originalProviderMessageId ||
    !Number.isSafeInteger(receivedAtMs) ||
    !Number.isSafeInteger(providerAcceptedAtMs) ||
    providerAcceptedAtMs <
      scope.authorizedAfter * 1000 ||
    receivedAtMs <= providerAcceptedAtMs ||
    receivedAtMs >= scope.expiresAt * 1000 ||
    receivedAtMs > Date.now()
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_RECIPIENT_INVALID"
    );
  }

  if (
    deriveSkipperCampaignIncomingId(
      row.mailboxKey,
      row.providerMessageId
    ) !== incomingId
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_RECIPIENT_IDENTITY_MISMATCH"
    );
  }

  const ownership =
    await inspectLockedSkipperCampaignReplyOwnership(
      transaction,
      {
        mailboxKey: row.mailboxKey,
        agentId: row.agentId,
        providerMessageId: row.providerMessageId,
        providerThreadId: row.providerThreadId,
        ownerKind: "campaign",
        ownerRecordId: incomingId,
        campaignRequestId: scope.campaignRequestId,
      },
      signal
    );

  assertCurrent();

  if (
    !Object.isFrozen(ownership) ||
    ownership.existingOwnershipVerified !== true ||
    ownership.historicalLegacyConflictExcluded !== true ||
    ownership.checkedInTransaction !== true ||
    !ownership.ownership ||
    !Object.isFrozen(ownership.ownership) ||
    ownership.ownership.mailboxKey !==
      row.mailboxKey ||
    ownership.ownership.agentId !==
      row.agentId ||
    ownership.ownership.providerMessageId !==
      row.providerMessageId ||
    ownership.ownership.providerThreadId !==
      row.providerThreadId ||
    ownership.ownership.ownerKind !== "campaign" ||
    ownership.ownership.ownerRecordId !==
      incomingId ||
    ownership.ownership.campaignRequestId !==
      scope.campaignRequestId ||
    ownership.recipientVerified !== false ||
    ownership.queueClaimAuthorized !== false ||
    ownership.decryptionAuthorized !== false ||
    ownership.draftAuthorized !== false ||
    ownership.commitConfirmed !== false ||
    ownership.replyAuthorized !== false ||
    ownership.notificationAuthorized !== false ||
    ownership.transmissionAuthorized !== false ||
    ownership.ownershipReleaseAllowed !== false ||
    ownership.automaticRetryAllowed !== false
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_RECIPIENT_OWNERSHIP_UNVERIFIED"
    );
  }

  return Object.freeze({
    replyScope,
    ownership,
    incomingId,
    memberId,
    recipientEmail,
    receivedAtMs,
    providerAcceptedAtMs,
    recipientVerified: true as const,
    messageOwnershipVerified: true as const,
    checkedInTransaction: true as const,
    queueClaimAuthorized: false as const,
    decryptionAuthorized: false as const,
    draftAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
    automaticRetryAllowed: false as const,
    commitConfirmed: false as const,
  });
}
