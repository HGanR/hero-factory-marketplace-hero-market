import "server-only";

import type {
  CampaignConversationThread,
} from "./skipper-campaign-conversation-threads";

const MAX_MESSAGES = 250;

const PROVIDER_ID = /^[A-Za-z0-9_-]{1,191}$/;

type CampaignThreadMessage = Readonly<{
  messageId: string;
  threadId: string;
  internalDateMs: number;
  labels: readonly string[];
}>;

export type CampaignThreadMetadata = Readonly<{
  reservationId: string;
  providerThreadId: string;
  originalProviderMessageId: string;
  originalMessageVerified: true;
  incomingCandidates: readonly CampaignThreadMessage[];
  metadataOnly: true;
  senderIdentityVerified: false;
  contentReadAuthorized: false;
  replyAuthorized: false;
  notificationAuthorized: false;
  transmissionAuthorized: false;
  ownershipReleaseAllowed: false;
}>;

function record(
  value: unknown
): Record<string, unknown> | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) return null;

  return value as Record<string, unknown>;
}

function providerId(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    PROVIDER_ID.test(value)
  );
}

/**
 * Validate metadata for one persisted campaign thread.
 *
 * Pure validation only. No provider access, mailbox
 * enumeration, content retrieval, mutation or authority
 * grant.
 *
 * Candidate messages require independent sender and
 * recipient verification before content processing.
 */
export function validateSkipperCampaignThreadMetadata(
  input: unknown,
  expected: Pick<CampaignConversationThread,"reservationId"|"providerThreadId"|"providerMessageId"|"providerAcceptedAtMs">,
  nowMs: number = Date.now()
): CampaignThreadMetadata | null {
  if (
    !expected ||
    !Object.isFrozen(expected) ||
    typeof expected.reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(
      expected.reservationId
    ) ||
    !providerId(expected.providerThreadId) ||
    !providerId(expected.providerMessageId) ||
    !Number.isSafeInteger(
      expected.providerAcceptedAtMs
    ) ||
    expected.providerAcceptedAtMs <= 0 ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < expected.providerAcceptedAtMs
  ) return null;

  const thread = record(input);

  if (
    !thread ||
    thread.id !== expected.providerThreadId ||
    !Array.isArray(thread.messages) ||
    thread.messages.length === 0 ||
    thread.messages.length > MAX_MESSAGES
  ) return null;

  const seen = new Set<string>();

  const messages: CampaignThreadMessage[] = [];

  for (const item of thread.messages) {
    const message = record(item);

    if (
      !message ||
      !providerId(message.id) ||
      seen.has(message.id) ||
      message.threadId !== expected.providerThreadId ||
      typeof message.internalDate !== "string" ||
      !/^[0-9]{1,16}$/.test(message.internalDate) ||
      !Array.isArray(message.labelIds) ||
      message.labelIds.length > 100
    ) return null;

    const timestamp = Number(message.internalDate);

    if (
      !Number.isSafeInteger(timestamp) ||
      timestamp <= 0 ||
      timestamp > nowMs
    ) return null;

    const labels: string[] = [];

    for (const label of message.labelIds) {
      if (
        typeof label !== "string" ||
        !/^[A-Za-z0-9_-]{1,191}$/.test(label) ||
        labels.includes(label)
      ) return null;

      labels.push(label);
    }

    seen.add(message.id);

    messages.push(Object.freeze({
      messageId: message.id,
      threadId: expected.providerThreadId,
      internalDateMs: timestamp,
      labels: Object.freeze(labels),
    }));
  }

  const original = messages.find(
    message =>
      message.messageId === expected.providerMessageId
  );

  if (
    !original ||
    !original.labels.includes("SENT") ||
    original.labels.some(label =>
      ["DRAFT", "SPAM", "TRASH"].includes(label)
    )
  ) return null;

  const earliestCandidate = Math.max(
    original.internalDateMs,
    expected.providerAcceptedAtMs
  );

  const candidates = messages.filter(message =>
    message.messageId !== original.messageId &&
    message.internalDateMs > earliestCandidate &&
    !message.labels.some(label =>
      ["SENT", "DRAFT", "SPAM", "TRASH"].includes(label)
    )
  );

  candidates.sort((left, right) =>
    left.internalDateMs - right.internalDateMs ||
    left.messageId.localeCompare(right.messageId)
  );

  return Object.freeze({
    reservationId: expected.reservationId,
    providerThreadId: expected.providerThreadId,
    originalProviderMessageId:
      expected.providerMessageId,
    originalMessageVerified: true as const,
    incomingCandidates: Object.freeze(candidates),
    metadataOnly: true as const,
    senderIdentityVerified: false as const,
    contentReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
