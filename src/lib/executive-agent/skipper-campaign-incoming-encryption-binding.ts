import "server-only";

import { createHash } from "node:crypto";

import {
  deriveSkipperCampaignIncomingId,
  normalizeSkipperIncomingMessageOwnership,
} from "./skipper-incoming-message-ownership";

export type CampaignIncomingEncryptionBinding =
  Readonly<{
    id: string;
    mailboxKey: string;
    agentId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    incomingRunId: string;
    outboundReservationId: string;
    registrationAttemptId: string;
    authorizedBy: number;
    memberId: number;
    providerMessageId: string;
    providerThreadId: string;
    originalProviderMessageId: string;
    receivedAtMs: number;
    providerAcceptedAtMs: number;
  }>;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const PROVIDER_ID = /^[A-Za-z0-9_-]{1,191}$/;

const RESERVATION = /^skipper-[a-f0-9]{64}$/;

const FIELDS = [
  "id",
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

function positiveInteger(
  value: unknown
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

/**
 * Validate immutable campaign correspondence metadata.
 *
 * Pure validation only. No database access, encryption,
 * provider access or authorization is performed.
 */
export function normalizeSkipperCampaignIncomingBinding(
  input: unknown
): CampaignIncomingEncryptionBinding | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return null;

  const keys = Reflect.ownKeys(input);

  if (
    keys.length !== FIELDS.length ||
    keys.some(key =>
      !FIELDS.includes(
        key as typeof FIELDS[number]
      )
    )
  ) return null;

  const values: Record<string, unknown> = {};

  for (const field of FIELDS) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, field);

    if (
      !descriptor ||
      descriptor.enumerable !== true ||
      !Object.prototype.hasOwnProperty.call(
        descriptor,
        "value"
      )
    ) return null;

    values[field] = descriptor.value;
  }

  const {
    id,
    mailboxKey,
    agentId,
    campaignRequestId,
    authorityGeneration,
    incomingRunId,
    outboundReservationId,
    registrationAttemptId,
    authorizedBy,
    memberId,
    providerMessageId,
    providerThreadId,
    originalProviderMessageId,
    receivedAtMs,
    providerAcceptedAtMs,
  } = values;

  const ownership =
    normalizeSkipperIncomingMessageOwnership({
      mailboxKey,
      agentId,
      providerMessageId,
      providerThreadId,
      ownerKind: "campaign",
      ownerRecordId: id,
      campaignRequestId,
    });

  if (!ownership) return null;

  if (
    !validString(campaignRequestId, UUID) ||
    !validString(authorityGeneration, UUID) ||
    !validString(incomingRunId, UUID) ||
    !validString(registrationAttemptId, UUID) ||
    !validString(outboundReservationId, RESERVATION) ||
    !validString(originalProviderMessageId, PROVIDER_ID)
  ) return null;

  if (
    new Set([
      campaignRequestId,
      authorityGeneration,
      incomingRunId,
      registrationAttemptId,
    ]).size !== 4
  ) return null;

  if (
    !positiveInteger(authorizedBy) ||
    authorizedBy > 2147483647 ||
    !positiveInteger(memberId) ||
    !positiveInteger(receivedAtMs) ||
    !positiveInteger(providerAcceptedAtMs) ||
    receivedAtMs <= providerAcceptedAtMs ||
    providerMessageId === originalProviderMessageId
  ) return null;

  if (
    ownership.ownerRecordId !==
      deriveSkipperCampaignIncomingId(
        ownership.mailboxKey,
        ownership.providerMessageId
      )
  ) return null;

  return Object.freeze({
    id: ownership.ownerRecordId,
    mailboxKey: ownership.mailboxKey,
    agentId: ownership.agentId,
    campaignRequestId,
    authorityGeneration,
    incomingRunId,
    outboundReservationId,
    registrationAttemptId,
    authorizedBy,
    memberId,
    providerMessageId: ownership.providerMessageId,
    providerThreadId: ownership.providerThreadId,
    originalProviderMessageId,
    receivedAtMs,
    providerAcceptedAtMs,
  });
}

/**
 * Derive a versioned encryption context from every
 * immutable persisted campaign association.
 *
 * This context is intended for the existing AES-GCM
 * encryption helper's recordId argument.
 *
 * A digest is not an authorization or signature.
 */
export function deriveSkipperCampaignIncomingEncryptionBinding(
  input: unknown
): string {
  const binding =
    normalizeSkipperCampaignIncomingBinding(input);

  if (!binding) {
    throw new Error(
      "INVALID_CAMPAIGN_INCOMING_ENCRYPTION_BINDING"
    );
  }

  const digest = createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-incoming-encryption-binding-v1",
      ...FIELDS.map(field => binding[field]),
    ]))
    .digest("hex");

  return "campaign-incoming-v1:" + digest;
}
