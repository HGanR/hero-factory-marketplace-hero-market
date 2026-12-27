import "server-only";

import { sql } from "drizzle-orm";
import { createHash } from "node:crypto";

export type SkipperIncomingMessageOwnership = Readonly<{
  mailboxKey: string;
  agentId: string;
  providerMessageId: string;
  providerThreadId: string;
  ownerKind: "legacy" | "campaign";
  ownerRecordId: string;
  campaignRequestId: string | null;
}>;

type OwnershipTransaction = {
  execute(query: ReturnType<typeof sql>): Promise<unknown>;
};

const HEX = /^[a-f0-9]{64}$/;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const PROVIDER_ID = /^[A-Za-z0-9_-]{1,191}$/;

const AGENT_ID = /^[A-Za-z0-9_.:-]{1,191}$/;

const FIELDS = [
  "mailboxKey",
  "agentId",
  "providerMessageId",
  "providerThreadId",
  "ownerKind",
  "ownerRecordId",
  "campaignRequestId",
] as const;

function validString(
  value: unknown,
  pattern: RegExp
): value is string {
  return (
    typeof value === "string" &&
    pattern.test(value)
  );
}

export function deriveSkipperCampaignIncomingId(
  mailboxKey: string,
  providerMessageId: string
): string {
  if (
    !validString(mailboxKey, HEX) ||
    !validString(providerMessageId, PROVIDER_ID)
  ) {
    throw new Error("INVALID_INCOMING_MESSAGE_IDENTITY");
  }

  return createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-incoming-v1",
      mailboxKey,
      providerMessageId,
    ]))
    .digest("hex");
}

export function normalizeSkipperIncomingMessageOwnership(
  input: unknown
): SkipperIncomingMessageOwnership | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    return null;
  }

  const keys = Reflect.ownKeys(input);

  if (
    keys.length !== FIELDS.length ||
    keys.some(key =>
      !FIELDS.includes(key as typeof FIELDS[number])
    )
  ) {
    return null;
  }

  const values: Record<string, unknown> = {};

  for (const field of FIELDS) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, field);

    if (
      !descriptor ||
      !Object.prototype.hasOwnProperty.call(
        descriptor,
        "value"
      )
    ) {
      return null;
    }

    values[field] = descriptor.value;
  }

  const {
    mailboxKey,
    agentId,
    providerMessageId,
    providerThreadId,
    ownerKind,
    ownerRecordId,
    campaignRequestId,
  } = values;

  if (
    !validString(mailboxKey, HEX) ||
    !validString(agentId, AGENT_ID) ||
    !validString(providerMessageId, PROVIDER_ID) ||
    !validString(providerThreadId, PROVIDER_ID) ||
    !validString(ownerRecordId, HEX)
  ) {
    return null;
  }

  if (ownerKind === "legacy") {
    if (campaignRequestId !== null) {
      return null;
    }

    const expectedId = createHash("sha256")
      .update(JSON.stringify([
        agentId,
        providerMessageId,
      ]))
      .digest("hex");

    if (ownerRecordId !== expectedId) {
      return null;
    }
  } else if (ownerKind === "campaign") {
    if (
      !validString(campaignRequestId, UUID) ||
      ownerRecordId !== deriveSkipperCampaignIncomingId(
        mailboxKey,
        providerMessageId
      )
    ) {
      return null;
    }
  } else {
    return null;
  }

  return Object.freeze({
    mailboxKey,
    agentId,
    providerMessageId,
    providerThreadId,
    ownerKind,
    ownerRecordId,
    campaignRequestId: campaignRequestId as string | null,
  });
}

/**
 * Must run inside the caller's existing write transaction.
 *
 * The caller must establish its authorization and
 * execution fence before invoking this function.
 *
 * A rejected or uncertain outcome must abort the
 * caller's transaction. Never continue to persistence.
 */
export async function acquireSkipperIncomingMessageOwnership(
  transaction: OwnershipTransaction,
  input: SkipperIncomingMessageOwnership,
  signal: AbortSignal
): Promise<Readonly<{
  ownership: SkipperIncomingMessageOwnership;
  ownershipConfirmedInTransaction: true;
  commitConfirmed: false;
  replyAuthorized: false;
  notificationAuthorized: false;
  transmissionAuthorized: false;
  ownershipReleaseAllowed: false;
}>> {
  signal.throwIfAborted();

  const owner =
    normalizeSkipperIncomingMessageOwnership(input);

  if (!owner) {
    throw new Error("INVALID_INCOMING_MESSAGE_OWNERSHIP");
  }

  await transaction.execute(sql`
    INSERT INTO skipper_incoming_message_ownership (
      mailboxKey,
      providerMessageId,
      agentId,
      providerThreadId,
      ownerKind,
      ownerRecordId,
      campaignRequestId,
      ownershipVersion,
      acquiredAt
    )
    VALUES (
      ${owner.mailboxKey},
      ${owner.providerMessageId},
      ${owner.agentId},
      ${owner.providerThreadId},
      ${owner.ownerKind},
      ${owner.ownerRecordId},
      ${owner.campaignRequestId},
      1,
      UTC_TIMESTAMP(6)
    )
    ON DUPLICATE KEY UPDATE
      ownershipVersion = ownershipVersion
  `);

  signal.throwIfAborted();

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
      mailboxKey = ${owner.mailboxKey}
      AND providerMessageId = ${owner.providerMessageId}
    )
    OR (
      agentId = ${owner.agentId}
      AND providerMessageId = ${owner.providerMessageId}
    )
    OR (
      ownerKind = ${owner.ownerKind}
      AND ownerRecordId = ${owner.ownerRecordId}
    )
    LIMIT 2
    FOR UPDATE
  `);

  signal.throwIfAborted();

  const rows = Array.isArray(result)
    ? result[0]
    : null;

  if (
    !Array.isArray(rows) ||
    rows.length !== 1 ||
    !rows[0] ||
    typeof rows[0] !== "object"
  ) {
    throw new Error("INCOMING_MESSAGE_OWNERSHIP_UNCONFIRMED");
  }

  const row = rows[0] as Record<string, unknown>;

  if (
    row.ownershipVersion !== 1 &&
    row.ownershipVersion !== "1"
  ) {
    throw new Error("INCOMING_MESSAGE_OWNERSHIP_UNCONFIRMED");
  }

  for (const field of FIELDS) {
    const descriptor =
      Object.getOwnPropertyDescriptor(row, field);

    if (
      !descriptor ||
      !Object.prototype.hasOwnProperty.call(
        descriptor,
        "value"
      ) ||
      descriptor.value !== owner[field]
    ) {
      throw new Error("INCOMING_MESSAGE_OWNERSHIP_CONFLICT");
    }
  }

  signal.throwIfAborted();

  return Object.freeze({
    ownership: owner,
    ownershipConfirmedInTransaction: true,
    commitConfirmed: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
  });
}
