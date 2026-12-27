import "server-only";

import { createHash } from "node:crypto";

import {
  normalizeSkipperCampaignIncomingBinding,
  deriveSkipperCampaignIncomingEncryptionBinding,
} from "./skipper-campaign-incoming-encryption-binding";

import {
  deriveSkipperCampaignSubjectDigest,
} from "./skipper-campaign-message-subject";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

import {
  encryptSkipperCorrespondence,
  decryptSkipperCorrespondence,
} from "./skipper-correspondence-encryption";

const MAX_BODY_BYTES = 32768;
const MAX_ENVELOPE_BYTES = 262144;

const DENIED = {
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
} as const;

const RESTRICTED = {
  ...DENIED,
  ownershipReleaseAllowed: false,
} as const;

const UNVERIFIED = {
  senderIdentityVerified: false,
  cryptographicAuthenticationVerified: false,
} as const;

export type CampaignIncomingEncryptedContent =
  Readonly<{
    id: string;
    contentEncrypted: string;
    encryptionBindingVersion: 1;
    contentVersion: 1;
    senderAddressMatched: true;
    cryptographicAuthenticationVerified: false;
    untrustedContent: true;
    persistenceAuthorized: false;
    commitConfirmed: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
  }>;

function snapshot(
  input: unknown,
  fields: readonly string[]
): Record<string, unknown> | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !Object.isFrozen(input)
  ) return null;

  const keys = Reflect.ownKeys(input);

  if (
    keys.length !== fields.length ||
    keys.some(key =>
      typeof key !== "string" ||
      !fields.includes(key)
    )
  ) return null;

  const result: Record<string, unknown> = {};

  for (const field of fields) {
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

    result[field] = descriptor.value;
  }

  return result;
}

function matches(
  input: Record<string, unknown>,
  expected: Record<string, unknown>
): boolean {
  return Object.entries(expected).every(
    ([key, value]) => input[key] === value
  );
}

function canonicalAddress(
  input: unknown
): input is string {
  return (
    typeof input === "string" &&
    input.length <= 320 &&
    normalizeCorrespondenceAddress(input) === input
  );
}

/**
 * Prepare encrypted campaign correspondence.
 *
 * Receipt consistency is not independent proof of
 * authorization or provider authenticity.
 *
 * The caller must independently verify the current
 * persisted campaign, member and mailbox association
 * under the eventual persistence transaction.
 *
 * No database access, provider access, reply,
 * notification, transmission or ownership release.
 */
