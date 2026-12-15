import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evaluateSkipperRecoveryEvidence,
  type SkipperRecoveryEvidence,
} from "./skipper-commercial-recovery-policy";

function fixture(
  overrides: Partial<SkipperRecoveryEvidence> = {}
): SkipperRecoveryEvidence {
  return {
    queueStatus: "review",
    reservationStatus: "SENT",
    claimIdentityMatches: true,
    reservationIdentityMatches: true,
    memberIdentityMatches: true,
    recipientIdentityMatches: true,
    authorizationMetadataMatches: true,
    threadIdentityMatches: true,
    gmailMessageId: "synthetic-message",
    gmailThreadId: "synthetic-thread",
    sentAtVerified: true,
    reconciliationCleared: true,
    ...overrides,
  };
}

test("confirmed acceptance permits finalization only", () => {
  const result = evaluateSkipperRecoveryEvidence(fixture());

  assert.equal(result.action, "finalize_confirmed_delivery");
  assert.equal(result.transmissionAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.ownershipReleaseAllowed, false);
});

test("interrupted processing can classify confirmed acceptance", () => {
  const result = evaluateSkipperRecoveryEvidence(
    fixture({ queueStatus: "processing" })
  );

  assert.equal(result.action, "finalize_confirmed_delivery");
});

test("missing reservation does not authorize retry", () => {
  const result = evaluateSkipperRecoveryEvidence(
    fixture({ reservationStatus: "missing" })
  );

  assert.equal(result.action, "hold_for_reconciliation");
  assert.equal(result.automaticRetryAllowed, false);
});

test("pending reservation retains reconciliation hold", () => {
  const result = evaluateSkipperRecoveryEvidence(
    fixture({ reservationStatus: "PENDING" })
  );

  assert.equal(result.action, "hold_for_reconciliation");
  assert.equal(result.transmissionAllowed, false);
});

test("unsupported reservation state fails closed", () => {
  assert.equal(
    evaluateSkipperRecoveryEvidence(
      fixture({ reservationStatus: "other" })
    ).action,
    "reject_inconsistent_evidence"
  );
});

const identityFields = [
  "claimIdentityMatches",
  "reservationIdentityMatches",
  "memberIdentityMatches",
  "recipientIdentityMatches",
  "authorizationMetadataMatches",
  "threadIdentityMatches",
] as const;

for (const field of identityFields) {
  test("rejects mismatched " + field, () => {
    const result = evaluateSkipperRecoveryEvidence(
      fixture({ [field]: false })
    );

    assert.equal(result.action, "reject_inconsistent_evidence");
    assert.equal(result.ownershipReleaseAllowed, false);
  });
}

test("missing Gmail message identifier retains hold", () => {
  assert.equal(
    evaluateSkipperRecoveryEvidence(
      fixture({ gmailMessageId: null })
    ).action,
    "hold_for_reconciliation"
  );
});

test("malformed Gmail message identifier retains hold", () => {
  assert.equal(
    evaluateSkipperRecoveryEvidence(
      fixture({ gmailMessageId: "invalid message id" })
    ).action,
    "hold_for_reconciliation"
  );
});

test("missing Gmail thread identifier retains hold", () => {
  assert.equal(
    evaluateSkipperRecoveryEvidence(
      fixture({ gmailThreadId: null })
    ).action,
    "hold_for_reconciliation"
  );
});

test("missing verified sent timestamp retains hold", () => {
  assert.equal(
    evaluateSkipperRecoveryEvidence(
      fixture({ sentAtVerified: false })
    ).action,
    "hold_for_reconciliation"
  );
});

test("uncleared reconciliation flag retains hold", () => {
  assert.equal(
    evaluateSkipperRecoveryEvidence(
      fixture({ reconciliationCleared: false })
    ).action,
    "hold_for_reconciliation"
  );
});

test("invalid queue state fails closed", () => {
  const invalid = {
    ...fixture(),
    queueStatus: "queued",
  } as unknown as SkipperRecoveryEvidence;

  assert.equal(
    evaluateSkipperRecoveryEvidence(invalid).action,
    "reject_inconsistent_evidence"
  );
});

test("missing evidence fails closed", () => {
  assert.equal(
    evaluateSkipperRecoveryEvidence(
      null as unknown as SkipperRecoveryEvidence
    ).action,
    "reject_inconsistent_evidence"
  );
});

test("no recovery classification permits transmission or release", () => {
  for (const reservationStatus of [
    "missing", "PENDING", "SENT", "other",
  ] as const) {
    const result = evaluateSkipperRecoveryEvidence(
      fixture({ reservationStatus })
    );

    assert.equal(result.automaticRetryAllowed, false);
    assert.equal(result.transmissionAllowed, false);
    assert.equal(result.ownershipReleaseAllowed, false);
  }
});
