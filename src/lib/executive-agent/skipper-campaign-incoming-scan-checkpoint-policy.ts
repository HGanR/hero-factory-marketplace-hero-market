import "server-only";

import type {
  CampaignConversationCursor,
} from "./skipper-campaign-conversation-threads";

import type {
  CampaignIncomingThreadCursor,
} from "./skipper-campaign-incoming-thread-processing";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const HEX =
  /^[a-f0-9]{64}$/;

const AGENT =
  /^[A-Za-z0-9_.:-]{1,191}$/;

const PROVIDER_ID =
  /^[A-Za-z0-9_-]{1,191}$/;

const RESERVATION =
  /^skipper-[a-f0-9]{64}$/;

const OUTCOME =
  /^[A-Z_]{1,80}$/;

const MAX_COUNTER = 4294967295;
const MAX_ADMIN = 2147483647;

const FIELDS = [
  "campaignRequestId",
  "authorityGeneration",
  "scanId",
  "mailboxKey",
  "agentId",
  "authorizedBy",
  "scanState",
  "checkpointVersion",
  "lastRunId",
  "activeRunId",
  "conversationAfterReservationId",
  "continuationReservationId",
  "continuationThreadId",
  "afterProviderMessageId",
  "afterInternalDateMs",
  "attemptReservationId",
  "attemptThreadId",
  "completedThreadCount",
  "examinedCount",
  "excludedCount",
  "contentNotConfirmedCount",
  "persistedCount",
  "outcomeCode",
  "scanStartedAtUs",
  "scanCompletedAtUs",
  "updatedAtUs",
] as const;

export type CampaignIncomingScanState =
  | "running"
  | "ready"
  | "complete"
  | "review";

export type CampaignIncomingScanCheckpoint =
  Readonly<{
    campaignRequestId: string;
    authorityGeneration: string;
    scanId: string;
    mailboxKey: string;
    agentId: string;
    authorizedBy: number;
    scanState: CampaignIncomingScanState;
    checkpointVersion: number;
    lastRunId: string;
    activeRunId: string | null;
    conversationAfterReservationId: string | null;
    continuationReservationId: string | null;
    continuationThreadId: string | null;
    afterProviderMessageId: string | null;
    afterInternalDateMs: number | null;
    attemptReservationId: string | null;
    attemptThreadId: string | null;
    completedThreadCount: number;
    examinedCount: number;
    excludedCount: number;
    contentNotConfirmedCount: number;
    persistedCount: number;
    outcomeCode: string | null;
    scanStartedAtUs: number;
    scanCompletedAtUs: number | null;
    updatedAtUs: number;
  }>;

export type CampaignIncomingScanContinuation =
  Readonly<{
    scanId: string;
    checkpointVersion: number;
    campaignRunId: string;
    conversationCursor: CampaignConversationCursor | null;
    candidateCursor: CampaignIncomingThreadCursor | null;
    continuationOnly: true;
    commitConfirmed: false;
    mailboxReadAuthorized: false;
    persistenceAuthorized: false;
    replyAuthorized: false;
    notificationAuthorized: false;
    transmissionAuthorized: false;
    ownershipReleaseAllowed: false;
    automaticRetryAllowed: false;
  }>;

function validString(
  value: unknown,
  pattern: RegExp
): value is string {
  return (
    typeof value === "string" &&
    pattern.test(value)
  );
}

function nullableString(
  value: unknown,
  pattern: RegExp
): value is string | null {
  return value === null || validString(value, pattern);
}

function integer(
  value: unknown,
  minimum: number,
  maximum: number = Number.MAX_SAFE_INTEGER
): number | null {
  if (
    typeof value !== "number" &&
    (
      typeof value !== "string" ||
      !/^(0|[1-9][0-9]*)$/.test(value)
    )
  ) return null;

  const result = Number(value);

  if (
    !Number.isSafeInteger(result) ||
    Object.is(result, -0) ||
    result < minimum ||
    result > maximum ||
    (
      typeof value === "string" &&
      String(result) !== value
    )
  ) return null;

  return result;
}

/**
 * Pure validation of one persisted scan checkpoint.
 *
 * SQL readers must explicitly project timestamp columns
 * as canonical integer microseconds:
 *
 *   scanStartedAtUs
 *   scanCompletedAtUs
 *   updatedAtUs
 *
 * No database reads, ownership inference, mutation,
 * provider access or authority grant.
 */
