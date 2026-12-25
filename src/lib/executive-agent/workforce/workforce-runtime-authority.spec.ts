import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evaluateWorkforceRuntimeAuthority,
} from "./workforce-runtime-authority";

const identity = {
  agentId: "00000000-0000-4000-8000-000000000001",
  adminUserId: 42,
};

const record = {
  ...identity,
  creationApprovalId:
    "00000000-0000-4000-8000-000000000002",
  activationApprovalId:
    "00000000-0000-4000-8000-000000000003",
  lifecycleStatus: "active",
  revision: 5,
};

function evaluate(
  changes: Record<string, unknown> = {}
) {
  return evaluateWorkforceRuntimeAuthority(
    identity,
    {
      kind: "governed",
      record: { ...record, ...changes },
    }
  );
}

test("permits approved active lifecycle", () => {
  assert.equal(
    evaluate().decision,
    "allow-governed-lifecycle"
  );
});

for (const status of [
  "draft",
  "training",
  "examination",
  "ready",
  "suspended",
  "retired",
]) {
  test(`denies operational runtime: ${status}`, () => {
    assert.equal(
      evaluate({ lifecycleStatus: status }).decision,
      "deny"
    );
  });
}

test("denies missing activation approval", () => {
  assert.equal(
    evaluate({ activationApprovalId: null }).decision,
    "deny"
  );
});

test("denies reused creation approval", () => {
  assert.equal(
    evaluate({
      activationApprovalId: record.creationApprovalId,
    }).decision,
    "deny"
  );
});

test("denies agent identity as activation approval", () => {
  assert.equal(
    evaluate({
      activationApprovalId: identity.agentId,
    }).decision,
    "deny"
  );
});

test("denies agent identity as creation approval", () => {
  assert.equal(
    evaluate({
      creationApprovalId: identity.agentId,
    }).decision,
    "deny"
  );
});

test("denies mismatched administrator ownership", () => {
  assert.equal(
    evaluate({ adminUserId: 43 }).decision,
    "deny"
  );
});

test("denies mismatched agent identity", () => {
  assert.equal(
    evaluate({
      agentId:
        "00000000-0000-4000-8000-000000000004",
    }).decision,
    "deny"
  );
});

test("denies malformed governance records", () => {
  assert.equal(
    evaluateWorkforceRuntimeAuthority(
      identity,
      { kind: "governed", record: null }
    ).decision,
    "deny"
  );
});

test("denies unknown lifecycle status", () => {
  assert.equal(
    evaluate({ lifecycleStatus: "unknown" }).decision,
    "deny"
  );
});

test("denies invalid governance revision", () => {
  assert.equal(
    evaluate({ revision: 0 }).decision,
    "deny"
  );
});

test("denies unavailable governance source", () => {
  assert.equal(
    evaluateWorkforceRuntimeAuthority(
      identity,
      { kind: "unavailable" }
    ).decision,
    "deny"
  );
});

test("preserves existing policy for confirmed legacy agents", () => {
  assert.equal(
    evaluateWorkforceRuntimeAuthority(
      identity,
      { kind: "legacy-confirmed" }
    ).decision,
    "defer-to-existing-policy"
  );
});

test("legacy classification does not bypass identity validation", () => {
  assert.equal(
    evaluateWorkforceRuntimeAuthority(
      { ...identity, adminUserId: 0 },
      { kind: "legacy-confirmed" }
    ).decision,
    "deny"
  );
});

test("rejects injected runtime authority", () => {
  assert.equal(
    evaluateWorkforceRuntimeAuthority(
      { ...identity, operationalAuthority: true },
      { kind: "legacy-confirmed" }
    ).decision,
    "deny"
  );
});
