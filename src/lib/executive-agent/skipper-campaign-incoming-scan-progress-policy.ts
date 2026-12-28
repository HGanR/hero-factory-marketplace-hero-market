import "server-only";

import {
  normalizeSkipperCampaignIncomingScanCheckpoint,
  deriveSkipperCampaignIncomingScanContinuation,
  type CampaignIncomingScanCheckpoint,
} from "./skipper-campaign-incoming-scan-checkpoint-policy";

import type {
  CampaignIncomingThreadCursor,
} from "./skipper-campaign-incoming-thread-processing";

const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const HEX =
  /^[a-f0-9]{64}$/;

const PROVIDER_ID =
  /^[A-Za-z0-9_-]{1,191}$/;

const RESERVATION =
  /^skipper-[a-f0-9]{64}$/;

const MAX_DISCOVERED = 250;
const MAX_EXAMINED = 5;
const MAX_COUNTER = 4294967295;

const RESTRICTED = {
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
} as const;

const ATTEMPT_FIELDS = [
  "status",
  "campaignRunId",
  "checkpoint",
  "reservationId",
  "providerThreadId",
  "conversationCursor",
  "candidateCursor",
  "attemptRecorded",
  "commitConfirmed",
  ...Object.keys(RESTRICTED),
] as const;

const PROCESSING_FIELDS = [
  "campaignRunId",
  "campaignRequestId",
  "authorityGeneration",
  "reservationId",
  "status",
  "discovered",
  "examined",
  "excluded",
  "contentNotConfirmed",
  "persisted",
  "remaining",
  "persistedRecordId",
  "nextCursor",
  "discoveryConfirmed",
  "persistenceCommitConfirmed",
  "replyAuthorized",
  "notificationAuthorized",
  "transmissionAuthorized",
  "ownershipReleaseAllowed",
  "automaticRetryAllowed",
] as const;

const CURSOR_FIELDS = [
  "campaignRunId",
  "campaignRequestId",
  "authorityGeneration",
  "reservationId",
  "providerThreadId",
  "afterProviderMessageId",
  "afterInternalDateMs",
] as const;

export type CampaignIncomingScanProgressPlan =
  Readonly<{
    campaignRunId: string;
    before: CampaignIncomingScanCheckpoint;
    expected: CampaignIncomingScanCheckpoint;

    processingStatus: "complete" | "bounded";

    disposition: "ready" | "review";

    examinedDelta: number;
    excludedDelta: number;
    contentNotConfirmedDelta: number;
    persistedDelta: 0 | 1;

    persistedRecordId: string | null;

    persistedProviderMessageId: string | null;
    persistedReceivedAtMs: number | null;

    observedNextCursor:
      CampaignIncomingThreadCursor | null;

    progressPlanOnly: true;
    persistedEvidenceVerified: false;
    commitConfirmed: false;
  } & typeof RESTRICTED>;

function validString(
  value: unknown,
  pattern: RegExp
): value is string {
  return (
    typeof value === "string" &&
    pattern.test(value)
  );
}

function integer(
  value: unknown,
  minimum: number,
  maximum: number
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function immutableRecord(
  value: unknown,
  fields: readonly string[]
): value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Object.isFrozen(value) ||
    (
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null
    )
  ) return false;

  const keys = Reflect.ownKeys(value);

  if (
    keys.length !== fields.length ||
    keys.some(key =>
      typeof key !== "string" ||
      !fields.includes(key)
    )
  ) return false;

  return fields.every(key => {
    const descriptor =
      Object.getOwnPropertyDescriptor(value, key);

    return (
      !!descriptor &&
      descriptor.enumerable === true &&
      Object.prototype.hasOwnProperty.call(
        descriptor,
        "value"
      )
    );
  });
}

function exactImmutableRecord(
  value: unknown,
  expected: object
): boolean {
  const fields = Object.keys(expected);

  if (!immutableRecord(value, fields)) {
    return false;
  }

  return fields.every(key =>
    Object.is(
      value[key],
      Object.getOwnPropertyDescriptor(
        expected, key
      )?.value
    )
  );
}

function exactOptionalRecord(
  value: unknown,
  expected: object | null
): boolean {
  return expected === null
    ? value === null
    : exactImmutableRecord(value, expected);
}

