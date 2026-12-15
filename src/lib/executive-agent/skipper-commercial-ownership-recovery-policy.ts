import "server-only";

export type OwnershipRecoveryEvidence = {
  expectedRunId: string;
  persistedOwnerId: string | null;
  persistedRunId: string | null;
  runStatus: string;
  executionDeadlineExpired: boolean;
  workerQuiescenceVerified: boolean;
  workerIdentityMatches: boolean;
  providerOperationsSettled: boolean;
  registrationProcessingCount: number;
  registrationReviewCount: number;
  replyProcessingCount: number;
  replyReviewCount: number;
  pendingReservationCount: number;
  otherUnresolvedRunCount: number;
  administratorAuthorizationVerified: boolean;
  transactionalJournalAvailable: boolean;
};

export type OwnershipRecoveryDecision = {
  action:
    | "hold_ownership"
    | "reject_inconsistent_evidence"
    | "candidate_for_recovery_review";
  reason: string;
  ownershipReleaseAllowed: false;
  automaticRetryAllowed: false;
  transmissionAllowed: false;
  transactionalRevalidationRequired: true;
};

function decision(
  action: OwnershipRecoveryDecision["action"],
  reason: string
): OwnershipRecoveryDecision {
  return {
    action,
    reason,
    ownershipReleaseAllowed: false,
    automaticRetryAllowed: false,
    transmissionAllowed: false,
    transactionalRevalidationRequired: true,
  };
}

function validRunId(value: unknown): boolean {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
      .test(value)
  );
}

function validCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

/**
 * Pure ownership recovery classification.
 *
 * Evidence assertions are not independently verified here.
 * This policy must never be exposed as an authorization API.
 *
 * No result permits lock release, automatic retry or
 * correspondence transmission.
 */
export function evaluateSkipperOwnershipRecovery(
  evidence: OwnershipRecoveryEvidence
): OwnershipRecoveryDecision {
  if (!evidence || typeof evidence !== "object") {
    return decision(
      "reject_inconsistent_evidence",
      "INVALID_OWNERSHIP_EVIDENCE"
    );
  }

  if (
    !validRunId(evidence.expectedRunId) ||
    evidence.persistedOwnerId !== evidence.expectedRunId ||
    evidence.persistedRunId !== evidence.expectedRunId
  ) {
    return decision(
      "reject_inconsistent_evidence",
      "SCHEDULER_OWNERSHIP_MISMATCH"
    );
  }

  const counts = [
    evidence.registrationProcessingCount,
    evidence.registrationReviewCount,
    evidence.replyProcessingCount,
    evidence.replyReviewCount,
    evidence.pendingReservationCount,
    evidence.otherUnresolvedRunCount,
  ];

  if (!counts.every(validCount)) {
    return decision(
      "reject_inconsistent_evidence",
      "INVALID_RECONCILIATION_COUNTS"
    );
  }

  if (evidence.runStatus !== "review") {
    return decision(
      "hold_ownership",
      "EXECUTION_NOT_IN_REVIEW"
    );
  }

  // Deadline expiration is deliberately not sufficient
  // evidence of worker termination.

  if (
    evidence.workerQuiescenceVerified !== true ||
    evidence.workerIdentityMatches !== true
  ) {
    return decision(
      "hold_ownership",
      "WORKER_QUIESCENCE_UNVERIFIED"
    );
  }

  if (evidence.providerOperationsSettled !== true) {
    return decision(
      "hold_ownership",
      "PROVIDER_OPERATIONS_UNRESOLVED"
    );
  }

  if (counts.some(count => count !== 0)) {
    return decision(
      "hold_ownership",
      "PERSISTENT_RECONCILIATION_REQUIRED"
    );
  }

  if (
    evidence.administratorAuthorizationVerified !== true
  ) {
    return decision(
      "hold_ownership",
      "ADMINISTRATIVE_AUTHORIZATION_REQUIRED"
    );
  }

  if (evidence.transactionalJournalAvailable !== true) {
    return decision(
      "hold_ownership",
      "RECOVERY_JOURNAL_REQUIRED"
    );
  }

  return decision(
    "candidate_for_recovery_review",
    "OWNERSHIP_RECOVERY_EVIDENCE_COMPLETE"
  );
}
