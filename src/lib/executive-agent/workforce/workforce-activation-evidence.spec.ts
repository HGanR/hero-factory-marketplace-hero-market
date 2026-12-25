import assert from "node:assert/strict";
import { test } from "node:test";

import {
  verifyWorkforceActivationEvidence as verify,
  WORKFORCE_ACTIVATION_ACTION,
  WORKFORCE_ACTIVATION_TARGET,
} from "./workforce-activation-evidence";

const agentId =
  "5a1f2026-0000-4000-8000-000000000001";

const creationApprovalId =
  "00000000-0000-4000-8000-000000000002";

const activationApprovalId =
  "00000000-0000-4000-8000-000000000003";

const otherId =
  "00000000-0000-4000-8000-000000000004";

const governance = {
  agentId,
  adminUserId: 1,
  creationApprovalId,
  activationApprovalId,
  lifecycleStatus: "active",
  revision: 5,
};

const payload = {
  agentId,
  expectedRevision: 4,
  activationRevision: 5,
};

const approval = {
  id: activationApprovalId,
  adminUserId: 1,
  proposedAction: WORKFORCE_ACTIVATION_ACTION,
  targetType: WORKFORCE_ACTIVATION_TARGET,
  targetId: agentId,
  payloadJson: JSON.stringify(payload),
  status: "executed",
  createdAt: new Date("2026-12-24T12:00:00Z"),
  executedAt: new Date("2026-12-24T12:01:00Z"),
};

test("verifies matching activation evidence", () => {
  assert.deepEqual(
    verify(governance, approval),
    {
      verified: true,
      reason: "activation-evidence-verified",
    }
  );
});

for (const status of [
  "pending",
  "approved",
  "rejected",
  "failed",
]) {
  test(`rejects ${status} approval`, () => {
    assert.equal(
      verify(governance, {
        ...approval,
        status,
      }).verified,
      false
    );
  });
}

for (const lifecycleStatus of [
  "draft",
  "training",
  "examination",
  "ready",
  "suspended",
  "retired",
]) {
  test(`rejects ${lifecycleStatus} lifecycle`, () => {
    assert.equal(
      verify({
        ...governance,
        lifecycleStatus,
      }, approval).verified,
      false
    );
  });
}

const invalidApprovals: Array<
  [string, Record<string, unknown>]
> = [
  ["wrong approval ID", { id: otherId }],
  ["wrong owner", { adminUserId: 2 }],
  ["wrong action", { proposedAction: "createSpecializedAgent" }],
  ["wrong target type", { targetType: "platform" }],
  ["wrong target identity", { targetId: otherId }],
  ["missing execution timestamp", { executedAt: null }],
  ["invalid execution timestamp", { executedAt: new Date(NaN) }],
  ["execution before creation", {
    executedAt: new Date("2026-12-23T12:00:00Z"),
  }],
  ["malformed JSON", { payloadJson: "{" }],
  ["oversized JSON", { payloadJson: "x".repeat(4097) }],
  ["null payload", { payloadJson: "null" }],
  ["wrong payload identity", {
    payloadJson: JSON.stringify({
      ...payload,
      agentId: otherId,
    }),
  }],
  ["stale revision", {
    payloadJson: JSON.stringify({
      ...payload,
      expectedRevision: 3,
      activationRevision: 4,
    }),
  }],
  ["future revision", {
    payloadJson: JSON.stringify({
      ...payload,
      expectedRevision: 5,
      activationRevision: 6,
    }),
  }],
  ["invalid revision sequence", {
    payloadJson: JSON.stringify({
      ...payload,
      expectedRevision: 1,
    }),
  }],
  ["injected authority", {
    payloadJson: JSON.stringify({
      ...payload,
      bypassApproval: true,
    }),
  }],
];

for (const [name, patch] of invalidApprovals) {
  test(`rejects ${name}`, () => {
    assert.equal(
      verify(governance, {
        ...approval,
        ...patch,
      }).verified,
      false
    );
  });
}

test("rejects missing approval", () => {
  assert.equal(
    verify(governance, null).verified,
    false
  );
});

test("rejects missing governance", () => {
  assert.equal(
    verify(null, approval).verified,
    false
  );
});

test("rejects reused creation approval", () => {
  assert.equal(
    verify({
      ...governance,
      creationApprovalId: activationApprovalId,
    }, approval).verified,
    false
  );
});

test("rejects activation at initial revision", () => {
  assert.equal(
    verify({
      ...governance,
      revision: 1,
    }, approval).verified,
    false
  );
});

test("rejects missing activation approval reference", () => {
  assert.equal(
    verify({
      ...governance,
      activationApprovalId: null,
    }, approval).verified,
    false
  );
});

test("rejects unreserved workforce identity", () => {
  assert.equal(
    verify({
      ...governance,
      agentId: otherId,
    }, approval).verified,
    false
  );
});

test("rejects stale evidence after revision changes", () => {
  assert.equal(
    verify({
      ...governance,
      revision: 6,
    }, approval).verified,
    false
  );
});

test("rejects approval identity reused as agent identity", () => {
  assert.equal(
    verify({
      ...governance,
      activationApprovalId: agentId,
    }, approval).verified,
    false
  );
});