function denied(
  value: Record<string, unknown>
): boolean {
  return (
    value.replyAuthorized === false &&
    value.notificationAuthorized === false &&
    value.transmissionAuthorized === false &&
    value.ownershipReleaseAllowed === false &&
    value.automaticRetryAllowed === false
  );
}

function normalizeNextCursor(
  value: unknown,
  before: CampaignIncomingScanCheckpoint
): CampaignIncomingThreadCursor | null {
  if (
    !immutableRecord(value, CURSOR_FIELDS) ||
    value.campaignRunId !== before.lastRunId ||
    value.campaignRequestId !== before.campaignRequestId ||
    value.authorityGeneration !== before.authorityGeneration ||
    !validString(value.reservationId, RESERVATION) ||
    value.reservationId !== before.attemptReservationId ||
    !validString(value.providerThreadId, PROVIDER_ID) ||
    value.providerThreadId !== before.attemptThreadId ||
    !validString(value.afterProviderMessageId, PROVIDER_ID) ||
    !integer(
      value.afterInternalDateMs,
      1,
      Number.MAX_SAFE_INTEGER
    )
  ) return null;

  // Match the processor's chronological ordering,
  // including its provider-message tie breaker.
  if (
    before.afterInternalDateMs !== null &&
    before.afterProviderMessageId !== null
  ) {
    if (
      value.afterProviderMessageId ===
        before.afterProviderMessageId ||

      value.afterInternalDateMs <
        before.afterInternalDateMs ||

      (
        value.afterInternalDateMs ===
          before.afterInternalDateMs &&

        before.afterProviderMessageId.localeCompare(
          value.afterProviderMessageId
        ) >= 0
      )
    ) return null;
  }

  return Object.freeze({
    campaignRunId: before.lastRunId,

    campaignRequestId:
      before.campaignRequestId,

    authorityGeneration:
      before.authorityGeneration,

    reservationId:
      value.reservationId,

    providerThreadId:
      value.providerThreadId,

    afterProviderMessageId:
      value.afterProviderMessageId,

    afterInternalDateMs:
      value.afterInternalDateMs,
  });
}

function addCounter(
  existing: number,
  delta: number
): number | null {
  const result = existing + delta;

  return integer(result, 0, MAX_COUNTER)
    ? result
    : null;
}

/**
 * Pure planning of a bounded conversation result.
 *
 * Requires a committed attempt and exact processor receipt.
 * Does not prove that the claimed database persistence
 * exists, or that scheduler ownership remains active.
 *
 * Unconfirmed content retains the attempt in review.
 * A completed conversation does not complete the scan.
 *
 * The eventual transactional writer must independently
 * verify persisted evidence, current scope, ownership,
 * timestamps and the exact checkpoint before mutation.
 */
