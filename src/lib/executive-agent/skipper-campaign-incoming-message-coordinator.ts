import "server-only";

import { createHash } from "node:crypto";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  getSkipperGoogleConfig,
} from "./skipper-google-config";

import {
  normalizeCorrespondenceAddress,
} from "./skipper-correspondence-identity";

import {
  retrieveSkipperCampaignMessageContent,
} from "./skipper-campaign-message-content-gateway";

import {
  persistSkipperCampaignIncoming,
  type CampaignIncomingPersistenceReceipt,
} from "./skipper-campaign-incoming-persistence";

import {
  deriveSkipperCampaignIncomingId,
} from "./skipper-incoming-message-ownership";

import type {
  CommittedCampaignConversationSelection,
} from "./skipper-campaign-conversation-selection";

import type {
  CampaignConversationCursor,
  CampaignConversationThread,
} from "./skipper-campaign-conversation-threads";

const DEADLINE_MS = 30000;

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
] as const;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const RESERVATION =
  /^skipper-[a-f0-9]{64}$/;

const PROVIDER_ID =
  /^[A-Za-z0-9_-]{1,191}$/;

const RESTRICTED = {
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    FLAGS.every(flag => process.env[flag] === "true")
  );
}

function configuration() {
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

function sameConfiguration(
  a: ReturnType<typeof configuration>,
  b: ReturnType<typeof configuration>
): boolean {
  return (
    a.clientId === b.clientId &&
    a.clientSecret === b.clientSecret &&
    a.agentId === b.agentId &&
    a.mailbox === b.mailbox &&
    a.redirectUri === b.redirectUri &&
    a.scopes === b.scopes
  );
}

function frozenRecord(value: unknown): boolean {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.isFrozen(value) &&
    Reflect.ownKeys(value).every(key => {
      const descriptor =
        Object.getOwnPropertyDescriptor(value, key);

      return (
        typeof key === "string" &&
        !!descriptor &&
        descriptor.enumerable === true &&
        Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        )
      );
    })
  );
}

function denied(value: {
  replyAuthorized: boolean;
  notificationAuthorized: boolean;
  transmissionAuthorized: boolean;
  ownershipReleaseAllowed: boolean;
}): boolean {
  return (
    value.replyAuthorized === false &&
    value.notificationAuthorized === false &&
    value.transmissionAuthorized === false &&
    value.ownershipReleaseAllowed === false
  );
}

/**
 * Coordinate one identified incoming campaign message.
 *
 * The content gateway performs its own fresh provider
 * and persisted authorization checks.
 *
 * The persistence writer independently revalidates
 * authorization and exclusive ownership in its transaction.
 *
 * No caller-supplied content receipt is accepted.
 * No separate header or thread retrieval is performed.
 * No retries, scheduling, replies or notifications.
 *
 * A null result is not proof of provider delivery or
 * permission to transmit another message.
 */
