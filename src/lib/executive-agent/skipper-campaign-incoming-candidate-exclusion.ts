import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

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
  withSkipperCorrespondenceDb,
} from "./skipper-correspondence-db";

import {
  inspectLockedSkipperCampaignIncomingPersistenceAuthorization,
} from "./skipper-campaign-incoming-persistence-authorization";

import {
  deriveSkipperCampaignIncomingId,
} from "./skipper-incoming-message-ownership";

import type {
  CommittedCampaignConversationSelection,
} from "./skipper-campaign-conversation-selection";

import type {
  CampaignConversationCursor,
} from "./skipper-campaign-conversation-threads";

import type {
  CampaignThreadGatewayReceipt,
} from "./skipper-campaign-thread-gateway";

const DEADLINE_MS = 10000;
const MAX_CANDIDATES = 250;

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
] as const;

const RESTRICTED = {
  providerContentAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

export type CampaignIncomingCandidateEvidence =
  Readonly<{
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    reservationId: string;
    providerMessageId: string;
    disposition:
      | "no_existing_evidence"
      | "excluded_existing_evidence";
    checkedInTransaction: true;
    commitConfirmed: true;
    providerContentAuthorized: false;
    persistenceAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
    automaticRetryAllowed: false;
  }>;

type CandidateInspection =
  Readonly<
    Omit<CampaignIncomingCandidateEvidence, "commitConfirmed"> &
    { commitConfirmed: false }
  >;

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

function readBoolean(
  row: unknown,
  field: string
): boolean | null {
  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) return null;

  const descriptor =
    Object.getOwnPropertyDescriptor(row, field);

  if (
    !descriptor ||
    !Object.prototype.hasOwnProperty.call(
      descriptor, "value"
    )
  ) return null;

  const value = descriptor.value;

  if (value === 0 || value === "0") return false;
  if (value === 1 || value === "1") return true;

  return null;
}

/**
 * Advisory inspection of existing message evidence.
 *
 * Absence of matching evidence is not authorization
 * to retrieve content, persist or transmit.
 *
 * The persistence writer must independently acquire
 * exclusive ownership and revalidate authorization.
 *
 * No message content or ciphertext is selected.
 * No ownership acquisition, transfer or release.
 * No provider calls and no automatic retries.
 */