export function planSkipperCampaignIncomingScanProgress(
  attempt: unknown,
  processing: unknown
): CampaignIncomingScanProgressPlan | null {
  try {
    if (
      !immutableRecord(attempt, ATTEMPT_FIELDS) ||
      attempt.status !== "attempt_recorded" ||
      attempt.attemptRecorded !== true ||
      attempt.commitConfirmed !== true ||
      attempt.mailboxReadAuthorized !== false ||
      attempt.persistenceAuthorized !== false ||
      !denied(attempt) ||
      !validString(attempt.campaignRunId, UUID) ||
      !validString(attempt.reservationId, RESERVATION) ||
      !validString(attempt.providerThreadId, PROVIDER_ID)
    ) return null;

    const runId = attempt.campaignRunId;

    const before =
      normalizeSkipperCampaignIncomingScanCheckpoint(
        attempt.checkpoint
      );

    if (
      !before ||
      !exactImmutableRecord(attempt.checkpoint, before) ||
      before.scanState !== "running" ||
      before.activeRunId !== runId ||
      before.lastRunId !== runId ||
      before.attemptReservationId !== attempt.reservationId ||
      before.attemptThreadId !== attempt.providerThreadId ||
      before.contentNotConfirmedCount !== 0 ||
      before.checkpointVersion < 2 ||
      before.checkpointVersion >=
        Number.MAX_SAFE_INTEGER
    ) return null;

    // Reconstruct the pre-attempt cursor locally.
    // The durable attempt marker remains untouched.
    const priorContinuation =
      deriveSkipperCampaignIncomingScanContinuation(
        Object.freeze({
          ...before,
          attemptReservationId: null,
          attemptThreadId: null,
        }),
        runId
      );

    if (
      !priorContinuation ||
      !exactOptionalRecord(
        attempt.conversationCursor,
        priorContinuation.conversationCursor
      ) ||
      !exactOptionalRecord(
        attempt.candidateCursor,
        priorContinuation.candidateCursor
      )
    ) return null;

    if (
      !immutableRecord(processing, PROCESSING_FIELDS) ||
      processing.campaignRunId !== runId ||
      processing.campaignRequestId !==
        before.campaignRequestId ||
      processing.authorityGeneration !==
        before.authorityGeneration ||
      processing.reservationId !==
        before.attemptReservationId ||
      (
        processing.status !== "complete" &&
        processing.status !== "bounded"
      ) ||
      processing.discoveryConfirmed !== true ||
      !denied(processing)
    ) return null;

    const {
      status,
      discovered,
      examined,
      excluded,
      contentNotConfirmed,
      persisted,
      remaining,
      persistedRecordId,
    } = processing;

    if (
      !integer(discovered, 0, MAX_DISCOVERED) ||
      !integer(examined, 0, MAX_EXAMINED) ||
      !integer(excluded, 0, MAX_EXAMINED) ||
      !integer(contentNotConfirmed, 0, MAX_EXAMINED) ||
      (persisted !== 0 && persisted !== 1) ||
      Object.is(persisted, -0) ||
      !integer(remaining, 0, MAX_DISCOVERED) ||
      examined !==
        excluded + contentNotConfirmed + persisted ||
      examined + remaining > discovered ||
      processing.persistenceCommitConfirmed !==
        (persisted === 1)
    ) return null;

    // Discovery includes candidates preceding a
    // resumed cursor, not just newly examined work.
    const priorPrefix =
      discovered - examined - remaining;

    if (
      priorContinuation.candidateCursor === null
        ? priorPrefix !== 0
        : priorPrefix < 1
    ) return null;

    if (
      persisted === 1
        ? !validString(persistedRecordId, HEX)
        : persistedRecordId !== null
    ) return null;

    let nextCursor:
      CampaignIncomingThreadCursor | null = null;

    if (status === "complete") {
      if (
        remaining !== 0 ||
        processing.nextCursor !== null
      ) return null;

    } else {
      if (
        remaining <= 0 ||
        examined <= 0 ||
        (
          examined !== MAX_EXAMINED &&
          persisted !== 1
        )
      ) return null;

      nextCursor = normalizeNextCursor(
        processing.nextCursor,
        before
      );

      if (!nextCursor) return null;
    }

    const reviewRequired =
      contentNotConfirmed > 0;

    const completedThreadCount =
      addCounter(
        before.completedThreadCount,
        !reviewRequired && status === "complete"
          ? 1
          : 0
      );

    const examinedCount =
      addCounter(before.examinedCount, examined);

    const excludedCount =
      addCounter(before.excludedCount, excluded);

    const contentNotConfirmedCount =
      addCounter(
        before.contentNotConfirmedCount,
        contentNotConfirmed
      );

    const persistedCount =
      addCounter(before.persistedCount, persisted);

    if (
      completedThreadCount === null ||
      examinedCount === null ||
      excludedCount === null ||
      contentNotConfirmedCount === null ||
      persistedCount === null
    ) return null;

    const counters = {
      checkpointVersion:
        before.checkpointVersion + 1,

      completedThreadCount,
      examinedCount,
      excludedCount,
      contentNotConfirmedCount,
      persistedCount,
    };

    let expected: CampaignIncomingScanCheckpoint;

    if (reviewRequired) {
      // Preserve the original cursor and attempt marker.
      // Do not convert unknown content into safe progress.
      expected = Object.freeze({
        ...before,
        ...counters,
        scanState: "review",
        outcomeCode: "SCAN_CONTENT_UNCONFIRMED",
      });

    } else if (status === "complete") {
      // Only the conversation has been completed.
      // A later locked selection must establish that
      // the entire campaign scan is exhausted.
      expected = Object.freeze({
        ...before,
        ...counters,
        scanState: "ready",
        activeRunId: null,

        conversationAfterReservationId:
          before.attemptReservationId,

        continuationReservationId: null,
        continuationThreadId: null,
        afterProviderMessageId: null,
        afterInternalDateMs: null,

        attemptReservationId: null,
        attemptThreadId: null,

        outcomeCode: "SCAN_THREAD_COMPLETE",
      });

    } else {
      if (!nextCursor) return null;

      expected = Object.freeze({
        ...before,
        ...counters,
        scanState: "ready",
        activeRunId: null,

        continuationReservationId:
          nextCursor.reservationId,

        continuationThreadId:
          nextCursor.providerThreadId,

        afterProviderMessageId:
          nextCursor.afterProviderMessageId,

        afterInternalDateMs:
          nextCursor.afterInternalDateMs,

        attemptReservationId: null,
        attemptThreadId: null,

        outcomeCode: "SCAN_BOUNDED",
      });
    }

    const validated =
      normalizeSkipperCampaignIncomingScanCheckpoint(
        expected
      );

    if (
      !validated ||
      !exactImmutableRecord(expected, validated)
    ) return null;

    // A bounded invocation stops immediately after
    // its single successful persistence. Therefore
    // the last cursor also binds that persisted message.
    //
    // Complete conversations lack a next cursor;
    // their persisted record must instead be independently
    // verified by the eventual transactional writer.
    const persistedCursor =
      persisted === 1
        ? nextCursor
        : null;

    return Object.freeze({
      campaignRunId: runId,

      before,
      expected: validated,

      processingStatus: status,

      disposition:
        reviewRequired
          ? "review" as const
          : "ready" as const,

      examinedDelta: examined,
      excludedDelta: excluded,
      contentNotConfirmedDelta: contentNotConfirmed,
      persistedDelta: persisted,

      persistedRecordId:
        persisted === 1
          ? persistedRecordId as string
          : null,

      persistedProviderMessageId:
        persistedCursor?.afterProviderMessageId ?? null,

      persistedReceivedAtMs:
        persistedCursor?.afterInternalDateMs ?? null,

      observedNextCursor: nextCursor,

      progressPlanOnly: true as const,
      persistedEvidenceVerified: false as const,
      commitConfirmed: false as const,

      ...RESTRICTED,
    });

  } catch {
    // Malformed or ambiguous input cannot authorize
    // checkpoint mutation or automatic continuation.
    return null;
  }
}