export async function coordinateSkipperCampaignIncomingMessage(
  selection: CommittedCampaignConversationSelection,
  reservationId: string,
  candidateMessageId: string,
  cursor: CampaignConversationCursor | null = null,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingPersistenceReceipt | null> {
  parentSignal?.throwIfAborted();

  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_INCOMING_COORDINATION_UNCONFIRMED"
    );
  };

  if (!enabled()) return null;

  if (
    typeof reservationId !== "string" ||
    !RESERVATION.test(reservationId) ||
    typeof candidateMessageId !== "string" ||
    !PROVIDER_ID.test(candidateMessageId) ||
    !frozenRecord(selection) ||
    selection.commitConfirmed !== true ||
    selection.selectionOnly !== true ||
    selection.mailboxReadAuthorized !== false ||
    !denied(selection)
  ) return null;

  const page = selection.page;

  if (
    !frozenRecord(page) ||
    page.status !== "selected" ||
    page.mailboxReadAuthorized !== false ||
    page.replyAuthorized !== false ||
    page.notificationAuthorized !== false ||
    page.transmissionAuthorized !== false ||
    !frozenRecord(page.scope)
  ) return null;

  const scope = page.scope;

  if (
    scope.status !== "selected" ||
    scope.stage !== "incoming_sync" ||
    scope.campaignRunId !== selection.campaignRunId ||
    typeof scope.campaignRunId !== "string" ||
    !UUID.test(scope.campaignRunId) ||
    typeof scope.campaignRequestId !== "string" ||
    !UUID.test(scope.campaignRequestId) ||
    typeof scope.authorityGeneration !== "string" ||
    !UUID.test(scope.authorityGeneration) ||
    scope.scopeVerified !== true ||
    scope.schedulerLockedInTransaction !== true ||
    scope.incomingReadAuthorized !== false ||
    scope.commitConfirmed !== false ||
    !denied(scope) ||
    !Number.isSafeInteger(scope.authorizedBy) ||
    scope.authorizedBy <= 0 ||
    !Number.isSafeInteger(scope.authorizedAfter) ||
    scope.authorizedAfter <= 0 ||
    !Number.isSafeInteger(scope.expiresAt) ||
    scope.expiresAt <= scope.authorizedAfter
  ) return null;

  if (
    cursor !== null &&
    (
      !frozenRecord(cursor) ||
      cursor.campaignRequestId !== scope.campaignRequestId ||
      cursor.authorityGeneration !== scope.authorityGeneration ||
      typeof cursor.afterReservationId !== "string" ||
      !RESERVATION.test(cursor.afterReservationId)
    )
  ) return null;

  const threads = page.threads;

  if (
    !Array.isArray(threads) ||
    !Object.isFrozen(threads) ||
    threads.length < 1 ||
    threads.length > 1000
  ) return null;

  let selected: CampaignConversationThread | undefined;

  for (let index = 0; index < threads.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(
      threads, String(index)
    );

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      ) ||
      !frozenRecord(descriptor.value)
    ) return null;

    const thread = descriptor.value as CampaignConversationThread;

    if (thread.reservationId === reservationId) {
      if (selected) return null;
      selected = thread;
    }
  }

  if (
    !selected ||
    selected.campaignRequestId !== scope.campaignRequestId ||
    selected.authorityGeneration !== scope.authorityGeneration ||
    selected.authorizedBy !== scope.authorizedBy ||
    !Number.isSafeInteger(selected.memberId) ||
    selected.memberId <= 0 ||
    typeof selected.providerMessageId !== "string" ||
    !PROVIDER_ID.test(selected.providerMessageId) ||
    typeof selected.providerThreadId !== "string" ||
    !PROVIDER_ID.test(selected.providerThreadId) ||
    selected.providerMessageId === candidateMessageId ||
    !Number.isSafeInteger(selected.providerAcceptedAtMs) ||
    selected.providerAcceptedAtMs <= 0
  ) return null;

  const thread = selected;

  const now = Math.floor(Date.now() / 1000);

  if (
    scope.authorizedAfter > now ||
    scope.expiresAt <= now
  ) return null;

  try {
    const adminUsername =
      (process.env.ADMIN_USERNAME ?? "").trim();

    if (!adminUsername) return null;

    const config = configuration();

    if (
      normalizeCorrespondenceAddress(config.mailbox)
        !== config.mailbox ||
      !/^[A-Za-z0-9_.:-]{1,191}$/.test(config.agentId)
    ) return null;

    const mailboxKey = createHash("sha256")
      .update(config.mailbox, "utf8")
      .digest("hex");

    const expectedId =
      deriveSkipperCampaignIncomingId(
        mailboxKey, candidateMessageId
      );

    const deadline = AbortSignal.timeout(DEADLINE_MS);

    const signal = parentSignal
      ? AbortSignal.any([parentSignal, deadline])
      : deadline;

    function assertCurrent(): void {
      signal.throwIfAborted();

      const current = Math.floor(Date.now() / 1000);

      if (
        !enabled() ||
        (process.env.ADMIN_USERNAME ?? "").trim()
          !== adminUsername ||
        !sameConfiguration(configuration(), config) ||
        scope.authorizedAfter > current ||
        scope.expiresAt <= current
      ) reject();
    }

    assertCurrent();

    // Do not independently call the thread or header
    // gateway. Fresh checks are performed by this gateway.
    const content =
      await retrieveSkipperCampaignMessageContent(
        selection,
        reservationId,
        candidateMessageId,
        cursor,
        signal
      );

    assertCurrent();

    if (content === null) return null;

    if (
      !frozenRecord(content) ||
      content.campaignRunId !== scope.campaignRunId ||
      content.campaignRequestId !== scope.campaignRequestId ||
      content.authorityGeneration !== scope.authorityGeneration ||
      content.reservationId !== reservationId ||
      content.providerContentRetrieved !== true ||
      content.persistedRevalidationConfirmed !== true ||
      content.providerHeadersRetrieved !== true ||
      content.untrustedContent !== true ||
      content.metadataOnly !== false ||
      content.senderIdentityVerified !== false ||
      content.cryptographicAuthenticationVerified !== false ||
      content.contentReadAuthorized !== false ||
      !denied(content) ||
      !frozenRecord(content.identity) ||
      !frozenRecord(content.subject) ||
      !frozenRecord(content.body)
    ) return reject();

    const identity = content.identity;

    if (
      identity.campaignRequestId !== scope.campaignRequestId ||
      identity.authorityGeneration !== scope.authorityGeneration ||
      identity.reservationId !== reservationId ||
      identity.memberId !== thread.memberId ||
      identity.providerMessageId !== candidateMessageId ||
      identity.providerThreadId !== thread.providerThreadId ||
      identity.senderEmail !== thread.recipientEmail ||
      identity.recipientMailbox !== config.mailbox ||
      !Number.isSafeInteger(identity.internalDateMs) ||
      identity.internalDateMs <= thread.providerAcceptedAtMs ||
      identity.internalDateMs > Date.now() ||
      identity.internalDateMs >= scope.expiresAt * 1000
    ) return reject();

    assertCurrent();

    // The writer performs its own locked authorization
    // checks, ownership acquisition and exact readback.
    const persisted =
      await persistSkipperCampaignIncoming(
        selection,
        reservationId,
        content,
        cursor,
        signal
      );

    assertCurrent();

    if (
      !frozenRecord(persisted) ||
      persisted.id !== expectedId ||
      persisted.campaignRequestId !== scope.campaignRequestId ||
      persisted.authorityGeneration !== scope.authorityGeneration ||
      persisted.incomingRunId !== scope.campaignRunId ||
      persisted.memberId !== thread.memberId ||
      persisted.providerMessageId !== candidateMessageId ||
      persisted.persistenceConfirmed !== true ||
      persisted.commitConfirmed !== true ||
      persisted.untrustedContent !== true ||
      persisted.automaticRetryAllowed !== false ||
      !denied(persisted)
    ) return reject();

    // Reconstruct the restricted receipt.
    // Do not return plaintext or provider credentials.
    return Object.freeze({
      id: persisted.id,
      campaignRequestId: persisted.campaignRequestId,
      authorityGeneration: persisted.authorityGeneration,
      incomingRunId: persisted.incomingRunId,
      memberId: persisted.memberId,
      providerMessageId: persisted.providerMessageId,
      persistenceConfirmed: true as const,
      commitConfirmed: true as const,
      untrustedContent: true as const,
      ...RESTRICTED,
    });
  } catch {
    // Persistence may already have committed.
    // An unconfirmed result must never trigger a retry.
    return reject();
  }
}
