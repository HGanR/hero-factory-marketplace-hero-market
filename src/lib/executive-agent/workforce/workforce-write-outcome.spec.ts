import assert from "node:assert/strict";
import { test } from "node:test";

import {
  classifyWorkforceWriteOutcome,
} from "./workforce-write-outcome";

const commitStates = [
  "none",
  "acknowledged",
  "definitively-rejected",
  "unknown",
] as const;

const cleanupStates = [
  "not-required",
  "completed",
  "failed",
  "unknown",
] as const;

for (const dispatched of [false, true]) {
  for (const commitEvidence of commitStates) {
    for (const cleanup of cleanupStates) {
      test(
        `outcome: dispatched=${dispatched}, ` +
        `commit=${commitEvidence}, cleanup=${cleanup}`,
        () => {
          const result =
            classifyWorkforceWriteOutcome({
              mutationDispatched: dispatched,
              commitEvidence,
              cleanup,
            });

          let expectedStatus: string;
          let expectedCommitted: boolean | null;
          let expectedReconciliation: boolean;

          if (!dispatched) {
            if (commitEvidence === "none") {
              expectedStatus = "not-attempted";
              expectedCommitted = false;
              expectedReconciliation = false;
            } else {
              expectedStatus = "indeterminate";
              expectedCommitted = null;
              expectedReconciliation = true;
            }
          } else if (
            commitEvidence === "definitively-rejected"
          ) {
            expectedStatus = "rejected";
            expectedCommitted = false;
            expectedReconciliation = false;
          } else if (
            commitEvidence === "acknowledged"
          ) {
            expectedCommitted = true;

            if (cleanup === "completed") {
              expectedStatus = "committed";
              expectedReconciliation = false;
            } else {
              expectedStatus =
                "committed-cleanup-failed";

              expectedReconciliation = true;
            }
          } else {
            expectedStatus = "indeterminate";
            expectedCommitted = null;
            expectedReconciliation = true;
          }

          assert.deepEqual(result, {
            status: expectedStatus,
            committed: expectedCommitted,
            reconciliationRequired:
              expectedReconciliation,
            automaticRetryAllowed: false,
            credentialIssuanceAuthorized: false,
            operationalAuthority: false,
          });

          assert.equal(
            Object.isFrozen(result),
            true
          );
        }
      );
    }
  }
}

const valid = {
  mutationDispatched: true,
  commitEvidence: "acknowledged",
  cleanup: "completed",
};

const invalidEvidence: unknown[] = [
  null,
  undefined,
  true,
  1,
  "committed",
  [],
  {},
  { ...valid, mutationDispatched: "true" },
  { ...valid, mutationDispatched: 1 },
  { ...valid, commitEvidence: "success" },
  { ...valid, cleanup: "success" },
  { ...valid, commitEvidence: null },
  { ...valid, cleanup: null },
  { ...valid, operationalAuthority: true },
  { ...valid, automaticRetryAllowed: true },
  { ...valid, credentialIssuanceAuthorized: true },
  { ...valid, affectedRows: 1 },
];

for (
  let index = 0;
  index < invalidEvidence.length;
  index++
) {
  test(
    `malformed evidence denied: ${index + 1}`,
    () => {
      assert.deepEqual(
        classifyWorkforceWriteOutcome(
          invalidEvidence[index]
        ),
        {
          status: "indeterminate",
          committed: null,
          reconciliationRequired: true,
          automaticRetryAllowed: false,
          credentialIssuanceAuthorized: false,
          operationalAuthority: false,
        }
      );
    }
  );
}

test("throwing evidence getter fails closed", () => {
  const evidence = {
    get mutationDispatched(): boolean {
      throw new Error(
        "Synthetic sensitive driver detail."
      );
    },
    commitEvidence: "acknowledged",
    cleanup: "completed",
  };

  const result =
    classifyWorkforceWriteOutcome(evidence);

  assert.equal(result.status, "indeterminate");
  assert.equal(result.committed, null);
  assert.equal(result.reconciliationRequired, true);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(
    result.credentialIssuanceAuthorized,
    false
  );
  assert.equal(result.operationalAuthority, false);
});

test("affected rows alone do not establish commit", () => {
  const result =
    classifyWorkforceWriteOutcome({
      mutationDispatched: true,
      commitEvidence: "none",
      cleanup: "completed",
    });

  assert.equal(result.status, "indeterminate");
  assert.equal(result.committed, null);
  assert.equal(result.automaticRetryAllowed, false);
});

test("cleanup failure does not erase acknowledged commit", () => {
  const result =
    classifyWorkforceWriteOutcome({
      mutationDispatched: true,
      commitEvidence: "acknowledged",
      cleanup: "failed",
    });

  assert.equal(
    result.status,
    "committed-cleanup-failed"
  );

  assert.equal(result.committed, true);
  assert.equal(result.reconciliationRequired, true);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(
    result.credentialIssuanceAuthorized,
    false
  );
});

test("commit uncertainty never permits issuance", () => {
  const result =
    classifyWorkforceWriteOutcome({
      mutationDispatched: true,
      commitEvidence: "unknown",
      cleanup: "completed",
    });

  assert.equal(result.status, "indeterminate");
  assert.equal(result.committed, null);
  assert.equal(
    result.credentialIssuanceAuthorized,
    false
  );
  assert.equal(result.operationalAuthority, false);
});
