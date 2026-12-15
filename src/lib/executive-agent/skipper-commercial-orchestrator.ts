import "server-only";

export type SkipperCommercialCycleResult = {
  status: "completed" | "deferred" | "review";
  stage: string;
  outcomeCode: string;
  synchronizedCount: number;
  registrationSentCount: number;
  replySentCount: number;
  reviewCount: number;
};

type CycleDependencies = {
  signal: AbortSignal;

  assertOwnership: () => Promise<void>;

  recordStage: (stage: string) => Promise<void>;

  synchronize: (
    signal: AbortSignal
  ) => Promise<{
    processed: number;
    nextPageToken: string | null;
  }>;

  registration: (signal: AbortSignal) => Promise<{
    sent: number;
    review: number;
  }>;

  replies: (signal: AbortSignal) => Promise<{
    sent: number;
    review: number;
    errors: number;
  }>;
};

/**
 * Dependency-injected orchestration.
 * No database, Gmail or AI calls are made directly.
 * The production adapter must supply persistent ownership
 * checks, auditing and bounded worker implementations.
 */
export async function executeSkipperCommercialCycle(
  deps: CycleDependencies
): Promise<SkipperCommercialCycleResult> {
  const result: SkipperCommercialCycleResult = {
    status: "review",
    stage: "initializing",
    outcomeCode: "EXECUTION_INTERRUPTED",
    synchronizedCount: 0,
    registrationSentCount: 0,
    replySentCount: 0,
    reviewCount: 0,
  };

  async function enter(stage: string) {
    deps.signal.throwIfAborted();

    await deps.assertOwnership();

    deps.signal.throwIfAborted();

    await deps.recordStage(stage);

    deps.signal.throwIfAborted();

    result.stage = stage;
  }

  function validateCount(value: number) {
    if (
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > 4294967295
    ) {
      throw new Error("Invalid worker summary.");
    }

    return value;
  }

  try {
    await enter("incoming_sync");

    const incoming = await deps.synchronize(
      deps.signal
    );

    result.synchronizedCount = validateCount(
      incoming.processed
    );

    deps.signal.throwIfAborted();

    if (incoming.nextPageToken !== null) {
      result.status = "deferred";
      result.outcomeCode = "INCOMING_SYNC_INCOMPLETE";
      return result;
    }

    await enter("registration_outreach");

    const registration = await deps.registration(deps.signal);

    result.registrationSentCount = validateCount(
      registration.sent
    );

    result.reviewCount += validateCount(
      registration.review
    );

    deps.signal.throwIfAborted();

    if (result.reviewCount > 0) {
      result.outcomeCode = "REGISTRATION_REVIEW_REQUIRED";
      return result;
    }

    await enter("incoming_replies");

    const replies = await deps.replies(deps.signal);

    result.replySentCount = validateCount(
      replies.sent
    );

    result.reviewCount = validateCount(
      result.reviewCount + validateCount(replies.review)
    );

    const errors = validateCount(replies.errors);

    deps.signal.throwIfAborted();

    if (result.reviewCount > 0 || errors > 0) {
      result.outcomeCode = "REPLY_REVIEW_REQUIRED";
      return result;
    }

    await enter("finalizing");

    result.status = "completed";
    result.outcomeCode = "CYCLE_COMPLETED";

    return result;

  } catch {
    result.status = "review";
    result.outcomeCode = deps.signal.aborted
      ? "EXECUTION_CANCELLED"
      : "EXECUTION_INTERRUPTED";

    return result;
  }
}
