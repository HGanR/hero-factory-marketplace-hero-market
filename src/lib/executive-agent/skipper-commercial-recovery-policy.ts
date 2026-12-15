import "server-only";

export type SkipperRecoveryEvidence = {
  queueStatus: "processing" | "review";
  reservationStatus: "missing" | "PENDING" | "SENT" | "other";
  claimIdentityMatches: boolean;
  reservationIdentityMatches: boolean;
  memberIdentityMatches: boolean;
  recipientIdentityMatches: boolean;
  authorizationMetadataMatches: boolean;
  threadIdentityMatches: boolean;
  gmailMessageId: string | null;
  gmailThreadId: string | null;
  sentAtVerified: boolean;
  reconciliationCleared: boolean;
};

export type SkipperRecoveryDecision = {
  action:
    | "finalize_confirmed_delivery"
    | "hold_for_reconciliation"
    | "reject_inconsistent_evidence";
  reason: string;
  automaticRetryAllowed: false;
  transmissionAllowed: false;
  ownershipReleaseAllowed: false;
};

function decision(
  action: SkipperRecoveryDecision["action"],
  reason: string
): SkipperRecoveryDecision {
  return {
    action,
    reason,
    automaticRetryAllowed: false,
    transmissionAllowed: false,
    ownershipReleaseAllowed: false,
  };
}

function validGmailId(value: unknown): boolean {
  return typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,191}$/.test(value);
}

/**
 * Pure recovery classification.
 *
 * Evidence must originate from a trusted server-side loader.
 * Caller assertions are not authorization or delivery proof.
 *
 * Never transmits, retries, releases ownership, or writes data.
 */
export function evaluateSkipperRecoveryEvidence(
  evidence: SkipperRecoveryEvidence
): SkipperRecoveryDecision {
  if (!evidence || typeof evidence !== "object") {
    return decision(
      "reject_inconsistent_evidence",
      "INVALID_EVIDENCE"
    );
  }

  if (
    evidence.queueStatus !== "processing" &&
    evidence.queueStatus !== "review"
  ) {
    return decision(
      "reject_inconsistent_evidence",
      "INVALID_QUEUE_STATE"
    );
  }

  if (evidence.claimIdentityMatches !== true) {
    return decision(
      "reject_inconsistent_evidence",
      "CLAIM_IDENTITY_MISMATCH"
    );
  }

  if (evidence.reservationStatus === "missing") {
    return decision(
      "hold_for_reconciliation",
      "RESERVATION_NOT_ESTABLISHED"
    );
  }

  if (
    evidence.reservationIdentityMatches !== true ||
    evidence.memberIdentityMatches !== true ||
    evidence.recipientIdentityMatches !== true ||
    evidence.authorizationMetadataMatches !== true ||
    evidence.threadIdentityMatches !== true
  ) {
    return decision(
      "reject_inconsistent_evidence",
      "TRANSMISSION_IDENTITY_MISMATCH"
    );
  }

  if (evidence.reservationStatus === "PENDING") {
    return decision(
      "hold_for_reconciliation",
      "PROVIDER_ACCEPTANCE_UNCERTAIN"
    );
  }

  if (evidence.reservationStatus !== "SENT") {
    return decision(
      "reject_inconsistent_evidence",
      "UNSUPPORTED_RESERVATION_STATE"
    );
  }

  if (
    !validGmailId(evidence.gmailMessageId) ||
    !validGmailId(evidence.gmailThreadId) ||
    evidence.sentAtVerified !== true ||
    evidence.reconciliationCleared !== true
  ) {
    return decision(
      "hold_for_reconciliation",
      "CONFIRMED_DELIVERY_EVIDENCE_INCOMPLETE"
    );
  }

  return decision(
    "finalize_confirmed_delivery",
    "PERSISTED_PROVIDER_ACCEPTANCE_CONFIRMED"
  );
}