export async function
inspectSkipperCampaignIncomingCandidate(
  selection: CommittedCampaignConversationSelection,
  reservationId: string,
  candidateMessageId: string,
  discovery: CampaignThreadGatewayReceipt,
  cursor: CampaignConversationCursor | null = null,
  parentSignal?: AbortSignal
): Promise<CampaignIncomingCandidateEvidence | null> {
  parentSignal?.throwIfAborted();

  const reject = (): never => {
    throw new Error(
      "CAMPAIGN_INCOMING_CANDIDATE_EVIDENCE_UNCONFIRMED"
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
    !denied(selection) ||
    !frozenRecord(selection.page) ||
    selection.page.status !== "selected" ||
    !frozenRecord(selection.page.scope)
  ) return null;

  const scope = selection.page.scope;

  if (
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
    cursor !== null &&
    (
      !frozenRecord(cursor) ||
      cursor.campaignRequestId !== scope.campaignRequestId ||
      cursor.authorityGeneration !== scope.authorityGeneration ||
      typeof cursor.afterReservationId !== "string" ||
      !RESERVATION.test(cursor.afterReservationId)
    )
  ) return null;

  if (
    !frozenRecord(discovery) ||
    discovery.campaignRunId !== scope.campaignRunId ||
    discovery.campaignRequestId !== scope.campaignRequestId ||
    discovery.authorityGeneration !== scope.authorityGeneration ||
    discovery.reservationId !== reservationId ||
    discovery.providerMetadataRetrieved !== true ||
    discovery.persistedRevalidationConfirmed !== true ||
    discovery.metadataOnly !== true ||
    discovery.senderIdentityVerified !== false ||
    discovery.contentReadAuthorized !== false ||
    !denied(discovery) ||
    !frozenRecord(discovery.metadata)
  ) return null;

  const metadata = discovery.metadata;

  if (
    metadata.reservationId !== reservationId ||
    typeof metadata.providerThreadId !== "string" ||
    !PROVIDER_ID.test(metadata.providerThreadId) ||
    typeof metadata.originalProviderMessageId !== "string" ||
    !PROVIDER_ID.test(metadata.originalProviderMessageId) ||
    metadata.originalProviderMessageId === candidateMessageId ||
    metadata.originalMessageVerified !== true ||
    metadata.metadataOnly !== true ||
    metadata.senderIdentityVerified !== false ||
    metadata.contentReadAuthorized !== false ||
    !denied(metadata) ||
    !Array.isArray(metadata.incomingCandidates) ||
    !Object.isFrozen(metadata.incomingCandidates) ||
    metadata.incomingCandidates.length > MAX_CANDIDATES
  ) return null;

  const candidates = metadata.incomingCandidates;
  const seen = new Set<string>();

  let candidateTimestamp: number | undefined;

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
    ) return null;

    const candidate =
      descriptor.value as typeof candidates[number];

    if (
      typeof candidate.messageId !== "string" ||
      !PROVIDER_ID.test(candidate.messageId) ||
      seen.has(candidate.messageId) ||
      candidate.messageId === metadata.originalProviderMessageId ||
      candidate.threadId !== metadata.providerThreadId ||
      !Number.isSafeInteger(candidate.internalDateMs) ||
      candidate.internalDateMs <= 0 ||
      candidate.internalDateMs > Date.now() ||
      !Array.isArray(candidate.labels) ||
      !Object.isFrozen(candidate.labels) ||
      candidate.labels.length > 100
    ) return null;

    const labels = new Set<string>();

    for (let n = 0; n < candidate.labels.length; n++) {
      const label = Object.getOwnPropertyDescriptor(
        candidate.labels, String(n)
      );

      if (
        !label ||
        !label.enumerable ||
        !Object.prototype.hasOwnProperty.call(
          label, "value"
        ) ||
        typeof label.value !== "string" ||
        !PROVIDER_ID.test(label.value) ||
        labels.has(label.value) ||
        ["SENT", "DRAFT", "SPAM", "TRASH"].includes(
          label.value
        )
      ) return null;

      labels.add(label.value);
    }

    seen.add(candidate.messageId);

    if (candidate.messageId === candidateMessageId) {
      candidateTimestamp = candidate.internalDateMs;
    }
  }

  if (candidateTimestamp === undefined) return null;

  const receivedAtMs = candidateTimestamp;

  const initialTime = Math.floor(Date.now() / 1000);

  if (
    scope.authorizedAfter > initialTime ||
    scope.expiresAt <= initialTime ||
    receivedAtMs >= scope.expiresAt * 1000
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

    const recordId =
      deriveSkipperCampaignIncomingId(
        mailboxKey, candidateMessageId
      );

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

    const observed: {
      evidence?: CandidateInspection;
    } = {};

    assertCurrent();

    const committed = await withSkipperCorrespondenceDb(
      signal,
      db => db.transaction(async transaction => {
        assertCurrent();

        const authorization =
          await inspectLockedSkipperCampaignIncomingPersistenceAuthorization(
            transaction,
            selection,
            reservationId,
            cursor,
            signal
          );

        assertCurrent();

        if (
          !frozenRecord(authorization) ||
          authorization.persistedAuthorizationConfirmed !== true ||
          authorization.conversationLockedInTransaction !== true ||
          authorization.schedulerLockedInTransaction !== true ||
          authorization.persistenceAuthorized !== false ||
          authorization.commitConfirmed !== false ||
          authorization.mailboxReadAuthorized !== false ||
          !denied(authorization) ||
          !frozenRecord(authorization.scope) ||
          !frozenRecord(authorization.thread)
        ) return reject();

        const lockedScope = authorization.scope;
        const thread = authorization.thread;

        if (
          authorization.campaignRunId !== scope.campaignRunId ||
          lockedScope.stage !== "incoming_sync" ||
          lockedScope.campaignRunId !== scope.campaignRunId ||
          lockedScope.campaignRequestId !== scope.campaignRequestId ||
          lockedScope.authorityGeneration !== scope.authorityGeneration ||
          lockedScope.authorizedBy !== scope.authorizedBy ||
          lockedScope.authorizedAfter !== scope.authorizedAfter ||
          lockedScope.expiresAt !== scope.expiresAt ||
          thread.campaignRequestId !== scope.campaignRequestId ||
          thread.authorityGeneration !== scope.authorityGeneration ||
          thread.authorizedBy !== scope.authorizedBy ||
          thread.reservationId !== reservationId ||
          thread.providerThreadId !== metadata.providerThreadId ||
          thread.providerMessageId !== metadata.originalProviderMessageId ||
          !Number.isSafeInteger(thread.providerAcceptedAtMs) ||
          thread.providerAcceptedAtMs <= 0 ||
          receivedAtMs <= thread.providerAcceptedAtMs
        ) return reject();

        const result = await transaction.execute(sql`
          SELECT
            EXISTS (
              SELECT 1
              FROM skipper_incoming_message_ownership
              WHERE (
                mailboxKey = ${mailboxKey}
                AND providerMessageId = ${candidateMessageId}
              )
              OR (
                agentId = ${config.agentId}
                AND providerMessageId = ${candidateMessageId}
              )
              OR (
                ownerKind = 'campaign'
                AND ownerRecordId = ${recordId}
              )
            ) AS ownershipExists,

            EXISTS (
              SELECT 1
              FROM skipper_campaign_incoming_correspondence
              WHERE id = ${recordId}
              OR (
                mailboxKey = ${mailboxKey}
                AND providerMessageId = ${candidateMessageId}
              )
              OR (
                agentId = ${config.agentId}
                AND providerMessageId = ${candidateMessageId}
              )
            ) AS campaignExists,

            EXISTS (
              SELECT 1
              FROM skipper_incoming_correspondence
              WHERE BINARY gmailMessageId =
                BINARY ${candidateMessageId}
            ) AS historicalLegacyExists
        `);

        assertCurrent();

        const rows = Array.isArray(result)
          ? result[0]
          : null;

        if (
          !Array.isArray(rows) ||
          rows.length !== 1
        ) return reject();

        const ownershipExists =
          readBoolean(rows[0], "ownershipExists");

        const campaignExists =
          readBoolean(rows[0], "campaignExists");

        const historicalLegacyExists =
          readBoolean(rows[0], "historicalLegacyExists");

        if (
          ownershipExists === null ||
          campaignExists === null ||
          historicalLegacyExists === null
        ) return reject();

        const disposition =
          ownershipExists ||
          campaignExists ||
          historicalLegacyExists
            ? "excluded_existing_evidence"
            : "no_existing_evidence";

        const evidence:
          CandidateInspection = Object.freeze({
            campaignRunId: scope.campaignRunId,
            campaignRequestId: scope.campaignRequestId,
            authorityGeneration: scope.authorityGeneration,
            reservationId,
            providerMessageId: candidateMessageId,
            disposition,
            checkedInTransaction: true as const,
            commitConfirmed: false as const,
            ...RESTRICTED,
          });

        assertCurrent();

        observed.evidence = evidence;

        return evidence;
      })
    );

    assertCurrent();

    if (
      !observed.evidence ||
      committed !== observed.evidence
    ) return reject();

    return Object.freeze({
      ...committed,
      commitConfirmed: true as const,
    });

  } catch {
    // Missing, malformed or uncertain database evidence
    // must never be interpreted as an eligible message.
    return reject();
  }
}