/** After the independent locked suppression write, close only that exact
 * conversation. Preserve actual examined/excluded/persisted counts, and
 * never clear review/uncertain content. No assertion that unread messages
 * were processed. The caller must separately verify the committed evidence.
 */
export function planSkipperCampaignIncomingSuppressionProgress(
  plan:CampaignIncomingScanProgressPlan, suppressed:boolean
):CampaignIncomingScanCheckpoint|null {
  if (typeof suppressed!=="boolean" || !Object.isFrozen(plan) ||
      !Object.isFrozen(plan.before) || !Object.isFrozen(plan.expected)) return null;
  if (!suppressed) return plan.expected;
  if (plan.persistedDelta!==1 || plan.persistedRecordId===null) return null;
  if (plan.disposition==="review" || plan.processingStatus==="complete") return plan.expected;
  if (plan.disposition!=="ready" || plan.processingStatus!=="bounded" ||
      plan.expected.scanState!=="ready" || plan.expected.contentNotConfirmedCount!==0 ||
      plan.before.attemptReservationId===null ||
      plan.expected.continuationReservationId!==plan.before.attemptReservationId ||
      plan.expected.continuationThreadId!==plan.before.attemptThreadId ||
      plan.expected.completedThreadCount!==plan.before.completedThreadCount) return null;
  const completed=addCounter(plan.expected.completedThreadCount,1);
  if (completed===null) return null;
  // "Thread complete" here means no remaining eligible work after
  // suppression, not that every message in the thread was examined.
  return normalizeSkipperCampaignIncomingScanCheckpoint(Object.freeze({
    ...plan.expected,completedThreadCount:completed,
    conversationAfterReservationId:plan.before.attemptReservationId,
    continuationReservationId:null,continuationThreadId:null,
    afterProviderMessageId:null,afterInternalDateMs:null,outcomeCode:"SCAN_THREAD_COMPLETE",
  }));
}
