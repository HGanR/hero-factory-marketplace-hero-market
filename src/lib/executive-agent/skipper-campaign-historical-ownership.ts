import "server-only";

import { sql } from "drizzle-orm";

import {
  normalizeSkipperIncomingMessageOwnership,
  type SkipperIncomingMessageOwnership,
} from "./skipper-incoming-message-ownership";

type HistoricalOwnershipTransaction = {
  execute(
    query: ReturnType<typeof sql>
  ): Promise<unknown>;
};

export type CampaignHistoricalOwnershipEvidence =
  Readonly<{
    ownership: SkipperIncomingMessageOwnership;
    historicalLegacyConflictExcluded: true;
    checkedInTransaction: true;
    commitConfirmed: false;
    persistenceAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
  }>;

/**
 * Must execute inside the same transaction as
 * shared message ownership and campaign persistence.
 *
 * The caller must first establish its execution fence
 * and acquire exclusive shared message ownership.
 *
 * Historical legacy records do not establish mailbox
 * identity. Any matching provider message is therefore
 * treated as a conflict requiring separate review.
 *
 * Never transfer, delete, backfill or release ownership.
 */
export async function
assertSkipperCampaignHistoricalOwnership(
  transaction: HistoricalOwnershipTransaction,
  input: SkipperIncomingMessageOwnership,
  signal: AbortSignal
): Promise<CampaignHistoricalOwnershipEvidence> {
  signal.throwIfAborted();

  const ownership =
    normalizeSkipperIncomingMessageOwnership(input);

  if (
    !ownership ||
    ownership.ownerKind !== "campaign" ||
    ownership.campaignRequestId === null
  ) {
    throw new Error(
      "INVALID_CAMPAIGN_HISTORICAL_OWNERSHIP"
    );
  }

  const result = await transaction.execute(sql`
    SELECT id
    FROM skipper_incoming_correspondence
    WHERE BINARY gmailMessageId =
      BINARY ${ownership.providerMessageId}
    LIMIT 2
    FOR UPDATE
  `);

  signal.throwIfAborted();

  const rows = Array.isArray(result)
    ? result[0]
    : null;

  if (!Array.isArray(rows)) {
    throw new Error(
      "CAMPAIGN_HISTORICAL_OWNERSHIP_UNCONFIRMED"
    );
  }

  if (rows.length !== 0) {
    throw new Error(
      "CAMPAIGN_HISTORICAL_LEGACY_CONFLICT"
    );
  }

  signal.throwIfAborted();

  return Object.freeze({
    ownership,
    historicalLegacyConflictExcluded: true as const,
    checkedInTransaction: true as const,
    commitConfirmed: false as const,
    persistenceAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
