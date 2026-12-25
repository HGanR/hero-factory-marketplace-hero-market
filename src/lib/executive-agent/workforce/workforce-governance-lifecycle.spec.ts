import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
  buildInitialWorkforceGovernance,
  isWorkforceTransitionEligible,
} from "./workforce-governance-lifecycle";

const input = {
  agentId: "5a1f2026-0000-4000-8000-000000000001",
  adminUserId: 42,
  creationApprovalId:
    "00000000-0000-4000-8000-000000000002",
};

test("preserves agent identity", () => {
  assert.equal(
    buildInitialWorkforceGovernance(input).agentId,
    input.agentId
  );
});

test("preserves administrator ownership", () => {
  assert.equal(
    buildInitialWorkforceGovernance(input).adminUserId,
    42
  );
});

test("preserves creation approval identity", () => {
  assert.equal(
    buildInitialWorkforceGovernance(input)
      .creationApprovalId,
    input.creationApprovalId
  );
});

test("initial lifecycle is always draft", () => {
  assert.equal(
    buildInitialWorkforceGovernance(input)
      .lifecycleStatus,
    "draft"
  );
});

test("initial revision is one", () => {
  assert.equal(
    buildInitialWorkforceGovernance(input).revision,
    1
  );
});

test("initial activation approval is absent", () => {
  assert.equal(
    buildInitialWorkforceGovernance(input)
      .activationApprovalId,
    null
  );
});

for (const field of [
  "lifecycleStatus",
  "revision",
  "activationApprovalId",
  "operationalAuthority",
  "permissions",
]) {
  test(`rejects injected governance field: ${field}`, () => {
    assert.throws(() =>
      buildInitialWorkforceGovernance({
        ...input,
        [field]: "unauthorized",
      })
    );
  });
}

for (const owner of [
  0, -1, 1.5, NaN, Infinity, 2147483648,
]) {
  test(`rejects invalid owner: ${String(owner)}`, () => {
    assert.throws(() =>
      buildInitialWorkforceGovernance({
        ...input,
        adminUserId: owner,
      })
    );
  });
}

test("rejects invalid creation approval", () => {
  assert.throws(() =>
    buildInitialWorkforceGovernance({
      ...input,
      creationApprovalId: "invalid",
    })
  );
});

test("rejects identical agent and approval identities", () => {
  assert.throws(() =>
    buildInitialWorkforceGovernance({
      ...input,
      creationApprovalId: input.agentId,
    })
  );
});

const states = [
  "draft",
  "training",
  "examination",
  "ready",
  "active",
  "suspended",
  "retired",
];

const allowed = new Set([
  "draft:training",
  "draft:retired",
  "training:examination",
  "training:retired",
  "examination:training",
  "examination:ready",
  "examination:retired",
  "ready:training",
  "ready:active",
  "ready:retired",
  "active:suspended",
  "suspended:training",
  "suspended:retired",
]);

for (const from of states) {
  for (const to of states) {
    test(`lifecycle transition: ${from} -> ${to}`, () => {
      assert.equal(
        isWorkforceTransitionEligible(from, to),
        allowed.has(`${from}:${to}`)
      );
    });
  }
}

test("rejects unknown lifecycle states", () => {
  assert.equal(
    isWorkforceTransitionEligible("unknown", "active"),
    false
  );
});

test("rejects missing lifecycle states", () => {
  assert.equal(
    isWorkforceTransitionEligible(null, undefined),
    false
  );
});

const sql = readFileSync(
  "drizzle/skipper-workforce-governance-staged.sql",
  "utf8"
);

test("migration is additive", () => {
  assert.match(
    sql,
    /CREATE TABLE IF NOT EXISTS skipper_workforce_governance/
  );
  assert.doesNotMatch(
    sql,
    /\b(DROP|ALTER|TRUNCATE|DELETE|INSERT|UPDATE)\s+(TABLE|INTO|FROM|ai_agents)\b/i
  );
});

test("agent identity is unique", () => {
  assert.match(sql, /PRIMARY KEY \(agentId\)/);
});

test("creation approval cannot identify multiple agents", () => {
  assert.match(
    sql,
    /UNIQUE KEY workforce_creation_approval_unique\s*\(\s*creationApprovalId\s*\)/
  );
});

test("activation approval cannot identify multiple agents", () => {
  assert.match(
    sql,
    /UNIQUE KEY workforce_activation_approval_unique\s*\(\s*activationApprovalId\s*\)/
  );
});

test("migration defaults to draft", () => {
  assert.match(sql, /DEFAULT 'draft'/);
});

test("migration has no production database selection", () => {
  assert.doesNotMatch(sql, /^\s*USE\s+/im);
});
