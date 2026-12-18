const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash, webcrypto } = require("node:crypto");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");
const source = fs.readFileSync(path.join(root, "src/lib/executive-agent/skipper-governance-dashboard.ts"), "utf8");
const mod = { exports: {} };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022
} }).outputText, { module: mod, exports: mod.exports, crypto: webcrypto, TextEncoder, AbortSignal, fetch });
const { parseGovernanceDecision, parseGovernanceObservation, requestGovernanceObservation } = mod.exports;

const decision = Object.freeze({
  requestId: "11111111-1111-4111-8111-111111111111",
  workflow: "registration_outreach", action: "grant",
  rationale: "Executive explicitly authorizes this workflow.",
  humanConfirmed: true, expectedAuthorityGeneration: null, durationHours: 24
});
const auditId = "22222222-2222-4222-8222-222222222222";
const generation = "33333333-3333-4333-8333-333333333333";
const fingerprint = (adminId = 7, d = decision) => createHash("sha256").update(JSON.stringify([
  "skipper-governance-request-v1", d.requestId, adminId, d.workflow, d.action, d.rationale,
  true, d.expectedAuthorityGeneration, d.durationHours ?? null
])).digest("hex");
const identity = { adminUserId: 7, requestFingerprint: fingerprint() };
const bound = { ...identity, requestId: decision.requestId };
const journal = { ...bound, workflow: decision.workflow, action: decision.action, status: "committed",
  auditId, resultingAuthorityGeneration: generation };
const register = { ok: true, operation: "register", evidence: {
  ...bound, status: "pending", registrationCommitted: true
}};
const execute = { ok: true, operation: "execute", evidence: {
  ok: true, governanceCommitted: true, auditId, workflow: decision.workflow, action: decision.action,
  authorization: { authorityGeneration: generation }, journal
}};
const reconciled = { ok: true, operation: "reconcile", evidence: {
  ...journal, expectedAuthorityGeneration: null, terminal: true, auditVerified: true,
  resolvedAfter: 120, auditCreatedAfter: 119
}};
const pending = { ok: true, operation: "reconcile", evidence: {
  ...bound, workflow: decision.workflow, action: decision.action,
  expectedAuthorityGeneration: null, status: "pending", terminal: false, auditVerified: false
}};
const cancelled = { ok: true, operation: "cancel", evidence: {
  ...pending.evidence, status: "rejected", terminal: true, rejectionCode: "EXECUTIVE_CANCELLED",
  resolvedAfter: 120, rejectionCommitted: true
}};
const clone = v => JSON.parse(JSON.stringify(v));

test("valid registration, execution, historical reconciliation and explicit cancellation", async () => {
  for (const [operation, response, expected] of [
    ["register", register, "registered"], ["execute", execute, "committed"],
    ["reconcile", reconciled, "committed"], ["reconcile", pending, "pending"],
    ["cancel", cancelled, "rejected"]
  ]) {
    const observed = await parseGovernanceObservation(response, operation, decision, identity);
    assert.equal(observed.status, expected);
    assert.equal(observed.identity.requestFingerprint, identity.requestFingerprint);
    if (expected === "committed") assert.equal(observed.receipt.authorityGeneration, generation);
    else assert.equal(observed.receipt, undefined);
  }
});

for (const [label, change] of [
  ["unrecognized operation", d => d.operation = "retry"],
  ["uncommitted registration", d => d.evidence.registrationCommitted = false],
  ["wrong request ID", d => d.evidence.requestId = generation],
  ["forged hash", d => d.evidence.requestFingerprint = "a".repeat(64)],
  ["changed administrator with valid hash", d => { d.evidence.adminUserId = 8; d.evidence.requestFingerprint = fingerprint(8); }],
  ["wrong status", d => d.evidence.status = "committed"]
]) test("registration rejects " + label, async () => {
  const value = clone(register); change(value);
  assert.equal(await parseGovernanceObservation(value, "register", decision, identity), null);
});

for (const [label, change] of [
  ["unconfirmed commit", d => d.evidence.governanceCommitted = false],
  ["wrong audit ID", d => d.evidence.journal.auditId = generation],
  ["wrong action", d => d.evidence.journal.action = "revoke"],
  ["substituted generation", d => d.evidence.authorization.authorityGeneration = auditId],
  ["invalid fingerprint", d => d.evidence.journal.requestFingerprint = "0".repeat(64)],
  ["uncommitted journal", d => d.evidence.journal.status = "pending"]
]) test("execution rejects " + label, async () => {
  const value = clone(execute); change(value);
  assert.equal(await parseGovernanceObservation(value, "execute", decision, identity), null);
});

test("reconciliation does not claim historical commit without verified audit", async () => {
  const value = clone(reconciled); value.evidence.auditVerified = false;
  assert.equal(await parseGovernanceObservation(value, "reconcile", decision, identity), null);
});

test("missing and pending journal are not mutation receipts", async () => {
  const value = clone(pending); value.evidence.status = "missing";
  const result = await parseGovernanceObservation(value, "reconcile", decision);
  assert.equal(result.status, "missing");
  assert.equal(result.receipt, undefined);
});

test("cancellation is unconfirmed without a committed rejection", async () => {
  const value = clone(cancelled); value.evidence.rejectionCommitted = undefined;
  assert.equal(await parseGovernanceObservation(value, "cancel", decision, identity), null);
});

test("stored decisions reject identity override and malformed fields", () => {
  for (const invalid of [
    { ...decision, adminUserId: 7 }, { ...decision, workflow: ["registration_outreach"] },
    { ...decision, action: ["grant"] }, { ...decision, rationale: "Unsafe\nline break" },
    { ...decision, humanConfirmed: false }, { ...decision, durationHours: 721 }
  ]) assert.equal(parseGovernanceDecision(invalid), null);
});

test("a failed command dispatches once, never retries", async () => {
  let calls = 0;
  await assert.rejects(requestGovernanceObservation("execute", decision, identity, false,
    async () => { calls++; throw new Error("interrupted"); }), /interrupted/);
  assert.equal(calls, 1);
});

test("no request is sent without prior identity or explicit cancellation confirmation", async () => {
  let calls = 0;
  const send = async () => { calls++; };
  await assert.rejects(requestGovernanceObservation("execute", decision, undefined, false, send), /INVALID_GOVERNANCE_COMMAND/);
  await assert.rejects(requestGovernanceObservation("cancel", decision, identity, false, send), /INVALID_GOVERNANCE_COMMAND/);
  assert.equal(calls, 0);
});

test("transport dispatches only the selected operation and never sends administrator identity", async () => {
  for (const [operation, response] of [["register", register], ["execute", execute],
    ["reconcile", pending], ["cancel", cancelled]]) {
    const seen = [];
    await requestGovernanceObservation(operation, decision, identity, operation === "cancel",
      async (url, init) => { seen.push({ url, init }); return Response.json(response); });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "/api/admin/executive-agent/skipper/governance-requests");
    assert.equal(seen[0].init.credentials, "same-origin");
    assert.equal(seen[0].init.redirect, "error");
    const body = JSON.parse(seen[0].init.body);
    assert.equal(body.operation, operation);
    assert.deepEqual(body.decision, decision);
    assert.equal(body.adminUserId, undefined);
    assert.equal(body.cancellationConfirmed, operation === "cancel" ? true : undefined);
  }
});
