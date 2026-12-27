import "server-only";

import { sql } from "drizzle-orm";

import {
  campaignRegistrationEnabled,
} from "./skipper-campaign-registration-claim";

import {
  deriveSkipperCampaignIncomingId,
} from "./skipper-incoming-message-ownership";

import {
  planSkipperCampaignIncomingScanProgress,
} from "./skipper-campaign-incoming-scan-progress-policy";

import type {
  inspectLockedSkipperCampaignIncomingScope,
  SkipperCampaignIncomingScope,
} from "./skipper-campaign-incoming-scope";

import type {
  CampaignConversationThread,
} from "./skipper-campaign-conversation-threads";

import type {
  CampaignIncomingScanAttemptReceipt,
} from "./skipper-campaign-incoming-scan-checkpoint-store";

import type {
  CampaignIncomingThreadProcessingReceipt,
} from "./skipper-campaign-incoming-thread-processing";

type Transaction = Parameters<
  typeof inspectLockedSkipperCampaignIncomingScope
>[0];

type SelectedScope = Extract<
  SkipperCampaignIncomingScope,
  { status: "selected" }
>;

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/;

const HEX =
  /^[a-f0-9]{64}$/;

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
  "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED",
] as const;

const RESTRICTED = {
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

const CORRESPONDENCE_FIELDS = [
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
  "encryptionBindingVersion",
  "contentVersion",
  "senderAddressMatched",
  "cryptographicAuthenticationVerified",
  "untrustedContent",
  "encryptedContentPresent",
  "createdAtUs",
  "observedAtUs",
] as const;

const OWNERSHIP_FIELDS = [
  "mailboxKey",
  "agentId",
  "providerMessageId",
  "providerThreadId",
  "ownerKind",
  "ownerRecordId",
  "campaignRequestId",
  "ownershipVersion",
  "acquiredAtUs",
  "observedAtUs",
] as const;

export type CampaignIncomingScanPersistenceEvidence =
  Readonly<{
    campaignRunId: string;
    campaignRequestId: string;
    authorityGeneration: string;
    scanId: string;
    checkpointVersion: number;

    reservationId: string;
    providerThreadId: string;

    persistedCount: 0 | 1;

    persistedRecordId: string | null;
    providerMessageId: string | null;
    receivedAtMs: number | null;

    evidenceCheckedInTransaction: true;
    persistedEvidenceVerified: true;
    commitConfirmed: false;
  } & typeof RESTRICTED>;

function enabled(): boolean {
  return (
    campaignRegistrationEnabled() &&
    FLAGS.every(flag =>
      process.env[flag] === "true"
    )
  );
}

function reject(): never {
  throw new Error(
    "CAMPAIGN_INCOMING_SCAN_PERSISTENCE_EVIDENCE_UNCONFIRMED"
  );
}

function immutableRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.isFrozen(value) &&
    (
      Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null
    ) &&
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

function validString(
  value: unknown,
  pattern: RegExp
): value is string {
  return (
    typeof value === "string" &&
    pattern.test(value)
  );
}

function databaseInteger(
  value: unknown,
  minimum = 0
): number | null {
  if (
    typeof value !== "number" &&
    (
      typeof value !== "string" ||
      !/^(0|[1-9][0-9]*)$/.test(value)
    )
  ) return null;

  const normalized = Number(value);

  if (
    !Number.isSafeInteger(normalized) ||
    Object.is(normalized, -0) ||
    normalized < minimum ||
    (
      typeof value === "string" &&
      String(normalized) !== value
    )
  ) return null;

  return normalized;
}

function resultRows(
  result: unknown
): unknown[] {
  const rows = Array.isArray(result)
    ? result[0]
    : null;

  if (!Array.isArray(rows)) return reject();

  return rows;
}

function exactDatabaseRecord(
  input: unknown,
  fields: readonly string[]
): Record<string, unknown> | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return null;

  const keys = Reflect.ownKeys(input);

  if (
    keys.length !== fields.length ||
    keys.some(key =>
      typeof key !== "string" ||
      !fields.includes(key)
    )
  ) return null;

  const row: Record<string, unknown> =
    Object.create(null);

  for (const field of fields) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, field);

    if (
      !descriptor ||
      descriptor.enumerable !== true ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) return null;

    row[field] = descriptor.value;
  }

  return row;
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
 * Independently verify a bounded processor's persistence
 * count inside the caller's existing transaction.
 *
 * The caller must already have locked scheduler ownership,
 * campaign scope, the exact attempt checkpoint and its
 * current conversation association.
 *
 * This verifier checks every persisted correspondence row
 * associated with the incoming run, not just a supplied ID.
 *
 * No provider access, decryption, database mutation,
 * independent transaction, transmission or ownership release.
 */