export function encryptSkipperCampaignIncomingContent(
  bindingInput: unknown,
  receiptInput: unknown,
  expectedSenderEmail: string,
  expectedMailbox: string
): CampaignIncomingEncryptedContent {
  const reject = (): never => {
    throw new Error(
      "INVALID_CAMPAIGN_INCOMING_CONTENT"
    );
  };

  const binding =
    normalizeSkipperCampaignIncomingBinding(
      bindingInput
    );

  if (
    !binding ||
    !canonicalAddress(expectedSenderEmail) ||
    !canonicalAddress(expectedMailbox) ||
    expectedSenderEmail === expectedMailbox
  ) return reject();

  const mailboxKey = createHash("sha256")
    .update(expectedMailbox, "utf8")
    .digest("hex");

  if (mailboxKey !== binding.mailboxKey) {
    return reject();
  }

  const receiptFlags = {
    providerContentRetrieved: true,
    untrustedContent: true,
    persistedRevalidationConfirmed: true,
    providerHeadersRetrieved: true,
    metadataOnly: false,
    contentReadAuthorized: false,
    ...UNVERIFIED,
    ...RESTRICTED,
  };

  const receipt = snapshot(receiptInput, [
    "campaignRunId",
    "campaignRequestId",
    "authorityGeneration",
    "reservationId",
    "identity",
    "subject",
    "body",
    ...Object.keys(receiptFlags),
  ]);

  if (
    !receipt ||
    !matches(receipt, receiptFlags) ||
    receipt.campaignRunId !== binding.incomingRunId ||
    receipt.campaignRequestId !==
      binding.campaignRequestId ||
    receipt.authorityGeneration !==
      binding.authorityGeneration ||
    receipt.reservationId !==
      binding.outboundReservationId
  ) return reject();

  const identityFlags = {
    metadataOnly: true,
    senderAddressMatched: true,
    recipientMailboxMatched: true,
    conversationMatched: true,
    automatedResponseExcluded: true,
    contentReadAuthorized: false,
    ...UNVERIFIED,
    ...RESTRICTED,
  };

  const identity = snapshot(receipt.identity, [
    "reservationId",
    "campaignRequestId",
    "authorityGeneration",
    "memberId",
    "providerMessageId",
    "providerThreadId",
    "internalDateMs",
    "senderEmail",
    "recipientMailbox",
    "internetMessageId",
    "subjectDigest",
    ...Object.keys(identityFlags),
  ]);

  if (
    !identity ||
    !matches(identity, identityFlags) ||
    !matches(identity, {
      reservationId: binding.outboundReservationId,
      campaignRequestId: binding.campaignRequestId,
      authorityGeneration: binding.authorityGeneration,
      memberId: binding.memberId,
      providerMessageId: binding.providerMessageId,
      providerThreadId: binding.providerThreadId,
      internalDateMs: binding.receivedAtMs,
      senderEmail: expectedSenderEmail,
      recipientMailbox: expectedMailbox,
    }) ||
    typeof identity.internetMessageId !== "string" ||
    !/^<[^<>\s\x00-\x1f\x7f]{1,250}>$/.test(
      identity.internetMessageId
    )
  ) return reject();

  const subjectFlags = {
    subjectDigestVersion: 1,
    subjectBindingConfirmed: true,
    untrustedContent: true,
    ...UNVERIFIED,
    ...RESTRICTED,
  };

  const subject = snapshot(receipt.subject, [
    "subject",
    "subjectDigest",
    ...Object.keys(subjectFlags),
  ]);

  if (
    !subject ||
    !matches(subject, subjectFlags) ||
    typeof subject.subject !== "string"
  ) return reject();

  const subjectDigest =
    deriveSkipperCampaignSubjectDigest(
      subject.subject
    );

  if (
    subjectDigest === null ||
    subject.subjectDigest !== subjectDigest ||
    identity.subjectDigest !== subjectDigest
  ) return reject();

  const bodyFlags = {
    contentType: "text/plain",
    untrustedContent: true,
    attachmentsProcessed: false,
    htmlProcessed: false,
    ...DENIED,
  };

  const body = snapshot(receipt.body, [
    "bodyText",
    "byteLength",
    ...Object.keys(bodyFlags),
  ]);

  if (
    !body ||
    !matches(body, bodyFlags) ||
    typeof body.bodyText !== "string" ||
    !body.bodyText.trim() ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(
      body.bodyText
    )
  ) return reject();

  const bodyBytes = Buffer.byteLength(
    body.bodyText,
    "utf8"
  );

  if (
    bodyBytes <= 0 ||
    bodyBytes > MAX_BODY_BYTES ||
    body.byteLength !== bodyBytes ||
    Buffer.from(body.bodyText, "utf8")
      .toString("utf8") !== body.bodyText ||
    Buffer.from(subject.subject, "utf8")
      .toString("utf8") !== subject.subject
  ) return reject();

  const plaintext = JSON.stringify({
    format: "skipper-campaign-incoming-content-v1",
    contentVersion: 1,
    subject: subject.subject,
    subjectDigest,
    bodyText: body.bodyText,
    bodyByteLength: bodyBytes,
    contentType: "text/plain",
    senderEmail: expectedSenderEmail,
    recipientMailbox: expectedMailbox,
    internetMessageId: identity.internetMessageId,
    providerMessageId: binding.providerMessageId,
    providerThreadId: binding.providerThreadId,
    receivedAtMs: binding.receivedAtMs,
    senderAddressMatched: true,
    senderIdentityVerified: false,
    cryptographicAuthenticationVerified: false,
    untrustedContent: true,
    attachmentsProcessed: false,
    htmlProcessed: false,
    ...RESTRICTED,
  });

  if (
    Buffer.byteLength(plaintext, "utf8") >
      MAX_ENVELOPE_BYTES
  ) return reject();

  const encryptionContext =
    deriveSkipperCampaignIncomingEncryptionBinding(
      binding
    );

  const contentEncrypted =
    encryptSkipperCorrespondence(
      plaintext,
      encryptionContext
    );

  return Object.freeze({
    id: binding.id,
    contentEncrypted,
    encryptionBindingVersion: 1 as const,
    contentVersion: 1 as const,
    senderAddressMatched: true as const,
    cryptographicAuthenticationVerified: false as const,
    untrustedContent: true as const,
    persistenceAuthorized: false as const,
    commitConfirmed: false as const,
    ...RESTRICTED,
  });
}