export function normalizeSkipperCampaignIncomingScanCheckpoint(
  input: unknown
): CampaignIncomingScanCheckpoint | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) return null;

  const keys = Reflect.ownKeys(input);

  if (
    keys.length !== FIELDS.length ||
    keys.some(key =>
      !FIELDS.includes(key as typeof FIELDS[number])
    )
  ) return null;

  const values: Record<string, unknown> =
    Object.create(null);

  for (const key of FIELDS) {
    const descriptor =
      Object.getOwnPropertyDescriptor(input, key);

    if (
      !descriptor ||
      !descriptor.enumerable ||
      !Object.prototype.hasOwnProperty.call(
        descriptor, "value"
      )
    ) return null;

    values[key] = descriptor.value;
  }

  const {
    campaignRequestId,
    authorityGeneration,
    scanId,
    mailboxKey,
    agentId,
    scanState,
    lastRunId,
    activeRunId,
    conversationAfterReservationId,
    continuationReservationId,
    continuationThreadId,
    afterProviderMessageId,
    attemptReservationId,
    attemptThreadId,
    outcomeCode,
  } = values;

  if (
    !validString(campaignRequestId, UUID) ||
    !validString(authorityGeneration, UUID) ||
    !validString(scanId, UUID) ||
    !validString(lastRunId, UUID) ||
    !validString(mailboxKey, HEX) ||
    !validString(agentId, AGENT) ||
    !nullableString(activeRunId, UUID) ||
    !nullableString(conversationAfterReservationId, RESERVATION) ||
    !nullableString(continuationReservationId, RESERVATION) ||
    !nullableString(continuationThreadId, PROVIDER_ID) ||
    !nullableString(afterProviderMessageId, PROVIDER_ID) ||
    !nullableString(attemptReservationId, RESERVATION) ||
    !nullableString(attemptThreadId, PROVIDER_ID) ||
    !nullableString(outcomeCode, OUTCOME) ||
    (
      scanState !== "running" &&
      scanState !== "ready" &&
      scanState !== "complete" &&
      scanState !== "review"
    ) ||
    new Set([
      campaignRequestId,
      authorityGeneration,
      scanId,
      lastRunId,
    ]).size !== 4
  ) return null;

  const authorizedBy =
    integer(values.authorizedBy, 1, MAX_ADMIN);

  const checkpointVersion =
    integer(values.checkpointVersion, 1);

  const completedThreadCount =
    integer(values.completedThreadCount, 0, MAX_COUNTER);

  const examinedCount =
    integer(values.examinedCount, 0, MAX_COUNTER);

  const excludedCount =
    integer(values.excludedCount, 0, MAX_COUNTER);

  const contentNotConfirmedCount =
    integer(values.contentNotConfirmedCount, 0, MAX_COUNTER);

  const persistedCount =
    integer(values.persistedCount, 0, MAX_COUNTER);

  const scanStartedAtUs =
    integer(values.scanStartedAtUs, 1);

  const updatedAtUs =
    integer(values.updatedAtUs, 1);

  const scanCompletedAtUs =
    values.scanCompletedAtUs === null
      ? null
      : integer(values.scanCompletedAtUs, 1);

  const afterInternalDateMs =
    values.afterInternalDateMs === null
      ? null
      : integer(values.afterInternalDateMs, 1);

  if (
    authorizedBy === null ||
    checkpointVersion === null ||
    completedThreadCount === null ||
    examinedCount === null ||
    excludedCount === null ||
    contentNotConfirmedCount === null ||
    persistedCount === null ||
    scanStartedAtUs === null ||
    updatedAtUs === null ||
    (
      values.scanCompletedAtUs !== null &&
      scanCompletedAtUs === null
    ) ||
    (
      values.afterInternalDateMs !== null &&
      afterInternalDateMs === null
    ) ||
    examinedCount !==
      excludedCount +
      contentNotConfirmedCount +
      persistedCount ||
    updatedAtUs < scanStartedAtUs
  ) return null;

  const unresolved =
    scanState === "running" ||
    scanState === "review";

  if (
    unresolved
      ? activeRunId !== lastRunId
      : activeRunId !== null
  ) return null;

  if (
    !unresolved &&
    contentNotConfirmedCount !== 0
  ) return null;

  const anchor = [
    continuationReservationId,
    continuationThreadId,
    afterProviderMessageId,
    afterInternalDateMs,
  ];

  const anchorCount =
    anchor.filter(value => value !== null).length;

  if (
    (anchorCount !== 0 && anchorCount !== 4) ||
    (
      conversationAfterReservationId !== null &&
      continuationReservationId !== null &&
      conversationAfterReservationId >=
        continuationReservationId
    )
  ) return null;

  if (
    (attemptReservationId === null) !==
      (attemptThreadId === null) ||
    (
      attemptReservationId !== null &&
      conversationAfterReservationId !== null &&
      attemptReservationId <= conversationAfterReservationId
    ) ||
    (
      attemptReservationId !== null &&
      continuationReservationId !== null &&
      (
        attemptReservationId !== continuationReservationId ||
        attemptThreadId !== continuationThreadId
      )
    ) ||
    (
      !unresolved &&
      (
        attemptReservationId !== null ||
        attemptThreadId !== null
      )
    )
  ) return null;

  if (
    scanState === "running"
      ? outcomeCode !== null
      : outcomeCode === null
  ) return null;

  if (scanState === "complete") {
    if (
      scanCompletedAtUs === null ||
      scanCompletedAtUs < scanStartedAtUs ||
      scanCompletedAtUs > updatedAtUs ||
      anchorCount !== 0
    ) return null;
  } else if (scanCompletedAtUs !== null) {
    return null;
  }

  return Object.freeze({
    campaignRequestId,
    authorityGeneration,
    scanId,
    mailboxKey,
    agentId,
    authorizedBy,
    scanState,
    checkpointVersion,
    lastRunId,
    activeRunId,
    conversationAfterReservationId,
    continuationReservationId,
    continuationThreadId,
    afterProviderMessageId,
    afterInternalDateMs,
    attemptReservationId,
    attemptThreadId,
    completedThreadCount,
    examinedCount,
    excludedCount,
    contentNotConfirmedCount,
    persistedCount,
    outcomeCode,
    scanStartedAtUs,
    scanCompletedAtUs,
    updatedAtUs,
  });
}

