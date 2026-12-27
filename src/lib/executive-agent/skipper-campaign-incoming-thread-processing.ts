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
  retrieveSkipperCampaignThreadMetadata,
} from "./skipper-campaign-thread-gateway";

import {
  inspectSkipperCampaignIncomingCandidate,
} from "./skipper-campaign-incoming-candidate-exclusion";

import {
  coordinateSkipperCampaignIncomingMessage,
} from "./skipper-campaign-incoming-message-coordinator";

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

const MAX_THREAD_MESSAGES = 250;
const MAX_EXAMINED_PER_INVOCATION = 5;
const DEADLINE_MS = 180000;

const RESERVATION =
  /^skipper-[a-f0-9]{64}$/;

const PROVIDER_ID =
  /^[A-Za-z0-9_-]{1,191}$/;

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_DISCOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_THREAD_PROCESSING_ENABLED",
] as const;

const RESTRICTED = {
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

export type CampaignIncomingThreadCursor =
  Readonly<{
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    reservationId: string;
    providerThreadId: string;
    afterProviderMessageId: string;
    afterInternalDateMs: number;
  }>;

export type CampaignIncomingThreadProcessingReceipt =
  Readonly<{
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    reservationId: string;
    status: "complete" | "bounded";
    discovered: number;
    examined: number;
    excluded: number;
    contentNotConfirmed: number;
    persisted: 0 | 1;
    remaining: number;
    persistedRecordId: string | null;
    nextCursor: CampaignIncomingThreadCursor | null;
    discoveryConfirmed: true;
    persistenceCommitConfirmed: boolean;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
    automaticRetryAllowed: false;
  }>;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    FLAGS.every(flag =>
      process.env[flag] === "true"
    )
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

/**
 * Process a bounded portion of one authorized thread.
 *
 * Discovery does not authorize content access.
 * Candidate exclusion is advisory only.
 * The coordinator and persistence writer independently
 * revalidate their own authorization boundaries.
 *
 * At most one confirmed persistence per invocation.
 * No automatic retries or scheduler ownership release.
 *
 * A continuation cursor identifies progress within
 * the same campaign run, not execution authority.
 */
export async function processSkipperCampaignIncomingThread(
  selection: CommittedCampaignConversationSelection,
  reservationId: string,
  conversationCursor: CampaignConversationCursor | null = null,
  candidateCursor: CampaignIncomingThreadCursor | null = null,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingThreadProcessingReceipt | null> {
  parentSignal?.throwIfAborted();

  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_INCOMING_THREAD_PROCESSING_UNCONFIRMED"
    );
  };

  if (!enabled()) return null;

  if (
    typeof reservationId !== "string" ||
    !RESERVATION.test(reservationId) ||
    !frozenRecord(selection) ||
    selection.commitConfirmed !== true ||
    selection.selectionOnly !== true ||
    selection.mailboxReadAuthorized !== false ||
    !denied(selection) ||
    !frozenRecord(selection.page) ||
    selection.page.status !== "selected" ||
    !frozenRecord(selection.page.scope)
  ) return null;

  const page = selection.page;
  const scope = page.scope;

  if (
    page.mailboxReadAuthorized !== false ||
    page.replyAuthorized !== false ||
    page.notificationAuthorized !== false ||
    page.transmissionAuthorized !== false ||
    scope.status !== "selected" ||
    scope.stage !== "incoming_sync" ||
    scope.campaignRunId !== selection.campaignRunId ||
    scope.scopeVerified !== true ||
    scope.schedulerLockedInTransaction !== true ||
    scope.incomingReadAuthorized !== false ||
    scope.commitConfirmed !== false ||
    !denied(scope) ||
    !Number.isSafeInteger(scope.authorizedAfter) ||
    scope.authorizedAfter <= 0 ||
    !Number.isSafeInteger(scope.expiresAt) ||
    scope.expiresAt <= scope.authorizedAfter
  ) return null;

  if (
    conversationCursor !== null &&
    (
      !frozenRecord(conversationCursor) ||
      conversationCursor.campaignRequestId !== scope.campaignRequestId ||
      conversationCursor.authorityGeneration !== scope.authorityGeneration ||
      typeof conversationCursor.afterReservationId !== "string" ||
      !RESERVATION.test(conversationCursor.afterReservationId)
    )
  ) return null;

  if (
    !Array.isArray(page.threads) ||
    !Object.isFrozen(page.threads) ||
    page.threads.length < 1 ||
    page.threads.length > 1000
  ) return null;

  let selected: CampaignConversationThread | undefined;

  for (let index = 0; index < page.threads.length; index++) {
    const descriptor =
      Object.getOwnPropertyDescriptor(
        page.threads, String(index)
      );

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      ) ||
      !frozenRecord(descriptor.value)
    ) return null;

    const thread =
      descriptor.value as CampaignConversationThread;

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
    typeof selected.providerThreadId !== "string" ||
    !PROVIDER_ID.test(selected.providerThreadId) ||
    typeof selected.providerMessageId !== "string" ||
    !PROVIDER_ID.test(selected.providerMessageId) ||
    !Number.isSafeInteger(selected.providerAcceptedAtMs) ||
    selected.providerAcceptedAtMs <= 0
  ) return null;

  const thread = selected;

  if (
    candidateCursor !== null &&
    (
      !frozenRecord(candidateCursor) ||
      candidateCursor.campaignRunId !== scope.campaignRunId ||
      candidateCursor.campaignRequestId !== scope.campaignRequestId ||
      candidateCursor.authorityGeneration !== scope.authorityGeneration ||
      candidateCursor.reservationId !== reservationId ||
      candidateCursor.providerThreadId !== thread.providerThreadId ||
      typeof candidateCursor.afterProviderMessageId !== "string" ||
      !PROVIDER_ID.test(candidateCursor.afterProviderMessageId) ||
      !Number.isSafeInteger(candidateCursor.afterInternalDateMs) ||
      candidateCursor.afterInternalDateMs <= thread.providerAcceptedAtMs
    )
  ) return null;

  const initialTime = Math.floor(Date.now() / 1000);

  if (
    scope.authorizedAfter > initialTime ||
    scope.expiresAt <= initialTime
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

    const deadline = AbortSignal.timeout(DEADLINE_MS);

    const signal = parentSignal
      ? AbortSignal.any([parentSignal, deadline])
      : deadline;

    function assertCurrent(): void {
      signal.throwIfAborted();

      const now = Math.floor(Date.now() / 1000);

      if (
        !enabled() ||
        (process.env.ADMIN_USERNAME ?? "").trim()
          !== adminUsername ||
        !sameConfiguration(configuration(), config) ||
        scope.authorizedAfter > now ||
        scope.expiresAt <= now
      ) reject();
    }

    assertCurrent();

    const discovery =
      await retrieveSkipperCampaignThreadMetadata(
        selection,
        reservationId,
        conversationCursor,
        signal
      );

    assertCurrent();

    if (discovery === null) return null;

    if (
      !frozenRecord(discovery) ||
      discovery.campaignRunId !== scope.campaignRunId ||
      discovery.campaignRequestId !== scope.campaignRequestId ||
      discovery.authorityGeneration !== scope.authorityGeneration ||
      discovery.reservationId !== reservationId ||
      discovery.persistedRevalidationConfirmed !== true ||
      discovery.providerMetadataRetrieved !== true ||
      discovery.metadataOnly !== true ||
      discovery.senderIdentityVerified !== false ||
      discovery.contentReadAuthorized !== false ||
      !denied(discovery) ||
      !frozenRecord(discovery.metadata)
    ) return reject();

    const metadata = discovery.metadata;

    if (
      metadata.reservationId !== reservationId ||
      metadata.providerThreadId !== thread.providerThreadId ||
      metadata.originalProviderMessageId !== thread.providerMessageId ||
      metadata.originalMessageVerified !== true ||
      metadata.metadataOnly !== true ||
      metadata.senderIdentityVerified !== false ||
      metadata.contentReadAuthorized !== false ||
      !denied(metadata) ||
      !Array.isArray(metadata.incomingCandidates) ||
      !Object.isFrozen(metadata.incomingCandidates) ||
      metadata.incomingCandidates.length > MAX_THREAD_MESSAGES
    ) return reject();

    const candidates = metadata.incomingCandidates;
    const seen = new Set<string>();

    let previous:
      typeof candidates[number] | undefined;

    let cursorIndex = -1;

    for (let index = 0; index < candidates.length; index++) {
      const descriptor =
        Object.getOwnPropertyDescriptor(
          candidates, String(index)
        );

      if (
        !descriptor ||
        !descriptor.enumerable ||
        !Object.prototype.hasOwnProperty.call(
          descriptor, "value"
        ) ||
        !frozenRecord(descriptor.value)
      ) return reject();

      const candidate =
        descriptor.value as typeof candidates[number];

      if (
        typeof candidate.messageId !== "string" ||
        !PROVIDER_ID.test(candidate.messageId) ||
        seen.has(candidate.messageId) ||
        candidate.messageId === thread.providerMessageId ||
        candidate.threadId !== thread.providerThreadId ||
        !Number.isSafeInteger(candidate.internalDateMs) ||
        candidate.internalDateMs <= thread.providerAcceptedAtMs ||
        candidate.internalDateMs > Date.now() ||
        candidate.internalDateMs >= scope.expiresAt * 1000 ||
        !Array.isArray(candidate.labels) ||
        !Object.isFrozen(candidate.labels) ||
        candidate.labels.length > 100
      ) return reject();

      if (
        previous &&
        (
          previous.internalDateMs > candidate.internalDateMs ||
          (
            previous.internalDateMs === candidate.internalDateMs &&
            previous.messageId.localeCompare(
              candidate.messageId
            ) >= 0
          )
        )
      ) return reject();

      if (
        candidateCursor &&
        candidate.messageId ===
          candidateCursor.afterProviderMessageId
      ) {
        if (
          candidate.internalDateMs !==
            candidateCursor.afterInternalDateMs
        ) return reject();

        cursorIndex = index;
      }

      seen.add(candidate.messageId);
      previous = candidate;
    }

    if (candidateCursor && cursorIndex < 0) return reject();

    let index = cursorIndex + 1;

    let examined = 0;
    let excluded = 0;
    let contentNotConfirmed = 0;
    let persisted: 0 | 1 = 0;

    let persistedRecordId: string | null = null;

    let last:
      typeof candidates[number] | undefined;

    while (
      index < candidates.length &&
      examined < MAX_EXAMINED_PER_INVOCATION &&
      persisted === 0
    ) {
      assertCurrent();

      const candidate = candidates[index];

      const evidence =
        await inspectSkipperCampaignIncomingCandidate(
          selection,
          reservationId,
          candidate.messageId,
          discovery,
          conversationCursor,
          signal
        );

      assertCurrent();

      if (
        !evidence ||
        !frozenRecord(evidence) ||
        evidence.campaignRunId !== scope.campaignRunId ||
        evidence.campaignRequestId !== scope.campaignRequestId ||
        evidence.authorityGeneration !== scope.authorityGeneration ||
        evidence.reservationId !== reservationId ||
        evidence.providerMessageId !== candidate.messageId ||
        evidence.checkedInTransaction !== true ||
        evidence.commitConfirmed !== true ||
        evidence.providerContentAuthorized !== false ||
        evidence.persistenceAuthorized !== false ||
        evidence.automaticRetryAllowed !== false ||
        !denied(evidence)
      ) return reject();

      if (
        evidence.disposition === "excluded_existing_evidence"
      ) {
        excluded++;

      } else if (
        evidence.disposition === "no_existing_evidence"
      ) {
        assertCurrent();

        const result =
          await coordinateSkipperCampaignIncomingMessage(
            selection,
            reservationId,
            candidate.messageId,
            conversationCursor,
            signal
          );

        assertCurrent();

        if (result === null) {
          // No persistence was confirmed for this candidate.
          // Advance this scan only; do not mark it delivered.
          contentNotConfirmed++;

        } else {
          const expectedId =
            deriveSkipperCampaignIncomingId(
              mailboxKey, candidate.messageId
            );

          if (
            !frozenRecord(result) ||
            result.id !== expectedId ||
            result.campaignRequestId !== scope.campaignRequestId ||
            result.authorityGeneration !== scope.authorityGeneration ||
            result.incomingRunId !== scope.campaignRunId ||
            result.memberId !== thread.memberId ||
            result.providerMessageId !== candidate.messageId ||
            result.persistenceConfirmed !== true ||
            result.commitConfirmed !== true ||
            result.untrustedContent !== true ||
            result.automaticRetryAllowed !== false ||
            !denied(result)
          ) return reject();

          persisted = 1;
          persistedRecordId = result.id;
        }

      } else {
        return reject();
      }

      examined++;
      index++;
      last = candidate;
    }

    assertCurrent();

    const remaining = candidates.length - index;

    let nextCursor: CampaignIncomingThreadCursor | null =
      null;

    if (remaining > 0) {
      if (!last) return reject();

      nextCursor = Object.freeze({
        campaignRunId: scope.campaignRunId,
        campaignRequestId: scope.campaignRequestId,
        authorityGeneration: scope.authorityGeneration,
        reservationId,
        providerThreadId: thread.providerThreadId,
        afterProviderMessageId: last.messageId,
        afterInternalDateMs: last.internalDateMs,
      });
    }

    if (
      examined !== excluded + contentNotConfirmed + persisted
    ) return reject();

    return Object.freeze({
      campaignRunId: scope.campaignRunId,
      campaignRequestId: scope.campaignRequestId,
      authorityGeneration: scope.authorityGeneration,
      reservationId,
      status: remaining === 0
        ? "complete" as const
        : "bounded" as const,
      discovered: candidates.length,
      examined,
      excluded,
      contentNotConfirmed,
      persisted,
      remaining,
      persistedRecordId,
      nextCursor,
      discoveryConfirmed: true as const,
      persistenceCommitConfirmed: persisted === 1,
      ...RESTRICTED,
    });

  } catch {
    // A message may already have been persisted.
    // Never restart this invocation automatically.
    return reject();
  }
}