export async function
inspectLockedSkipperCampaignIncomingScanPersistenceEvidence(
  transaction: Transaction,
  attempt: CampaignIncomingScanAttemptReceipt,
  processing: CampaignIncomingThreadProcessingReceipt,
  scope: SelectedScope,
  thread: CampaignConversationThread,
  signal: AbortSignal
): Promise<CampaignIncomingScanPersistenceEvidence> {
  signal.throwIfAborted();

  try {
    const adminUsername =
      (process.env.ADMIN_USERNAME ?? "").trim();

    if (!enabled() || !adminUsername) {
      return reject();
    }

    const plan =
      planSkipperCampaignIncomingScanProgress(
        attempt,
        processing
      );

    if (
      !plan ||
      plan.progressPlanOnly !== true ||
      plan.persistedEvidenceVerified !== false ||
      plan.commitConfirmed !== false ||
      plan.mailboxReadAuthorized !== false ||
      plan.persistenceAuthorized !== false ||
      plan.automaticRetryAllowed !== false ||
      !denied(plan)
    ) return reject();

    const before = plan.before;

    const runId = plan.campaignRunId;

    if (
      !immutableRecord(scope) ||
      scope.status !== "selected" ||
      scope.stage !== "incoming_sync" ||
      scope.campaignRunId !== runId ||
      scope.campaignRequestId !==
        before.campaignRequestId ||
      scope.authorityGeneration !==
        before.authorityGeneration ||
      scope.authorizedBy !== before.authorizedBy ||
      scope.scopeVerified !== true ||
      scope.schedulerLockedInTransaction !== true ||
      scope.incomingReadAuthorized !== false ||
      scope.commitConfirmed !== false ||
      !denied(scope) ||
      !Number.isSafeInteger(scope.authorizedAfter) ||
      scope.authorizedAfter <= 0 ||
      !Number.isSafeInteger(scope.expiresAt) ||
      scope.expiresAt <= scope.authorizedAfter ||
      !Number.isSafeInteger(scope.authorizedAfter * 1000) ||
      !Number.isSafeInteger(scope.expiresAt * 1000)
    ) return reject();

    if (
      !immutableRecord(thread) ||
      thread.campaignRequestId !==
        before.campaignRequestId ||
      thread.authorityGeneration !==
        before.authorityGeneration ||
      thread.authorizedBy !== before.authorizedBy ||
      thread.reservationId !==
        before.attemptReservationId ||
      thread.providerThreadId !==
        before.attemptThreadId ||
      !validString(
        thread.registrationAttemptId, UUID
      ) ||
      !validString(
        thread.providerMessageId, PROVIDER_ID
      ) ||
      !validString(
        thread.providerThreadId, PROVIDER_ID
      ) ||
      !Number.isSafeInteger(thread.memberId) ||
      thread.memberId <= 0 ||
      !Number.isSafeInteger(
        thread.providerAcceptedAtMs
      ) ||
      thread.providerAcceptedAtMs <
        scope.authorizedAfter * 1000 ||
      thread.providerAcceptedAtMs >=
        scope.expiresAt * 1000 ||
      thread.providerAcceptedAtMs > Date.now()
    ) return reject();

    function assertCurrent(): void {
      signal.throwIfAborted();

      const now = Math.floor(Date.now() / 1000);

      if (
        !enabled() ||
        (process.env.ADMIN_USERNAME ?? "").trim() !==
          adminUsername ||
        scope.authorizedAfter > now ||
        scope.expiresAt <= now
      ) reject();
    }

    function validIncomingTimestamp(
      messageId: string,
      receivedAtMs: number
    ): boolean {
      return (
        messageId !== thread.providerMessageId &&
        Number.isSafeInteger(receivedAtMs) &&
        receivedAtMs > thread.providerAcceptedAtMs &&
        receivedAtMs < scope.expiresAt * 1000 &&
        receivedAtMs <= Date.now()
      );
    }

    if (
      before.afterProviderMessageId !== null &&
      (
        before.afterInternalDateMs === null ||
        !validIncomingTimestamp(
          before.afterProviderMessageId,
          before.afterInternalDateMs
        )
      )
    ) return reject();

    const next = plan.observedNextCursor;

    if (
      next &&
      !validIncomingTimestamp(
        next.afterProviderMessageId,
        next.afterInternalDateMs
      )
    ) return reject();

    assertCurrent();

    // Do not filter by expected campaign, reservation or
    // record ID. Such filtering could hide an unexpected
    // persistence associated with the same incoming run.
    const persistedResult = await transaction.execute(sql`
      SELECT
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
        encryptionBindingVersion,
        contentVersion,
        senderAddressMatched,
        cryptographicAuthenticationVerified,
        untrustedContent,

        CASE
          WHEN contentEncrypted IS NOT NULL
            AND CHAR_LENGTH(contentEncrypted) > 0
          THEN 1
          ELSE 0
        END AS encryptedContentPresent,

        CAST(
          TIMESTAMPDIFF(
            MICROSECOND,
            '1970-01-01 00:00:00',
            createdAt
          ) AS CHAR
        ) AS createdAtUs,

        CAST(
          TIMESTAMPDIFF(
            MICROSECOND,
            '1970-01-01 00:00:00',
            UTC_TIMESTAMP(6)
          ) AS CHAR
        ) AS observedAtUs

      FROM skipper_campaign_incoming_correspondence

      WHERE incomingRunId = ${runId}

      LIMIT 2
      FOR UPDATE
    `);

    assertCurrent();

    const rows = resultRows(persistedResult);

    if (rows.length !== plan.persistedDelta) {
      return reject();
    }

    let verifiedRecordId: string | null = null;
    let verifiedMessageId: string | null = null;
    let verifiedReceivedAtMs: number | null = null;

    if (plan.persistedDelta === 1) {
      const row = exactDatabaseRecord(
        rows[0],
        CORRESPONDENCE_FIELDS
      );

      if (
        !row ||
        !validString(row.id, HEX) ||
        row.id !== plan.persistedRecordId ||
        row.mailboxKey !== before.mailboxKey ||
        row.agentId !== before.agentId ||
        row.campaignRequestId !==
          before.campaignRequestId ||
        row.authorityGeneration !==
          before.authorityGeneration ||
        row.incomingRunId !== runId ||
        row.outboundReservationId !==
          before.attemptReservationId ||
        row.registrationAttemptId !==
          thread.registrationAttemptId ||
        databaseInteger(row.authorizedBy, 1) !==
          before.authorizedBy ||
        databaseInteger(row.memberId, 1) !==
          thread.memberId ||
        row.providerThreadId !==
          before.attemptThreadId ||
        row.originalProviderMessageId !==
          thread.providerMessageId ||
        databaseInteger(row.providerAcceptedAtMs, 1) !==
          thread.providerAcceptedAtMs ||
        !validString(
          row.providerMessageId, PROVIDER_ID
        ) ||
        databaseInteger(row.encryptionBindingVersion) !== 1 ||
        databaseInteger(row.contentVersion) !== 1 ||
        databaseInteger(row.senderAddressMatched) !== 1 ||
        databaseInteger(
          row.cryptographicAuthenticationVerified
        ) !== 0 ||
        databaseInteger(row.untrustedContent) !== 1 ||
        databaseInteger(row.encryptedContentPresent) !== 1
      ) return reject();

      const receivedAtMs =
        databaseInteger(row.receivedAtMs, 1);

      const createdAtUs =
        databaseInteger(row.createdAtUs, 1);

      const observedAtUs =
        databaseInteger(row.observedAtUs, 1);

      if (
        receivedAtMs === null ||
        createdAtUs === null ||
        observedAtUs === null ||
        createdAtUs < before.updatedAtUs ||
        createdAtUs > observedAtUs ||
        Math.floor(createdAtUs / 1000) < receivedAtMs ||
        !validIncomingTimestamp(
          row.providerMessageId,
          receivedAtMs
        )
      ) return reject();

      if (
        row.id !== deriveSkipperCampaignIncomingId(
          before.mailboxKey,
          row.providerMessageId
        )
      ) return reject();

      // The persisted message must follow the previous
      // partial-conversation cursor.
      if (
        before.afterInternalDateMs !== null &&
        before.afterProviderMessageId !== null &&
        (
          row.providerMessageId ===
            before.afterProviderMessageId ||

          receivedAtMs <
            before.afterInternalDateMs ||

          (
            receivedAtMs ===
              before.afterInternalDateMs &&

            before.afterProviderMessageId.localeCompare(
              row.providerMessageId
            ) >= 0
          )
        )
      ) return reject();

      // When bounded persistence stopped the processor,
      // its final cursor must identify that same message.
      if (
        plan.persistedProviderMessageId !== null &&
        (
          row.providerMessageId !==
            plan.persistedProviderMessageId ||

          receivedAtMs !==
            plan.persistedReceivedAtMs
        )
      ) return reject();

      assertCurrent();

      const ownedResult = await transaction.execute(sql`
        SELECT
          mailboxKey,
          agentId,
          providerMessageId,
          providerThreadId,
          ownerKind,
          ownerRecordId,
          campaignRequestId,
          ownershipVersion,

          CAST(
            TIMESTAMPDIFF(
              MICROSECOND,
              '1970-01-01 00:00:00',
              acquiredAt
            ) AS CHAR
          ) AS acquiredAtUs,

          CAST(
            TIMESTAMPDIFF(
              MICROSECOND,
              '1970-01-01 00:00:00',
              UTC_TIMESTAMP(6)
            ) AS CHAR
          ) AS observedAtUs

        FROM skipper_incoming_message_ownership

        WHERE mailboxKey = ${before.mailboxKey}

          AND providerMessageId =
            ${row.providerMessageId}

        LIMIT 2
        FOR UPDATE
      `);

      assertCurrent();

      const owners = resultRows(ownedResult);

      if (owners.length !== 1) {
        return reject();
      }

      const owner = exactDatabaseRecord(
        owners[0],
        OWNERSHIP_FIELDS
      );

      if (
        !owner ||
        owner.mailboxKey !== before.mailboxKey ||
        owner.agentId !== before.agentId ||
        owner.providerMessageId !== row.providerMessageId ||
        owner.providerThreadId !== before.attemptThreadId ||
        owner.ownerKind !== "campaign" ||
        owner.ownerRecordId !== row.id ||
        owner.campaignRequestId !==
          before.campaignRequestId ||
        databaseInteger(owner.ownershipVersion) !== 1
      ) return reject();

      const acquiredAtUs =
        databaseInteger(owner.acquiredAtUs, 1);

      const ownershipObservedAtUs =
        databaseInteger(owner.observedAtUs, 1);

      if (
        acquiredAtUs === null ||
        ownershipObservedAtUs === null ||
        acquiredAtUs < before.updatedAtUs ||
        acquiredAtUs > createdAtUs ||
        acquiredAtUs > ownershipObservedAtUs ||
        ownershipObservedAtUs < observedAtUs
      ) return reject();

      verifiedRecordId = row.id;
      verifiedMessageId = row.providerMessageId;
      verifiedReceivedAtMs = receivedAtMs;
    }

    assertCurrent();

    return Object.freeze({
      campaignRunId: runId,

      campaignRequestId:
        before.campaignRequestId,

      authorityGeneration:
        before.authorityGeneration,

      scanId: before.scanId,

      checkpointVersion:
        before.checkpointVersion,

      reservationId:
        thread.reservationId,

      providerThreadId:
        thread.providerThreadId,

      persistedCount:
        plan.persistedDelta,

      persistedRecordId:
        verifiedRecordId,

      providerMessageId:
        verifiedMessageId,

      receivedAtMs:
        verifiedReceivedAtMs,

      evidenceCheckedInTransaction: true as const,
      persistedEvidenceVerified: true as const,
      commitConfirmed: false as const,

      ...RESTRICTED,
    });

  } catch {
    // Unknown database outcomes produce no successful
    // evidence receipt and never clear the attempt.
    return reject();
  }
}
