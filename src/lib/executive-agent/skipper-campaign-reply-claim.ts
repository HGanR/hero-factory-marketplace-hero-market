import "server-only";

import { randomUUID } from "node:crypto";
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

type ReplyTransaction = Parameters<
  typeof inspectLockedSkipperCampaignReplyRecipient
>[0];

function enabled(): boolean {
  return [
    "SKIPPER_CAMPAIGN_REPLY_CLAIM_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
    "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
  ].every(
    flag => process.env[flag] === "true"
  );
}

/**
 * Claim one existing queued campaign reply.
 *
 * Requires a caller-owned transaction.
 * Returned evidence is NOT committed.
 *
 * Never reclaims processing or review entries.
 * No decryption, AI invocation, provider access,
 * notification or transmission.
 */
export async function
claimLockedSkipperCampaignReply(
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
        "CAMPAIGN_REPLY_CLAIM_AUTHORITY_LOST"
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
      "CAMPAIGN_REPLY_CLAIM_EVIDENCE_INVALID"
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
      "CAMPAIGN_REPLY_CLAIM_RECONCILIATION_INVALID"
    );
  }

  if (reconciliation.unresolvedAttemptsPresent) {
    return null;
  }

  // Explicitly acquire the same member serialization
  // boundary used by the existing legacy reply worker.
  const [members] = await transaction.execute(sql`
    SELECT id
    FROM marketplace_users
    WHERE id = ${recipient.memberId}
    LIMIT 2
    FOR UPDATE
  `);

  assertCurrent();

  if (
    !Array.isArray(members) ||
    members.length > 1
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_MEMBER_LOCK_INVALID"
    );
  }

  if (members.length === 0) return null;

  const member = members[0];

  if (
    !member ||
    typeof member !== "object" ||
    Array.isArray(member)
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_MEMBER_LOCK_INVALID"
    );
  }

  const memberIdentity =
    Object.getOwnPropertyDescriptor(member, "id");

  if (
    !memberIdentity ||
    !Object.prototype.hasOwnProperty.call(
      memberIdentity, "value"
    ) ||
    (
      memberIdentity.value !== recipient.memberId &&
      memberIdentity.value !== String(recipient.memberId)
    )
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_MEMBER_LOCK_INVALID"
    );
  }

  // Never acquire campaign reply ownership while
  // legacy processing or unresolved review exists.
  const [legacyActive] = await transaction.execute(sql`
    SELECT incomingId
    FROM skipper_incoming_reply_queue
    WHERE memberId = ${recipient.memberId}
      AND status IN ('processing', 'review')
    LIMIT 1
    FOR UPDATE
  `);

  assertCurrent();

  if (
    !Array.isArray(legacyActive) ||
    legacyActive.length > 1
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_LEGACY_STATE_INVALID"
    );
  }

  if (legacyActive.length !== 0) return null;

  // Block other campaign processing or unresolved
  // review entries under the same member lock.

  const [active] = await transaction.execute(sql`
    SELECT incomingId

    FROM skipper_campaign_reply_queue

    WHERE memberId = ${recipient.memberId}
      AND status IN ('processing', 'review')

    LIMIT 1
    FOR UPDATE
  `);

  assertCurrent();

  if (!Array.isArray(active) || active.length > 1) {
    throw new Error(
      "CAMPAIGN_REPLY_CLAIM_ACTIVE_STATE_INVALID"
    );
  }

  if (active.length !== 0) return null;

  const claimId = randomUUID();

  if (
    !isSkipperAuthorityGeneration(claimId) ||
    claimId === runId ||
    claimId === scope.campaignRequestId ||
    claimId === scope.authorityGeneration
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_CLAIM_IDENTITY_COLLISION"
    );
  }

  const [result] = await transaction.execute(sql`
    UPDATE skipper_campaign_reply_queue

    SET status = 'processing',
        claimId = ${claimId},
        executionRunId = ${runId},
        claimedAt = UTC_TIMESTAMP(6),
        updatedAt = UTC_TIMESTAMP(6)

    WHERE BINARY incomingId =
        BINARY ${incomingId}

      AND BINARY campaignRequestId =
          BINARY ${scope.campaignRequestId}

      AND BINARY authorityGeneration =
          BINARY ${scope.authorityGeneration}

      AND BINARY mailboxKey =
          BINARY ${ownership.mailboxKey}

      AND BINARY agentId =
          BINARY ${ownership.agentId}

      AND BINARY providerMessageId =
          BINARY ${ownership.providerMessageId}

      AND BINARY providerThreadId =
          BINARY ${ownership.providerThreadId}

      AND memberId = ${recipient.memberId}
      AND authorizedBy = ${scope.authorizedBy}

      AND status = 'queued'
      AND claimId IS NULL
      AND executionRunId IS NULL
      AND claimedAt IS NULL
      AND completedAt IS NULL

      AND createdAt <= UTC_TIMESTAMP(6)

      AND UTC_TIMESTAMP(6) <
          FROM_UNIXTIME(${scope.expiresAt})
  `);

  assertCurrent();

  if (
    !result ||
    typeof result !== "object" ||
    Array.isArray(result)
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_CLAIM_OUTCOME_UNCONFIRMED"
    );
  }

  const affectedRows =
    Object.getOwnPropertyDescriptor(
      result,
      "affectedRows"
    );

  if (
    !affectedRows ||
    !Object.prototype.hasOwnProperty.call(
      affectedRows, "value"
    )
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_CLAIM_OUTCOME_UNCONFIRMED"
    );
  }

  if (affectedRows.value === 0) return null;

  if (affectedRows.value !== 1) {
    throw new Error(
      "CAMPAIGN_REPLY_CLAIM_OUTCOME_UNCONFIRMED"
    );
  }

  assertCurrent();

  return Object.freeze({
    incomingId,
    claimId,
    executionRunId: runId,
    campaignRequestId: scope.campaignRequestId,
    authorityGeneration: scope.authorityGeneration,
    authorizedBy: scope.authorizedBy,
    memberId: recipient.memberId,
    mailboxKey: ownership.mailboxKey,
    agentId: ownership.agentId,
    providerMessageId: ownership.providerMessageId,
    providerThreadId: ownership.providerThreadId,
    claimWrittenInTransaction: true as const,
    recipientVerified: true as const,
    messageOwnershipVerified: true as const,
    schedulerLockedInTransaction: true as const,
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
