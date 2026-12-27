import "server-only";

import { sql } from "drizzle-orm";

import {
  isSkipperAuthorityGeneration,
} from "./skipper-authority-generation";

import {
  inspectLockedSkipperCampaignReplyRecipient,
} from "./skipper-campaign-reply-recipient";

import {
  inspectLockedSkipperCampaignAttemptReconciliation,
} from "./skipper-campaign-attempt-reconciliation";

import {
  parseSkipperDatabaseInteger,
} from "./skipper-database-integer";

type ReplyTransaction = Parameters<
  typeof inspectLockedSkipperCampaignReplyRecipient
>[0];

function enabled(): boolean {
  return [
    "SKIPPER_CAMPAIGN_REPLY_QUEUE_PREPARATION_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
  ].every(
    flag => process.env[flag] === "true"
  );
}

/**
 * Prepare one verified campaign reply queue entry.
 *
 * Requires a caller-owned transaction.
 * Existing queue entries must never be reset.
 *
 * No claim, decryption, AI invocation,
 * notification or transmission authority.
 */
export async function
prepareLockedSkipperCampaignReplyQueueEntry(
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

  const recipient =
    await inspectLockedSkipperCampaignReplyRecipient(
      transaction,
      runId,
      incomingId,
      signal
    );

  signal.throwIfAborted();

  if (!recipient) return null;

  const memberId = recipient.memberId;

  const scope = recipient.replyScope.scope;
  const ownership = recipient.ownership.ownership;

  function assertCurrent(): void {
    signal.throwIfAborted();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername ||
      scope.expiresAt <= Math.floor(Date.now() / 1000)
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_AUTHORITY_LOST"
      );
    }
  }

  assertCurrent();

  if (
    !Object.isFrozen(recipient) ||
    !Object.isFrozen(recipient.replyScope) ||
    !Object.isFrozen(scope) ||
    !Object.isFrozen(recipient.ownership) ||
    !Object.isFrozen(ownership) ||
    recipient.incomingId !== incomingId ||
    recipient.recipientVerified !== true ||
    recipient.messageOwnershipVerified !== true ||
    recipient.checkedInTransaction !== true ||
    recipient.replyScope.campaignRunId !== runId ||
    recipient.replyScope.replyPermissionVerified !== true ||
    scope.campaignRunId !== runId ||
    scope.stage !== "incoming_replies" ||
    scope.repliesEnabled !== true ||
    scope.schedulerLockedInTransaction !== true ||
    ownership.ownerKind !== "campaign" ||
    ownership.ownerRecordId !== incomingId ||
    ownership.campaignRequestId !==
      scope.campaignRequestId ||
    recipient.queueClaimAuthorized !== false ||
    recipient.decryptionAuthorized !== false ||
    recipient.draftAuthorized !== false ||
    recipient.replyAuthorized !== false ||
    recipient.notificationAuthorized !== false ||
    recipient.transmissionAuthorized !== false ||
    recipient.ownershipReleaseAllowed !== false ||
    recipient.automaticRetryAllowed !== false ||
    recipient.commitConfirmed !== false
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_QUEUE_EVIDENCE_INVALID"
    );
  }

  const reconciliation =
    await inspectLockedSkipperCampaignAttemptReconciliation(
      transaction,
      runId,
      signal
    );

  assertCurrent();

  if (
    !Object.isFrozen(reconciliation) ||
    reconciliation.runId !== runId ||
    reconciliation.ownershipVerified !== true ||
    reconciliation.schedulerLockedInTransaction !== true ||
    reconciliation.ownershipReleaseAllowed !== false ||
    reconciliation.automaticRetryAllowed !== false ||
    reconciliation.transmissionAuthorized !== false ||
    typeof reconciliation.unresolvedAttemptsPresent
      !== "boolean"
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_QUEUE_RECONCILIATION_INVALID"
    );
  }

  if (reconciliation.unresolvedAttemptsPresent) {
    return null;
  }

  async function inspectExisting() {
    const [rows] = await transaction.execute(sql`
      SELECT
        incomingId,
        campaignRequestId,
        authorityGeneration,
        mailboxKey,
        agentId,
        memberId,
        authorizedBy,
        providerMessageId,
        providerThreadId,
        status,
        claimId,
        executionRunId,
        claimedAt,
        completedAt

      FROM skipper_campaign_reply_queue

      WHERE BINARY incomingId =
            BINARY ${incomingId}

        OR (
          BINARY mailboxKey =
            BINARY ${ownership.mailboxKey}

          AND BINARY providerMessageId =
            BINARY ${ownership.providerMessageId}
        )

        OR (
          BINARY agentId =
            BINARY ${ownership.agentId}

          AND BINARY providerMessageId =
            BINARY ${ownership.providerMessageId}
        )

      LIMIT 2
      FOR UPDATE
    `);

    assertCurrent();

    if (!Array.isArray(rows) || rows.length > 1) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_STATE_AMBIGUOUS"
      );
    }

    if (rows.length === 0) return null;

    const raw = rows[0];

    if (
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw)
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_STATE_INVALID"
      );
    }

    const row: Record<string, unknown> =
      Object.create(null);

    for (const field of [
      "incomingId",
      "campaignRequestId",
      "authorityGeneration",
      "mailboxKey",
      "agentId",
      "memberId",
      "authorizedBy",
      "providerMessageId",
      "providerThreadId",
      "status",
      "claimId",
      "executionRunId",
      "claimedAt",
      "completedAt",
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
          "CAMPAIGN_REPLY_QUEUE_STATE_INVALID"
        );
      }

      row[field] = descriptor.value;
    }

    if (
      row.incomingId !== incomingId ||
      row.campaignRequestId !==
        scope.campaignRequestId ||
      row.authorityGeneration !==
        scope.authorityGeneration ||
      row.mailboxKey !== ownership.mailboxKey ||
      row.agentId !== ownership.agentId ||
      row.providerMessageId !==
        ownership.providerMessageId ||
      row.providerThreadId !==
        ownership.providerThreadId ||
      parseSkipperDatabaseInteger(row.memberId) !==
        memberId ||
      parseSkipperDatabaseInteger(row.authorizedBy) !==
        scope.authorizedBy
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_IDENTITY_CONFLICT"
      );
    }

    if (
      row.status !== "queued" &&
      row.status !== "processing" &&
      row.status !== "review" &&
      row.status !== "sent" &&
      row.status !== "suppressed" &&
      row.status !== "expired"
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_STATUS_INVALID"
      );
    }

    const unclaimed =
      row.claimId === null &&
      row.executionRunId === null &&
      row.claimedAt === null;

    const claimed =
      isSkipperAuthorityGeneration(row.claimId) &&
      isSkipperAuthorityGeneration(row.executionRunId) &&
      row.claimedAt != null &&
      new Set([
        row.claimId,
        row.executionRunId,
        scope.campaignRequestId,
        scope.authorityGeneration,
      ]).size === 4;

    if (
      (!unclaimed && !claimed) ||
      (row.status === "queued" && !unclaimed) ||
      (
        (row.status === "processing" ||
         row.status === "sent") &&
        !claimed
      ) ||
      (
        (row.status === "queued" ||
         row.status === "processing") &&
        row.completedAt !== null
      ) ||
      (
        row.status !== "queued" &&
        row.status !== "processing" &&
        row.completedAt == null
      )
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_STATE_INVALID"
      );
    }

    return Object.freeze({
      status: row.status,
    });
  }

  const existing = await inspectExisting();

  assertCurrent();

  let created = false;

  if (!existing) {
    const [result] = await transaction.execute(sql`
      INSERT INTO skipper_campaign_reply_queue (
        incomingId,
        campaignRequestId,
        authorityGeneration,
        mailboxKey,
        agentId,
        memberId,
        authorizedBy,
        providerMessageId,
        providerThreadId,
        status,
        claimId,
        executionRunId,
        claimedAt,
        completedAt,
        createdAt,
        updatedAt
      )
      SELECT
        ${incomingId},
        ${scope.campaignRequestId},
        ${scope.authorityGeneration},
        ${ownership.mailboxKey},
        ${ownership.agentId},
        ${recipient.memberId},
        ${scope.authorizedBy},
        ${ownership.providerMessageId},
        ${ownership.providerThreadId},
        'queued',
        NULL,
        NULL,
        NULL,
        NULL,
        UTC_TIMESTAMP(6),
        UTC_TIMESTAMP(6)

      WHERE UTC_TIMESTAMP(6) <
        FROM_UNIXTIME(${scope.expiresAt})
    `);

    assertCurrent();

    if (
      !result ||
      typeof result !== "object" ||
      Array.isArray(result)
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_INSERT_UNCONFIRMED"
      );
    }

    const affectedRows =
      Object.getOwnPropertyDescriptor(
        result, "affectedRows"
      );

    if (
      !affectedRows ||
      !Object.prototype.hasOwnProperty.call(
        affectedRows, "value"
      ) ||
      affectedRows.value !== 1
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_QUEUE_INSERT_UNCONFIRMED"
      );
    }

    created = true;
  }

  const confirmed = await inspectExisting();

  assertCurrent();

  if (
    !confirmed ||
    (created && confirmed.status !== "queued") ||
    (
      existing &&
      confirmed.status !== existing.status
    )
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_QUEUE_CONFIRMATION_FAILED"
    );
  }

  return Object.freeze({
    incomingId,
    campaignRunId: runId,
    campaignRequestId: scope.campaignRequestId,
    authorityGeneration: scope.authorityGeneration,
    memberId: recipient.memberId,
    authorizedBy: scope.authorizedBy,
    status: confirmed.status,
    created,
    queueEntryVerified: true as const,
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
