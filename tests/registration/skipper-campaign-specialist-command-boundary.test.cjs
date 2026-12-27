const test = require("node:test");
const assert = require("node:assert/strict");
const { parseSkipperConversationCommand } = require("../../src/lib/executive-agent/skipper-conversation-command.ts");
const { dispatchSkipperConversationCommand } = require("../../src/lib/executive-agent/skipper-conversation-dispatch.ts");

const prompt = "Skipper, I authorize you to conduct email outreach to all pending registered accounts for the next 72 hours. Respond to their questions and notify me when responses are received.";
const combined = prompt + " Consult the appropriate authorized specialist agents within our system.";

function deps(liveGovernance = true) {
  const calls = [];
  return {
    calls,
    dependencies: {
      liveGovernance,
      campaignGovernanceConfigured: true,
      registrationDeliveryConfigured: true,
      async readStatus() {
        calls.push("status");
        return {
          authorizations: [{ workflow: "registration_outreach", status: "not_authorized", executiveOwnershipConfirmed: true, authorization: null }],
          executionFlags: { automaticCorrespondence: true, autonomousCorrespondence: true, emailVerification: true, scheduler: true, outreachSend: true }
        };
      },
      async readCounts() {
        calls.push("counts");
        return { pending: 20, total: 35, today: 0, approved: 15, verifiedEligible: 12, queuedEligible: 0, contacted: 0, matchedResponses: 0 };
      },
      async commit(decision) {
        calls.push(decision);
        return { requestId: "request", auditId: "audit", expiresAfter: 1800000000 };
      }
    }
  };
}

test("explicit 72-hour combined instruction is recognized without dropping consultation", () => {
  const command = parseSkipperConversationCommand(combined);
  assert.equal(command.kind, "grant");
  assert.equal(command.durationHours, 72);
  assert.equal(command.audience, "pending_accounts");
  assert.equal(command.replies, true);
  assert.equal(command.notify, true);
  assert.equal(command.specialistConsultation, true);
});

for (const [name, live, dry, state] of [
  ["live", true, false, "blocked"],
  ["dry run", true, true, "preview"],
  ["non-live", false, false, "preview"]
]) {
  test("combined request never records partial authority: " + name, async () => {
    const f = deps(live);
    const result = await dispatchSkipperConversationCommand(parseSkipperConversationCommand(combined), f.dependencies, dry);
    assert.equal(result.status, state);
    assert.match(result.answer, /specialist consultation/);
    assert.match(result.answer, /No partial authorization/);
    assert.deepEqual(f.calls, []);
  });
}

for (const suffix of [
  " Communicate with agents in the system.",
  " Delegate to other agents.",
  " Consult specialists."
]) {
  test("unrecognized agent instruction clarifies, not downgrades: " + suffix, async () => {
    const command = parseSkipperConversationCommand(prompt + suffix);
    assert.equal(command.kind, "clarify");
    const f = deps();
    const result = await dispatchSkipperConversationCommand(command, f.dependencies, false);
    assert.equal(result.status, "clarify");
    assert.deepEqual(f.calls, []);
  });
}

for (const value of [false, undefined, null, "true", 1]) {
  test("explicit malformed or unsupported consultation field is blocked: " + String(value), async () => {
    const f = deps();
    const command = { ...parseSkipperConversationCommand(prompt), specialistConsultation: value };
    const result = await dispatchSkipperConversationCommand(command, f.dependencies, false);
    assert.equal(result.status, "blocked");
    assert.deepEqual(f.calls, []);
  });
}

test("inherited field cannot be downgraded", async () => {
  const command = Object.assign(Object.create({ specialistConsultation: true }), parseSkipperConversationCommand(prompt));
  const f = deps();
  const result = await dispatchSkipperConversationCommand(command, f.dependencies, false);
  assert.equal(result.status, "blocked");
  assert.deepEqual(f.calls, []);
});

test("unchanged outreach-only V2 authorization remains usable", async () => {
  const f = deps();
  const result = await dispatchSkipperConversationCommand(parseSkipperConversationCommand(prompt), f.dependencies, false);
  assert.equal(result.status, "committed");
  const decision = f.calls.find(x => typeof x === "object");
  assert.deepEqual(decision.campaignScope, { audience: "pending_accounts", durationHours: 72, replies: true, notify: true });
  assert.equal(Object.isFrozen(decision.campaignScope), true);
});

// Resolve the repository's extensionless TypeScript import for Node's
// built-in type-stripping runner; no TypeScript dependency installation.
const { registerHooks } = require("node:module");
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === "./skipper-conversation-command" ? specifier + ".ts" : specifier, context);
  }
});
let interpret;
try {
  ({ interpretSkipperCorrespondence: interpret } = require("../../src/lib/executive-agent/skipper-conversation-language.ts"));
} finally {
  hook.deregister();
}

test("language layer preserves combined instruction but cannot store a truncated V2 plan", async () => {
  const i = interpret(combined, null);
  assert.equal(i.direct, true);
  assert.equal(i.command.specialistConsultation, true);
  assert.equal(i.plan, undefined);
  const f = deps();
  const result = await dispatchSkipperConversationCommand(i.command, f.dependencies, false);
  assert.equal(result.status, "blocked");
  assert.deepEqual(f.calls, []);
});

test("language layer preserves specialist clarification instead of replacing it with incomplete preview", () => {
  const i = interpret(prompt + " Communicate with agents in the system.", null);
  assert.equal(i.direct, false);
  assert.equal(i.command.kind, "clarify");
  assert.equal(i.command.reason, "specialist_scope_required");
  assert.equal(i.plan, undefined);
});

test("normal V2 instruction keeps its existing advisory plan", () => {
  const i = interpret(prompt, null);
  assert.equal(i.direct, true);
  assert.equal(i.plan.durationHours, 72);
  assert.equal(i.plan.notify, true);
});

test("when explicitly configured, the exact combined scope is forwarded to governance", async () => {
  const f = deps();
  f.dependencies.specialistGovernanceConfigured = true;
  const result = await dispatchSkipperConversationCommand(parseSkipperConversationCommand(combined), f.dependencies, false);
  assert.equal(result.status, "committed");
  const decision = f.calls.find(x => typeof x === "object");
  assert.deepEqual(decision.campaignScope, { audience: "pending_accounts", durationHours: 72, replies: true, notify: true, specialistConsultation: true });
  assert.match(result.answer, /Specialist consultation: scoped authorization recorded/);
  assert.match(result.answer, /operational execution requires separate readiness checks/);
});

test("specialist config alone never bypasses original campaign governance gate", async () => {
  const f = deps();
  f.dependencies.specialistGovernanceConfigured = true;
  f.dependencies.campaignGovernanceConfigured = false;
  const result = await dispatchSkipperConversationCommand(parseSkipperConversationCommand(combined), f.dependencies, false);
  assert.equal(result.status, "blocked");
  assert.deepEqual(f.calls, []);
});
