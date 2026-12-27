import "server-only";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import type {
  CommittedCampaignConversationSelection,
} from "./skipper-campaign-conversation-selection";

import type {
  CampaignConversationCursor,
} from "./skipper-campaign-conversation-threads";

import {
  revalidateSkipperCampaignIncomingConversation,
  type CampaignIncomingRevalidation,
} from "./skipper-campaign-incoming-revalidation";

import {
  retrieveSkipperCampaignThreadMetadata,
} from "./skipper-campaign-thread-gateway";

import {
  validateSkipperCampaignMessageIdentity,
  type CampaignMessageIdentity,
} from "./skipper-campaign-message-identity";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  getValidSkipperGoogleAccessToken,
} from "@/lib/agent-plugins/google-token";

import {
  readSkipperBoundedJson,
} from "./skipper-bounded-json";

import {
  extractSkipperCampaignMessageBody,
  type CampaignMessageBody,
} from "./skipper-campaign-message-body";

import {
  deriveSkipperCampaignSubjectDigest,
  extractSkipperCampaignMessageSubject,
  type CampaignMessageSubject,
} from "./skipper-campaign-message-subject";

import {
  retrieveSkipperCampaignMessageHeaders,
} from "./skipper-campaign-message-header-gateway";

const TOTAL_TIMEOUT_MS = 200000;

const PROVIDER_TIMEOUT_MS = 15000;

const RESPONSE_LIMIT_BYTES = 262144;

const PROVIDER_ID = /^[A-Za-z0-9_-]{1,191}$/;



export type CampaignMessageContentGatewayReceipt =
  Readonly<{
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    reservationId: string;
    identity: CampaignMessageIdentity;
    body: CampaignMessageBody;
    subject: CampaignMessageSubject;
    providerContentRetrieved: true;
    untrustedContent: true;
    persistedRevalidationConfirmed: true;
    providerHeadersRetrieved: true;
    metadataOnly: false;
    senderIdentityVerified: false;
    cryptographicAuthenticationVerified: false;
    contentReadAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
  }>;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    process.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED
      === "true" &&
    process.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED
      === "true" &&
    process.env.SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED
      === "true"
  );
}

function sameRecord(
  left: object,
  right: object
): boolean {
  const keys = Reflect.ownKeys(left);

  if (
    keys.length !== Reflect.ownKeys(right).length
  ) return false;

  return keys.every(key => {
    const a = Object.getOwnPropertyDescriptor(
      left, key
    );

    const b = Object.getOwnPropertyDescriptor(
      right, key
    );

    return (
      !!a &&
      !!b &&
      a.enumerable === true &&
      b.enumerable === true &&
      Object.prototype.hasOwnProperty.call(a, "value") &&
      Object.prototype.hasOwnProperty.call(b, "value") &&
      Object.is(a.value, b.value)
    );
  });
}

function restrictedEvidence(
  evidence: CampaignIncomingRevalidation | null,
  runId: string,
  reservationId: string
): evidence is CampaignIncomingRevalidation {
  if (
    !evidence ||
    !Object.isFrozen(evidence) ||
    !evidence.scope ||
    !evidence.thread ||
    !Object.isFrozen(evidence.scope) ||
    !Object.isFrozen(evidence.thread) ||
    evidence.campaignRunId !== runId ||
    evidence.persistedRevalidationConfirmed !== true ||
    evidence.mailboxReadAuthorized !== false ||
    evidence.replyAuthorized !== false ||
    evidence.notificationAuthorized !== false ||
    evidence.transmissionAuthorized !== false ||
    evidence.ownershipReleaseAllowed !== false
  ) return false;

  const { scope, thread } = evidence;

  const now = Math.floor(Date.now() / 1000);

  return (
    scope.status === "selected" &&
    scope.campaignRunId === runId &&
    scope.stage === "incoming_sync" &&
    scope.scopeVerified === true &&
    scope.schedulerLockedInTransaction === true &&
    scope.incomingReadAuthorized === false &&
    scope.replyAuthorized === false &&
    scope.notificationAuthorized === false &&
    scope.transmissionAuthorized === false &&
    scope.ownershipReleaseAllowed === false &&
    Number.isSafeInteger(scope.authorizedAfter) &&
    Number.isSafeInteger(scope.expiresAt) &&
    now >= scope.authorizedAfter &&
    now < scope.expiresAt &&
    thread.reservationId === reservationId &&
    thread.campaignRequestId === scope.campaignRequestId &&
    thread.authorityGeneration === scope.authorityGeneration &&
    thread.authorizedBy === scope.authorizedBy &&
    typeof thread.providerThreadId === "string" &&
    PROVIDER_ID.test(thread.providerThreadId) &&
    typeof thread.providerMessageId === "string" &&
    PROVIDER_ID.test(thread.providerMessageId) &&
    typeof thread.recipientEmail === "string" &&
    normalizeCorrespondenceAddress(thread.recipientEmail)
      === thread.recipientEmail
  );
}

