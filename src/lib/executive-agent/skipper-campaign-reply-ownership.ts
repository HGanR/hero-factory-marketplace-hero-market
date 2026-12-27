import "server-only";

import { sql } from "drizzle-orm";

import {
  normalizeSkipperIncomingMessageOwnership,
  type SkipperIncomingMessageOwnership,
} from "./skipper-incoming-message-ownership";

import {
  assertSkipperCampaignHistoricalOwnership,
} from "./skipper-campaign-historical-ownership";

type ReplyOwnershipTransaction = {
  execute(
    query: ReturnType<typeof sql>
  ): Promise<unknown>;
};

export type CampaignReplyOwnershipEvidence =
  Readonly<{
    ownership: SkipperIncomingMessageOwnership;
    existingOwnershipVerified: true;
    historicalLegacyConflictExcluded: true;
    checkedInTransaction: true;
    recipientVerified: false;
    queueClaimAuthorized: false;
    decryptionAuthorized: false;
    draftAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
    automaticRetryAllowed: false;
    commitConfirmed: false;
  }>;

function enabled(): boolean {
  return process.env
    .SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED
      === "true";
}

/**
 * Verify existing campaign message ownership.
 *
 * Caller must establish the campaign reply scope
 * and scheduler fence in the same transaction.
 *
 * Never create, transfer or release ownership.
 */
export async function
inspectLockedSkipperCampaignReplyOwnership(
  transaction: ReplyOwnershipTransaction,
  input: SkipperIncomingMessageOwnership,
  signal: AbortSignal
): Promise<CampaignReplyOwnershipEvidence> {
  signal.throwIfAborted();

  if (!enabled()) {
    throw new Error(
      "CAMPAIGN_REPLY_OWNERSHIP_DISABLED"
    );
  }

  const ownership =
    normalizeSkipperIncomingMessageOwnership(input);

  if (
    !ownership ||
    ownership.ownerKind !== "campaign" ||
    ownership.campaignRequestId === null
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_OWNERSHIP_INVALID"
    );
  }

  const result = await transaction.execute(sql`
    SELECT
      mailboxKey,
      providerMessageId,
      agentId,
      providerThreadId,
      ownerKind,
      ownerRecordId,
      campaignRequestId,
      ownershipVersion

    FROM skipper_incoming_message_ownership

    WHERE (
      mailboxKey = ${ownership.mailboxKey}
      AND providerMessageId =
        ${ownership.providerMessageId}
    )
    OR (
      agentId = ${ownership.agentId}
      AND providerMessageId =
        ${ownership.providerMessageId}
    )
    OR (
      ownerKind = ${ownership.ownerKind}
      AND ownerRecordId =
        ${ownership.ownerRecordId}
    )

    LIMIT 2
    FOR UPDATE
  `);

  signal.throwIfAborted();

  if (!enabled()) {
    throw new Error(
      "CAMPAIGN_REPLY_OWNERSHIP_DISABLED"
    );
  }

  const rows = Array.isArray(result)
    ? result[0]
    : null;

  if (
    !Array.isArray(rows) ||
    rows.length !== 1
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_OWNERSHIP_UNCONFIRMED"
    );
  }

  const rawRow = rows[0];

  if (
    !rawRow ||
    typeof rawRow !== "object" ||
    Array.isArray(rawRow)
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_OWNERSHIP_UNCONFIRMED"
    );
  }

  const row: Record<string, unknown> =
    Object.create(null);

  for (const field of [
    "mailboxKey",
    "agentId",
    "providerMessageId",
    "providerThreadId",
    "ownerKind",
    "ownerRecordId",
    "campaignRequestId",
    "ownershipVersion",
  ]) {
    const descriptor =
      Object.getOwnPropertyDescriptor(
        rawRow, field
      );

    if (
      !descriptor ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) {
      throw new Error(
        "CAMPAIGN_REPLY_OWNERSHIP_CONFLICT"
      );
    }

    row[field] = descriptor.value;
  }

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    (
      row.ownershipVersion !== 1 &&
      row.ownershipVersion !== "1"
    ) ||
    row.mailboxKey !== ownership.mailboxKey ||
    row.agentId !== ownership.agentId ||
    row.providerMessageId !==
      ownership.providerMessageId ||
    row.providerThreadId !==
      ownership.providerThreadId ||
    row.ownerKind !== "campaign" ||
    row.ownerRecordId !==
      ownership.ownerRecordId ||
    row.campaignRequestId !==
      ownership.campaignRequestId
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_OWNERSHIP_CONFLICT"
    );
  }

  const historical =
    await assertSkipperCampaignHistoricalOwnership(
      transaction,
      ownership,
      signal
    );

  signal.throwIfAborted();

  if (!enabled()) {
    throw new Error(
      "CAMPAIGN_REPLY_OWNERSHIP_DISABLED"
    );
  }

  if (
    !Object.isFrozen(historical) ||
    historical.historicalLegacyConflictExcluded
      !== true ||
    historical.checkedInTransaction !== true ||
    historical.commitConfirmed !== false ||
    historical.persistenceAuthorized !== false ||
    historical.replyAuthorized !== false ||
    historical.notificationAuthorized !== false ||
    historical.transmissionAuthorized !== false ||
    historical.ownershipReleaseAllowed !== false ||
    !historical.ownership ||
    historical.ownership.mailboxKey !==
      ownership.mailboxKey ||
    historical.ownership.agentId !==
      ownership.agentId ||
    historical.ownership.providerMessageId !==
      ownership.providerMessageId ||
    historical.ownership.providerThreadId !==
      ownership.providerThreadId ||
    historical.ownership.ownerKind !==
      ownership.ownerKind ||
    historical.ownership.ownerRecordId !==
      ownership.ownerRecordId ||
    historical.ownership.campaignRequestId !==
      ownership.campaignRequestId
  ) {
    throw new Error(
      "CAMPAIGN_REPLY_HISTORICAL_OWNERSHIP_UNVERIFIED"
    );
  }

  return Object.freeze({
    ownership,
    existingOwnershipVerified: true as const,
    historicalLegacyConflictExcluded: true as const,
    checkedInTransaction: true as const,
    recipientVerified: false as const,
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
