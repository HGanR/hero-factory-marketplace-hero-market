import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evaluateSkipperOwnershipRecovery,
  type OwnershipRecoveryEvidence,
} from "./skipper-commercial-ownership-recovery-policy";

const runId =
  "11111111-1111-4111-8111-111111111111";

const baseline: OwnershipRecoveryEvidence = {
  expectedRunId: runId,
  persistedOwnerId: runId,
  persistedRunId: runId,
  runStatus: "review",
  executionDeadlineExpired: true,
  workerQuiescenceVerified: true,
  workerIdentityMatches: true,
  providerOperationsSettled: true,
  registrationProcessingCount: 0,
  registrationReviewCount: 0,
  replyProcessingCount: 0,
  replyReviewCount: 0,
  pendingReservationCount: 0,
  otherUnresolvedRunCount: 0,
  administratorAuthorizationVerified: true,
  transactionalJournalAvailable: true,
};

function evaluate(
  changes: Record<string, unknown> = {}
) {
  const result = evaluateSkipperOwnershipRecovery({
    ...baseline,
    ...changes,
  });

  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.transmissionAllowed, false);

  assert.equal(
    result.transactionalRevalidationRequired,
    true
  );

  return result;
}

test("complete evidence permits review only", () => {
  assert.equal(
    evaluate().action,
    "candidate_for_recovery_review"
  );
});

test("expired deadline alone cannot release ownership", () => {
  const result = evaluate({
    executionDeadlineExpired: true,
    workerQuiescenceVerified: false,
  });

  assert.equal(result.action, "hold_ownership");

  assert.equal(
    result.reason,
    "WORKER_QUIESCENCE_UNVERIFIED"
  );
});

test("deadline does not substitute for termination proof", () => {
  assert.equal(
    evaluate({
      executionDeadlineExpired: false,
    }).action,
    "candidate_for_recovery_review"
  );
});

for (const field of [
  "expectedRunId",
  "persistedOwnerId",
  "persistedRunId",
]) {
  test("rejects mismatched " + field, () => {
    assert.equal(
      evaluate({
        [field]:
          "22222222-2222-4222-8222-222222222222",
      }).action,
      "reject_inconsistent_evidence"
    );
  });
}

test("missing owner cannot authorize recovery", () => {
  assert.equal(
    evaluate({
      persistedOwnerId: null,
    }).action,
    "reject_inconsistent_evidence"
  );
});

for (const runStatus of [
  "running",
  "completed",
  "deferred",
  "unknown",
]) {
  test("retains ownership for run state " + runStatus, () => {
    assert.equal(
      evaluate({ runStatus }).action,
      "hold_ownership"
    );
  });
}

for (const field of [
  "workerQuiescenceVerified",
  "workerIdentityMatches",
  "providerOperationsSettled",
  "administratorAuthorizationVerified",
  "transactionalJournalAvailable",
]) {
  test("requires verified " + field, () => {
    assert.equal(
      evaluate({ [field]: false }).action,
      "hold_ownership"
    );
  });

  test("rejects truthy substitute for " + field, () => {
    assert.equal(
      evaluate({ [field]: "true" }).action,
      "hold_ownership"
    );
  });
}

for (const field of [
  "registrationProcessingCount",
  "registrationReviewCount",
  "replyProcessingCount",
  "replyReviewCount",
  "pendingReservationCount",
  "otherUnresolvedRunCount",
]) {
  test("retains ownership for unresolved " + field, () => {
    assert.equal(
      evaluate({ [field]: 1 }).action,
      "hold_ownership"
    );
  });

  test("rejects invalid count for " + field, () => {
    assert.equal(
      evaluate({ [field]: -1 }).action,
      "reject_inconsistent_evidence"
    );
  });

  test("rejects string count for " + field, () => {
    assert.equal(
      evaluate({ [field]: "0" }).action,
      "reject_inconsistent_evidence"
    );
  });
}

for (const value of [
  NaN,
  Infinity,
  0.5,
  Number.MAX_SAFE_INTEGER + 1,
  null,
  undefined,
]) {
  test("rejects malformed counter " + String(value), () => {
    assert.equal(
      evaluate({
        pendingReservationCount: value,
      }).action,
      "reject_inconsistent_evidence"
    );
  });
}

test("missing evidence fails closed", () => {
  const result = evaluateSkipperOwnershipRecovery(
    null as unknown as OwnershipRecoveryEvidence
  );

  assert.equal(
    result.action,
    "reject_inconsistent_evidence"
  );

  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.transmissionAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);
});