function sameEvidence(
  previous: CampaignIncomingRevalidation,
  current: CampaignIncomingRevalidation
): boolean {
  return (
    previous.campaignRunId === current.campaignRunId &&
    sameRecord(previous.scope, current.scope) &&
    sameRecord(previous.thread, current.thread)
  );
}

function mailboxConfiguration() {
  const config = getSkipperGoogleConfig();

  return Object.freeze({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    agentId: config.agentId,
    mailbox: config.mailbox.trim().toLowerCase(),
    redirectUri: config.redirectUri,
    scopes: JSON.stringify(config.scopes),
  });
}

/**
 * Retrieve bounded inline plain text for one verified
 * incoming campaign message.
 *
 * Fresh header evidence and persisted authorization
 * are required before requesting message content.
 *
 * Address matching is not cryptographic authentication.
 * Message content remains untrusted correspondence.
 *
 * No attachment endpoint, unrestricted mailbox search,
 * transmission, notification, retry or ownership release.
 *
 * Provider access cannot be made atomic with revocation.
 */
export async function
retrieveSkipperCampaignMessageContent(
  selection: CommittedCampaignConversationSelection,
  reservationId: string,
  candidateMessageId: string,
  cursor: CampaignConversationCursor | null = null,
  parentSignal?: AbortSignal
): Promise<CampaignMessageContentGatewayReceipt | null> {
  parentSignal?.throwIfAborted();

  if (!enabled()) return null;

  if (
    !selection ||
    !Object.isFrozen(selection) ||
    selection.commitConfirmed !== true ||
    selection.selectionOnly !== true ||
    selection.mailboxReadAuthorized !== false ||
    selection.replyAuthorized !== false ||
    selection.notificationAuthorized !== false ||
    selection.transmissionAuthorized !== false ||
    selection.ownershipReleaseAllowed !== false ||
    typeof reservationId !== "string" ||
    !/^skipper-[a-f0-9]{64}$/.test(reservationId) ||
    typeof candidateMessageId !== "string" ||
    !PROVIDER_ID.test(candidateMessageId)
  ) return null;

  const runId = selection.campaignRunId;

  const adminUsername =
    (process.env.ADMIN_USERNAME ?? "").trim();

  if (!adminUsername) return null;

  let reviewedCursor: CampaignConversationCursor | null =
    null;

  if (cursor !== null) {
    if (
      !cursor ||
      typeof cursor !== "object" ||
      Reflect.ownKeys(cursor).length !== 3
    ) return null;

    for (const key of [
      "campaignRequestId",
      "authorityGeneration",
      "afterReservationId",
    ]) {
      const descriptor =
        Object.getOwnPropertyDescriptor(cursor, key);

      if (
        !descriptor ||
        descriptor.enumerable !== true ||
        !Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        ) ||
        typeof descriptor.value !== "string"
      ) return null;
    }

    reviewedCursor = Object.freeze({
      campaignRequestId: cursor.campaignRequestId,
      authorityGeneration: cursor.authorityGeneration,
      afterReservationId: cursor.afterReservationId,
    });
  }

  const deadline = AbortSignal.timeout(TOTAL_TIMEOUT_MS);

  const signal = parentSignal
    ? AbortSignal.any([parentSignal, deadline])
    : deadline;

  function assertCurrent(): void {
    signal.throwIfAborted();

    if (
      !enabled() ||
      (process.env.ADMIN_USERNAME ?? "").trim()
        !== adminUsername
    ) {
      throw new Error(
        "CAMPAIGN_MESSAGE_CONTENT_AUTHORIZATION_CHANGED"
      );
    }
  }

  assertCurrent();

  const initial =
    await revalidateSkipperCampaignIncomingConversation(
      selection,
      reservationId,
      reviewedCursor,
      signal
    );

  assertCurrent();

  if (
    !restrictedEvidence(
      initial, runId, reservationId
    ) ||
    candidateMessageId ===
      initial.thread.providerMessageId
  ) return null;

  const config = mailboxConfiguration();

  if (
    normalizeCorrespondenceAddress(config.mailbox)
      !== config.mailbox ||
    config.mailbox === initial.thread.recipientEmail
  ) return null;

  function assertMailboxConfiguration(): void {
    if (!sameRecord(config, mailboxConfiguration())) {
      throw new Error(
        "CAMPAIGN_MESSAGE_CONTENT_MAILBOX_CHANGED"
      );
    }
  }

  assertCurrent();
  assertMailboxConfiguration();

  // Obtain fresh restricted thread evidence internally.
  // The existing thread gateway performs its own
  // persisted authority and dedicated OAuth checks.

  const threadReceipt =
    await retrieveSkipperCampaignThreadMetadata(
      selection,
      reservationId,
      reviewedCursor,
      signal
    );

  assertCurrent();
  assertMailboxConfiguration();

  if (
    !threadReceipt ||
    !Object.isFrozen(threadReceipt) ||
    threadReceipt.campaignRunId !== runId ||
    threadReceipt.reservationId !== reservationId ||
    threadReceipt.campaignRequestId !==
      initial.scope.campaignRequestId ||
    threadReceipt.authorityGeneration !==
      initial.scope.authorityGeneration ||
    threadReceipt.persistedRevalidationConfirmed !== true ||
    threadReceipt.providerMetadataRetrieved !== true ||
    threadReceipt.metadataOnly !== true ||
    threadReceipt.senderIdentityVerified !== false ||
    threadReceipt.contentReadAuthorized !== false ||
    threadReceipt.replyAuthorized !== false ||
    threadReceipt.notificationAuthorized !== false ||
    threadReceipt.transmissionAuthorized !== false ||
    threadReceipt.ownershipReleaseAllowed !== false
  ) return null;

  const metadata = threadReceipt.metadata;

  if (
    !metadata ||
    !Object.isFrozen(metadata) ||
    metadata.reservationId !== reservationId ||
    metadata.providerThreadId !==
      initial.thread.providerThreadId ||
    metadata.originalProviderMessageId !==
      initial.thread.providerMessageId ||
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

  const candidates = metadata.incomingCandidates.filter(
    candidate => candidate?.messageId === candidateMessageId
  );

  if (
    candidates.length !== 1 ||
    !Object.isFrozen(candidates[0])
  ) return null;

  const candidate = candidates[0];

  if (
    candidate.threadId !==
      initial.thread.providerThreadId ||
    !Number.isSafeInteger(candidate.internalDateMs) ||
    candidate.internalDateMs <=
      initial.thread.providerAcceptedAtMs ||
    candidate.internalDateMs > Date.now() ||
    !Array.isArray(candidate.labels) ||
    !Object.isFrozen(candidate.labels) ||
    candidate.labels.length > 100 ||
    candidate.labels.some((label: unknown) =>
      typeof label !== "string" ||
      !PROVIDER_ID.test(label) ||
      ["SENT", "DRAFT", "SPAM", "TRASH"].includes(label)
    ) ||
    new Set(candidate.labels).size !==
      candidate.labels.length
  ) return null;

  // Obtain fresh header evidence internally.
  // Caller-supplied receipts cannot authorize content access.

  const headerReceipt =
    await retrieveSkipperCampaignMessageHeaders(
      selection,
      reservationId,
      candidateMessageId,
      reviewedCursor,
      signal
    );

  assertCurrent();
  assertMailboxConfiguration();

  if (
    !headerReceipt ||
    !Object.isFrozen(headerReceipt) ||
    headerReceipt.campaignRunId !== runId ||
    headerReceipt.campaignRequestId !==
      initial.scope.campaignRequestId ||
    headerReceipt.authorityGeneration !==
      initial.scope.authorityGeneration ||
    headerReceipt.reservationId !== reservationId ||
    headerReceipt.persistedRevalidationConfirmed !== true ||
    headerReceipt.providerHeadersRetrieved !== true ||
    headerReceipt.metadataOnly !== true ||
    headerReceipt.senderIdentityVerified !== false ||
    headerReceipt.cryptographicAuthenticationVerified !== false ||
    headerReceipt.contentReadAuthorized !== false ||
    headerReceipt.replyAuthorized !== false ||
    headerReceipt.notificationAuthorized !== false ||
    headerReceipt.transmissionAuthorized !== false ||
    headerReceipt.ownershipReleaseAllowed !== false ||
    !headerReceipt.identity ||
    !Object.isFrozen(headerReceipt.identity) ||
    headerReceipt.identity.providerMessageId !==
      candidateMessageId ||
    headerReceipt.identity.providerThreadId !==
      initial.thread.providerThreadId ||
    headerReceipt.identity.reservationId !== reservationId ||
    headerReceipt.identity.campaignRequestId !==
      initial.scope.campaignRequestId ||
    headerReceipt.identity.authorityGeneration !==
      initial.scope.authorityGeneration ||
    headerReceipt.identity.memberId !==
      initial.thread.memberId ||
    headerReceipt.identity.senderEmail !==
      initial.thread.recipientEmail ||
    headerReceipt.identity.recipientMailbox !==
      config.mailbox ||
    headerReceipt.identity.internalDateMs !==
      candidate.internalDateMs ||
    typeof headerReceipt.identity.subjectDigest !== "string" ||
    headerReceipt.identity.subjectDigest.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(
      headerReceipt.identity.subjectDigest
    ) ||
    headerReceipt.identity.metadataOnly !== true ||
    headerReceipt.identity.senderAddressMatched !== true ||
    headerReceipt.identity.recipientMailboxMatched !== true ||
    headerReceipt.identity.conversationMatched !== true ||
    headerReceipt.identity.automatedResponseExcluded !== true ||
    headerReceipt.identity.senderIdentityVerified !== false ||
    headerReceipt.identity.cryptographicAuthenticationVerified !== false ||
    headerReceipt.identity.contentReadAuthorized !== false ||
    headerReceipt.identity.replyAuthorized !== false ||
    headerReceipt.identity.notificationAuthorized !== false ||
    headerReceipt.identity.transmissionAuthorized !== false ||
    headerReceipt.identity.ownershipReleaseAllowed !== false
  ) return null;

  // Revalidate before acquiring credentials for the
  // separate message content request.

  const beforeOAuth =
    await revalidateSkipperCampaignIncomingConversation(
      selection,
      reservationId,
      reviewedCursor,
      signal
    );

  assertCurrent();
  assertMailboxConfiguration();

  if (
    !restrictedEvidence(
      beforeOAuth, runId, reservationId
    ) ||
    !sameEvidence(initial, beforeOAuth)
  ) return null;

  const token =
    await getValidSkipperGoogleAccessToken(signal);

  assertCurrent();
  assertMailboxConfiguration();

  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > 16384 ||
    /[\s\x00-\x1f\x7f]/.test(token)
  ) return null;

  // Revalidate immediately before external message access.

  const beforeRequest =
    await revalidateSkipperCampaignIncomingConversation(
      selection,
      reservationId,
      reviewedCursor,
      signal
    );

  assertCurrent();
  assertMailboxConfiguration();

  if (
    !restrictedEvidence(
      beforeRequest, runId, reservationId
    ) ||
    !sameEvidence(initial, beforeRequest) ||
    !sameEvidence(beforeOAuth, beforeRequest)
  ) return null;

  const url = new URL(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/" +
    encodeURIComponent(candidate.messageId)
  );

  url.searchParams.set("format", "full");

  // Restrict retrieval to this message and its MIME payload.
  // External attachment bodies are never requested.
  url.searchParams.set(
    "fields",
    "id,threadId,internalDate,labelIds,payload"
  );

  const providerSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  ]);

  providerSignal.throwIfAborted();

  let payload: unknown;

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal: providerSignal,
    });

    try {
      assertCurrent();
      assertMailboxConfiguration();

      providerSignal.throwIfAborted();

      payload = await readSkipperBoundedJson(
        response,
        RESPONSE_LIMIT_BYTES,
        providerSignal
      );
    } catch {
      if (response.body && !response.body.locked) {
        void response.body.cancel().catch(() => {});
      }

      throw new Error(
        "CAMPAIGN_MESSAGE_CONTENT_RESPONSE_REJECTED"
      );
    }

    providerSignal.throwIfAborted();
  } catch {
    // Do not propagate raw provider response content,
    // request details or credential-bearing errors.
    signal.throwIfAborted();

    throw new Error(
      "CAMPAIGN_MESSAGE_CONTENT_PROVIDER_FAILED"
    );
  }

  assertCurrent();
  assertMailboxConfiguration();

  const identity =
    validateSkipperCampaignMessageIdentity(
      payload,
      beforeRequest.thread,
      metadata,
      candidateMessageId,
      config.mailbox
    );

  if (
    !identity ||
    !Object.isFrozen(identity) ||
    !sameRecord(headerReceipt.identity, identity)
  ) return null;

  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) return null;

  const message =
    payload as Record<string, unknown>;

  const subject =
    extractSkipperCampaignMessageSubject(
      message.payload,
      headerReceipt.identity.subjectDigest
    );

  if (
    !subject ||
    !Object.isFrozen(subject) ||
    subject.subjectDigestVersion !== 1 ||
    subject.subjectBindingConfirmed !== true ||
    subject.subjectDigest !== identity.subjectDigest ||
    deriveSkipperCampaignSubjectDigest(subject.subject)
      !== identity.subjectDigest ||
    subject.untrustedContent !== true ||
    subject.senderIdentityVerified !== false ||
    subject.cryptographicAuthenticationVerified !== false ||
    subject.replyAuthorized !== false ||
    subject.notificationAuthorized !== false ||
    subject.transmissionAuthorized !== false ||
    subject.ownershipReleaseAllowed !== false
  ) return null;

  const body =
    extractSkipperCampaignMessageBody(message.payload);

  if (
    !body ||
    !Object.isFrozen(body) ||
    body.untrustedContent !== true ||
    body.contentType !== "text/plain" ||
    body.attachmentsProcessed !== false ||
    body.htmlProcessed !== false ||
    body.replyAuthorized !== false ||
    body.notificationAuthorized !== false ||
    body.transmissionAuthorized !== false
  ) return null;

  // Discard all identity evidence if persisted authority
  // changed during provider retrieval or validation.

  const afterRequest =
    await revalidateSkipperCampaignIncomingConversation(
      selection,
      reservationId,
      reviewedCursor,
      signal
    );

  assertCurrent();
  assertMailboxConfiguration();

  if (
    !restrictedEvidence(
      afterRequest, runId, reservationId
    ) ||
    !sameEvidence(initial, afterRequest) ||
    !sameEvidence(beforeRequest, afterRequest)
  ) return null;

  return Object.freeze({
    campaignRunId: runId,
    campaignRequestId:
      afterRequest.scope.campaignRequestId,
    authorityGeneration:
      afterRequest.scope.authorityGeneration,
    reservationId,
    identity,
    body,
    subject,
    providerContentRetrieved: true as const,
    untrustedContent: true as const,
    persistedRevalidationConfirmed: true as const,
    providerHeadersRetrieved: true as const,
    metadataOnly: false as const,
    senderIdentityVerified: false as const,
    cryptographicAuthenticationVerified: false as const,
    contentReadAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
  });
}