export type CampaignIncomingRecoveredContent =
  Readonly<{
    id: string;
    contentVersion: 1;
    subject: string;
    subjectDigest: string;
    bodyText: string;
    bodyByteLength: number;
    contentType: "text/plain";
    senderEmail: string;
    recipientMailbox: string;
    internetMessageId: string;
    providerMessageId: string;
    providerThreadId: string;
    receivedAtMs: number;
    authenticatedDecryptionConfirmed: true;
    senderAddressMatched: true;
    senderIdentityVerified: false;
    cryptographicAuthenticationVerified: false;
    untrustedContent: true;
    attachmentsProcessed: false;
    htmlProcessed: false;
    persistenceAuthorized: false;
    commitConfirmed: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
  }>;

/**
 * Recover and validate an authenticated content envelope.
 *
 * Authenticated decryption establishes ciphertext
 * integrity, not sender authenticity, current campaign
 * authority, or permission to generate or transmit replies.
 *
 * Callers must independently verify persisted ownership
 * and their authorization to access the correspondence.
 */
export function decryptSkipperCampaignIncomingContent(
  bindingInput: unknown,
  ciphertextInput: unknown,
  expectedSenderEmail: string,
  expectedMailbox: string
): CampaignIncomingRecoveredContent {
  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_INCOMING_CONTENT_RECOVERY_FAILED"
    );
  };

  const binding =
    normalizeSkipperCampaignIncomingBinding(
      bindingInput
    );

  if (
    !binding ||
    !canonicalAddress(expectedSenderEmail) ||
    !canonicalAddress(expectedMailbox) ||
    expectedSenderEmail === expectedMailbox ||
    typeof ciphertextInput !== "string" ||
    ciphertextInput.length > 350000
  ) return reject();

  const mailboxKey = createHash("sha256")
    .update(expectedMailbox, "utf8")
    .digest("hex");

  if (mailboxKey !== binding.mailboxKey) {
    return reject();
  }

  const parts = ciphertextInput.split(".");

  if (
    parts.length !== 4 ||
    parts[0] !== "v1" ||
    parts[1].length !== 16 ||
    parts[2].length !== 22 ||
    !parts[3] ||
    parts[3].length >
      Math.ceil(MAX_ENVELOPE_BYTES * 4 / 3)
  ) return reject();

  for (const part of parts.slice(1)) {
    if (
      !/^[A-Za-z0-9_-]+$/.test(part) ||
      Buffer.from(part, "base64url")
        .toString("base64url") !== part
    ) return reject();
  }

  let plaintext: string;

  try {
    plaintext = decryptSkipperCorrespondence(
      ciphertextInput,
      deriveSkipperCampaignIncomingEncryptionBinding(
        binding
      )
    );
  } catch {
    return reject();
  }

  if (
    typeof plaintext !== "string" ||
    Buffer.byteLength(plaintext, "utf8") >
      MAX_ENVELOPE_BYTES
  ) return reject();

  let parsed: unknown;

  try {
    parsed = JSON.parse(plaintext);
  } catch {
    return reject();
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed)
  ) return reject();

  const flags = {
    format: "skipper-campaign-incoming-content-v1",
    contentVersion: 1,
    contentType: "text/plain",
    senderAddressMatched: true,
    untrustedContent: true,
    attachmentsProcessed: false,
    htmlProcessed: false,
    ...UNVERIFIED,
    ...RESTRICTED,
  };

  const content = snapshot(
    Object.freeze(parsed),
    [
      "subject",
      "subjectDigest",
      "bodyText",
      "bodyByteLength",
      "senderEmail",
      "recipientMailbox",
      "internetMessageId",
      "providerMessageId",
      "providerThreadId",
      "receivedAtMs",
      ...Object.keys(flags),
    ]
  );

  if (
    !content ||
    !matches(content, flags) ||
    !matches(content, {
      senderEmail: expectedSenderEmail,
      recipientMailbox: expectedMailbox,
      providerMessageId: binding.providerMessageId,
      providerThreadId: binding.providerThreadId,
      receivedAtMs: binding.receivedAtMs,
    }) ||
    typeof content.subject !== "string" ||
    typeof content.bodyText !== "string" ||
    typeof content.internetMessageId !== "string" ||
    !/^<[^<>\s\x00-\x1f\x7f]{1,250}>$/.test(
      content.internetMessageId
    )
  ) return reject();

  const subjectDigest =
    deriveSkipperCampaignSubjectDigest(
      content.subject
    );

  if (
    subjectDigest === null ||
    content.subjectDigest !== subjectDigest
  ) return reject();

  const bodyBytes = Buffer.byteLength(
    content.bodyText,
    "utf8"
  );

  if (
    !content.bodyText.trim() ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(
      content.bodyText
    ) ||
    bodyBytes <= 0 ||
    bodyBytes > MAX_BODY_BYTES ||
    content.bodyByteLength !== bodyBytes ||
    Buffer.from(content.bodyText, "utf8")
      .toString("utf8") !== content.bodyText ||
    Buffer.from(content.subject, "utf8")
      .toString("utf8") !== content.subject
  ) return reject();

  // Require the exact canonical envelope emitted by
  // the encryption writer. This rejects duplicate
  // JSON keys and unexpected serialization formats.
  const canonical = JSON.stringify({
    format: "skipper-campaign-incoming-content-v1",
    contentVersion: 1,
    subject: content.subject,
    subjectDigest,
    bodyText: content.bodyText,
    bodyByteLength: bodyBytes,
    contentType: "text/plain",
    senderEmail: expectedSenderEmail,
    recipientMailbox: expectedMailbox,
    internetMessageId: content.internetMessageId,
    providerMessageId: binding.providerMessageId,
    providerThreadId: binding.providerThreadId,
    receivedAtMs: binding.receivedAtMs,
    senderAddressMatched: true,
    senderIdentityVerified: false,
    cryptographicAuthenticationVerified: false,
    untrustedContent: true,
    attachmentsProcessed: false,
    htmlProcessed: false,
    ...RESTRICTED,
  });

  if (canonical !== plaintext) return reject();

  return Object.freeze({
    id: binding.id,
    contentVersion: 1 as const,
    subject: content.subject,
    subjectDigest,
    bodyText: content.bodyText,
    bodyByteLength: bodyBytes,
    contentType: "text/plain" as const,
    senderEmail: expectedSenderEmail,
    recipientMailbox: expectedMailbox,
    internetMessageId: content.internetMessageId,
    providerMessageId: binding.providerMessageId,
    providerThreadId: binding.providerThreadId,
    receivedAtMs: binding.receivedAtMs,
    authenticatedDecryptionConfirmed: true as const,
    senderAddressMatched: true as const,
    ...UNVERIFIED,
    untrustedContent: true as const,
    attachmentsProcessed: false as const,
    htmlProcessed: false as const,
    persistenceAuthorized: false as const,
    commitConfirmed: false as const,
    ...RESTRICTED,
  });
}
