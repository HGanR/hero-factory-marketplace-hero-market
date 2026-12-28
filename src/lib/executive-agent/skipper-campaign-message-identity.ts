import "server-only";

import {
  deriveSkipperCampaignSubjectDigest,
} from "./skipper-campaign-message-subject";

import type {
  CampaignConversationThread,
} from "./skipper-campaign-conversation-threads";

import type {
  CampaignThreadMetadata,
} from "./skipper-campaign-thread-metadata";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

const PROVIDER_ID = /^[A-Za-z0-9_-]{1,191}$/;

const MESSAGE_ID =
  /^<[^<>\s\x00-\x1f\x7f]{1,250}>$/;

const EXCLUDED_LABELS = [
  "SENT",
  "DRAFT",
  "SPAM",
  "TRASH",
];

const MAX_HEADERS = 100;

const MAX_HEADER_VALUE_LENGTH = 8192;

export type CampaignMessageIdentity =
  Readonly<{
    reservationId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    memberId: number;
    providerMessageId: string;
    providerThreadId: string;
    internalDateMs: number;
    senderEmail: string;
    recipientMailbox: string;
    internetMessageId: string;
    subjectDigest: string;
    metadataOnly: true;
    senderAddressMatched: true;
    recipientMailboxMatched: true;
    conversationMatched: true;
    automatedResponseExcluded: true;
    senderIdentityVerified: false;
    cryptographicAuthenticationVerified: false;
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

function canonicalAddress(
  value: unknown
): value is string {
  return (
    typeof value === "string" &&
    normalizeCorrespondenceAddress(value) === value
  );
}

/**
 * Conservative single-address header parsing.
 *
 * Reject ambiguous address lists, groups, comments,
 * control characters and unexpected redirection.
 *
 * Address consistency is not sender authentication.
 */
function singleAddress(
  value: string
): string | null {
  if (
    typeof value !== "string" ||
    /[\x00-\x1f\x7f,;:()]/.test(value)
  ) return null;

  const input = value.trim();

  const bracketed = input.match(
    /^([^<>]*)<([^<>]+)>$/
  );

  if (bracketed) {
    const displayName = bracketed[1].trim();

    if (/[@\\"]/.test(displayName)) return null;
  }

  return normalizeCorrespondenceAddress(input);
}

/**
 * Validate header consistency for one incoming candidate
 * belonging to one persisted campaign conversation.
 *
 * Pure validation only. No provider access, mailbox
 * enumeration, message body retrieval, mutation,
 * transmission or authority grant.
 *
 * Authentication-Results and similar message headers
 * are not independently trusted authentication evidence.
 */
export function validateSkipperCampaignMessageIdentity(
  input: unknown,
  expected: Pick<CampaignConversationThread,"reservationId"|"providerThreadId"|"providerMessageId"|"providerAcceptedAtMs"|"recipientEmail"|"memberId"|"campaignRequestId"|"authorityGeneration">,
  metadata: CampaignThreadMetadata,
  candidateMessageId: string,
  mailbox: string
): CampaignMessageIdentity | null {
  if (
    !expected ||
    !Object.isFrozen(expected) ||
    !metadata ||
    !Object.isFrozen(metadata) ||
    !canonicalAddress(expected.recipientEmail) ||
    !canonicalAddress(mailbox) ||
    mailbox === expected.recipientEmail ||
    typeof expected.reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(
      expected.reservationId
    ) ||
    !Number.isSafeInteger(expected.memberId) ||
    expected.memberId <= 0 ||
    typeof expected.campaignRequestId !== "string" ||
    !expected.campaignRequestId ||
    typeof expected.authorityGeneration !== "string" ||
    !expected.authorityGeneration ||
    typeof expected.providerThreadId !== "string" ||
    !PROVIDER_ID.test(expected.providerThreadId) ||
    typeof expected.providerMessageId !== "string" ||
    !PROVIDER_ID.test(expected.providerMessageId) ||
    !Number.isSafeInteger(expected.providerAcceptedAtMs) ||
    expected.providerAcceptedAtMs <= 0 ||
    typeof candidateMessageId !== "string" ||
    !PROVIDER_ID.test(candidateMessageId) ||
    candidateMessageId === expected.providerMessageId
  ) return null;

  if (
    metadata.reservationId !== expected.reservationId ||
    metadata.providerThreadId !==
      expected.providerThreadId ||
    metadata.originalProviderMessageId !==
      expected.providerMessageId ||
    metadata.originalMessageVerified !== true ||
    metadata.metadataOnly !== true ||
    metadata.senderIdentityVerified !== false ||
    metadata.contentReadAuthorized !== false ||
    metadata.replyAuthorized !== false ||
    metadata.notificationAuthorized !== false ||
    metadata.transmissionAuthorized !== false ||
    metadata.ownershipReleaseAllowed !== false ||
    !Array.isArray(metadata.incomingCandidates) ||
    !Object.isFrozen(metadata.incomingCandidates) ||
    metadata.incomingCandidates.length > 250
  ) return null;

  const candidates =
    metadata.incomingCandidates.filter(
      candidate =>
        candidate?.messageId === candidateMessageId
    );

  if (
    candidates.length !== 1 ||
    !Object.isFrozen(candidates[0])
  ) return null;

  const candidate = candidates[0];

  if (
    candidate.threadId !== expected.providerThreadId ||
    !Number.isSafeInteger(candidate.internalDateMs) ||
    candidate.internalDateMs <=
      expected.providerAcceptedAtMs ||
    !Array.isArray(candidate.labels) ||
    !Object.isFrozen(candidate.labels) ||
    candidate.labels.length > 100 ||
    candidate.labels.some((label: unknown) =>
      typeof label !== "string" ||
      !PROVIDER_ID.test(label) ||
      EXCLUDED_LABELS.includes(label)
    ) ||
    new Set(candidate.labels).size !==
      candidate.labels.length
  ) return null;

  const message = record(input);

  if (
    !message ||
    message.id !== candidateMessageId ||
    message.threadId !== expected.providerThreadId ||
    typeof message.internalDate !== "string" ||
    !/^[0-9]{1,16}$/.test(message.internalDate) ||
    Number(message.internalDate) !==
      candidate.internalDateMs ||
    !Array.isArray(message.labelIds) ||
    message.labelIds.length !== candidate.labels.length ||
    message.labelIds.some(label =>
      typeof label !== "string" ||
      !candidate.labels.includes(label) ||
      EXCLUDED_LABELS.includes(label)
    ) ||
    new Set(message.labelIds).size !==
      message.labelIds.length
  ) return null;

  const payload = record(message.payload);

  if (
    !payload ||
    !Array.isArray(payload.headers) ||
    payload.headers.length === 0 ||
    payload.headers.length > MAX_HEADERS
  ) return null;

  const headers = new Map<string, string[]>();

  for (const item of payload.headers) {
    const header = record(item);

    if (
      !header ||
      typeof header.name !== "string" ||
      !/^[A-Za-z0-9-]{1,100}$/.test(header.name) ||
      typeof header.value !== "string" ||
      header.value.length > MAX_HEADER_VALUE_LENGTH ||
      /[\x00-\x1f\x7f]/.test(header.value)
    ) return null;

    const name = header.name.toLowerCase();

    const values = headers.get(name) ?? [];

    values.push(header.value);

    headers.set(name, values);
  }

  const values = (name: string): string[] =>
    headers.get(name.toLowerCase()) ?? [];

  const from = values("From");
  const replyTo = values("Reply-To");
  const to = values("To");
  const cc = values("Cc");
  const sender = values("Sender");

  if (
    from.length !== 1 ||
    singleAddress(from[0]) !==
      expected.recipientEmail ||
    replyTo.length > 1 ||
    (
      replyTo.length === 1 &&
      singleAddress(replyTo[0]) !==
        expected.recipientEmail
    ) ||
    sender.length > 1 ||
    (
      sender.length === 1 &&
      singleAddress(sender[0]) !==
        expected.recipientEmail
    ) ||
    to.length > 1 ||
    cc.length > 1
  ) return null;

  const recipients = [...to, ...cc];

  if (
    recipients.length === 0 ||
    recipients.some(value =>
      singleAddress(value) === null
    ) ||
    !recipients.some(value =>
      singleAddress(value) === mailbox
    )
  ) return null;

  const deliveredTo = values("Delivered-To");

  if (
    deliveredTo.length > 1 ||
    (
      deliveredTo.length === 1 &&
      singleAddress(deliveredTo[0]) !== mailbox
    )
  ) return null;

  const autoSubmitted = values("Auto-Submitted");

  const precedence = values("Precedence");

  const returnPath = values("Return-Path");

  if (
    autoSubmitted.length > 1 ||
    autoSubmitted.some(value =>
      value.trim().toLowerCase() !== "no"
    ) ||
    precedence.length > 1 ||
    precedence.some(value =>
      /^(bulk|list|junk)$/i.test(value.trim())
    ) ||
    returnPath.length > 1 ||
    returnPath.some(value =>
      !value.trim() || value.trim() === "<>"
    ) ||
    [
      "List-Id",
      "List-Unsubscribe",
      "X-Autoreply",
      "X-Autorespond",
      "X-Auto-Response-Suppress",
      "X-Failed-Recipients",
      "Resent-From",
      "Resent-Sender",
      "Resent-To",
      "Resent-Cc",
      "Resent-Bcc",
    ].some(name => values(name).length > 0)
  ) return null;

  const messageIds = values("Message-ID");

  const subjects = values("Subject");

  if (
    messageIds.length !== 1 ||
    !MESSAGE_ID.test(messageIds[0]) ||
    subjects.length !== 1 ||
    !subjects[0].trim() ||
    subjects[0].length > 998
  ) return null;

  const subjectDigest =
    deriveSkipperCampaignSubjectDigest(subjects[0]);

  if (subjectDigest === null) return null;

  const references = values("References");

  const inReplyTo = values("In-Reply-To");

  if (
    references.length > 1 ||
    inReplyTo.length > 1 ||
    inReplyTo.some(value =>
      !MESSAGE_ID.test(value.trim())
    ) ||
    references.some(value => {
      const chain = value.trim().split(/\s+/);

      return (
        chain.length > 100 ||
        chain.some(id => !MESSAGE_ID.test(id))
      );
    })
  ) return null;

  return Object.freeze({
    reservationId: expected.reservationId,
    campaignRequestId: expected.campaignRequestId,
    authorityGeneration: expected.authorityGeneration,
    memberId: expected.memberId,
    providerMessageId: candidateMessageId,
    providerThreadId: expected.providerThreadId,
    internalDateMs: candidate.internalDateMs,
    senderEmail: expected.recipientEmail,
    recipientMailbox: mailbox,
    internetMessageId: messageIds[0],
    subjectDigest,
    metadataOnly: true as const,
    senderAddressMatched: true as const,
    recipientMailboxMatched: true as const,
    conversationMatched: true as const,
    automatedResponseExcluded: true as const,
    senderIdentityVerified: false as const,
    cryptographicAuthenticationVerified: false as const,
    contentReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