/**
 * Reconstruct continuation data for a currently
 * claimed checkpoint.
 *
 * The caller must first establish persistent ownership
 * and independently verify current campaign scope.
 *
 * The resulting cursors grant no authority.
 * Fresh selection and provider validation are mandatory.
 *
 * An existing attempt marker cannot be resumed here.
 */
export function deriveSkipperCampaignIncomingScanContinuation(
  input: unknown,
  runId: string
): CampaignIncomingScanContinuation | null {
  if (!validString(runId, UUID)) return null;

  const checkpoint =
    normalizeSkipperCampaignIncomingScanCheckpoint(input);

  if (
    !checkpoint ||
    checkpoint.scanState !== "running" ||
    checkpoint.activeRunId !== runId ||
    checkpoint.lastRunId !== runId ||
    checkpoint.attemptReservationId !== null ||
    checkpoint.attemptThreadId !== null ||
    checkpoint.contentNotConfirmedCount !== 0
  ) return null;

  const conversationCursor:
    CampaignConversationCursor | null =
    checkpoint.conversationAfterReservationId === null
      ? null
      : Object.freeze({
          campaignRequestId:
            checkpoint.campaignRequestId,
          authorityGeneration:
            checkpoint.authorityGeneration,
          afterReservationId:
            checkpoint.conversationAfterReservationId,
        });

  let candidateCursor:
    CampaignIncomingThreadCursor | null = null;

  if (checkpoint.continuationReservationId !== null) {
    if (
      checkpoint.continuationThreadId === null ||
      checkpoint.afterProviderMessageId === null ||
      checkpoint.afterInternalDateMs === null
    ) return null;

    candidateCursor = Object.freeze({
      campaignRunId: runId,
      campaignRequestId:
        checkpoint.campaignRequestId,
      authorityGeneration:
        checkpoint.authorityGeneration,
      reservationId:
        checkpoint.continuationReservationId,
      providerThreadId:
        checkpoint.continuationThreadId,
      afterProviderMessageId:
        checkpoint.afterProviderMessageId,
      afterInternalDateMs:
        checkpoint.afterInternalDateMs,
    });
  }

  return Object.freeze({
    scanId: checkpoint.scanId,
    checkpointVersion: checkpoint.checkpointVersion,
    campaignRunId: runId,
    conversationCursor,
    candidateCursor,
    continuationOnly: true as const,
    commitConfirmed: false as const,
    mailboxReadAuthorized: false as const,
    persistenceAuthorized: false as const,
    replyAuthorized: false as const,
    notificationAuthorized: false as const,
    transmissionAuthorized: false as const,
    ownershipReleaseAllowed: false as const,
    automaticRetryAllowed: false as const,
  });
}
