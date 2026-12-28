const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const origin = "https://example.test";
const decision = Object.freeze({
  requestId: "11111111-1111-4111-8111-111111111111",
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Explicit executive authorization.",
  humanConfirmed: true,
  durationHours: 24,
  expectedAuthorityGeneration: null
});
const root = path.resolve(__dirname, "../..");

function load(file, resolve) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    Buffer,
    TextDecoder,
    setTimeout,
    clearTimeout,
    require(name) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return require(name);
      return resolve(name);
    }
  });
  return module.exports;
}

function fixture(options = {}) {
  const calls = [];
  const body = load("src/lib/marketplace/skipper-request-body.ts", unexpected);
  const generation = load("src/lib/executive-agent/skipper-authority-generation.ts", unexpected);
  const fingerprint = load("src/lib/executive-agent/skipper-governance-fingerprint.ts", name => {
    if (name === "./skipper-authority-generation") return generation;
    if (name === "./skipper-campaign-scope") {
      return load("src/lib/executive-agent/skipper-campaign-scope.ts", unexpected);
    }
    return unexpected(name);
  });

  function unexpected(name) {
    throw new Error("Unexpected dependency: " + name);
  }

  async function dispatch(operation, input, signal, identity, confirmed) {
    calls.push({ operation, input, signal, identity, confirmed });
    if (options.failure) throw new Error("Private database detail");
    if (options.afterDispatch) options.afterDispatch();
    return { requestId: input.requestId, operation };
  }

  const api = load("src/app/api/admin/executive-agent/skipper/governance-requests/route.ts", name => {
    switch (name) {
      case "zod": return require("zod");
      case "next/server": return { NextResponse: { json: (data, init) => Response.json(data, init) } };
      case "@/lib/admin/get-executive-admin-user-id":
        return { getExecutiveAdminUserId: async () => options.admin === undefined ? 7 : options.admin };
      case "@/lib/marketplace/skipper-request-body": return body;
      case "@/lib/executive-agent/skipper-governance-fingerprint": return fingerprint;
      case "@/lib/executive-agent/skipper-governance-registration-owner":
        return { registerGovernanceRequest: (input, signal) => dispatch("register", input, signal) };
      case "@/lib/executive-agent/skipper-autonomous-governance":
        return { executeRegisteredGovernanceRequest: (input, signal) => dispatch("execute", input, signal) };
      case "@/lib/executive-agent/skipper-governance-reconciliation-service":
        return { reconcileGovernanceRequest: (admin, input, signal) => dispatch("reconcile", input, signal, admin) };
      case "@/lib/executive-agent/skipper-governance-rejection-service":
        return { rejectPendingGovernanceRequest: (admin, input, confirmed, signal) => dispatch("cancel", input, signal, admin, confirmed) };
      default: return unexpected(name);
    }
  });

  async function run(command, config = {}) {
    const headers = new Headers({ origin, "content-type": "application/json" });
    for (const [name, value] of Object.entries(config.headers ?? {})) {
      if (value === null) headers.delete(name);
      else headers.set(name, value);
    }
    const req = new Request(origin + "/api/test", {
      method: "POST",
      headers,
      body: config.raw ? command : JSON.stringify(command),
      signal: config.signal
    });
    return api.POST({ headers, body: req.body, signal: req.signal, nextUrl: new URL(req.url) });
  }
  return { calls, run };
}

function command(operation = "register", reviewed = decision) {
  return { operation, decision: reviewed, ...(operation === "cancel" ? { cancellationConfirmed: true } : {}) };
}

for (const operation of ["register", "execute", "reconcile", "cancel"]) {
  test(operation + " dispatches exactly one independently authenticated operation", async () => {
    const f = fixture();
    const response = await f.run(command(operation));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(f.calls.length, 1);
    const call = f.calls[0];
    assert.equal(call.operation, operation);
    assert.equal(call.input.adminUserId, 7);
    assert.equal(call.input.requestId, decision.requestId);
    assert.equal(Object.isFrozen(call.input), true);
    assert.equal(call.signal.aborted, false);
    if (operation === "reconcile" || operation === "cancel") assert.equal(call.identity, 7);
    if (operation === "cancel") assert.equal(call.confirmed, true);
    assert.deepEqual(await response.json(), {
      ok: true, operation, evidence: { requestId: decision.requestId, operation }
    });
  });

  test(operation + " never automatically retries after storage failure", async () => {
    const f = fixture({ failure: true });
    const response = await f.run(command(operation));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      ok: false, code: "GOVERNANCE_OUTCOME_UNCONFIRMED"
    });
    assert.equal(f.calls.length, 1);
  });

  test(operation + " cannot return success after response interruption", async () => {
    const controller = new AbortController();
    const f = fixture({ afterDispatch: () => controller.abort() });
    const response = await f.run(command(operation), { signal: controller.signal });
    assert.equal(response.status, 503);
    assert.equal(f.calls.length, 1);
  });

  test(operation + " requires authenticated identity and same origin", async () => {
    for (const admin of [null, 0, -1, 2147483648, 1.5]) {
      const f = fixture({ admin });
      assert.equal((await f.run(command(operation))).status, 401);
      assert.equal(f.calls.length, 0);
    }
    for (const value of [null, "https://other.test"]) {
      const f = fixture();
      assert.equal((await f.run(command(operation), { headers: { origin: value } })).status, 403);
      assert.equal(f.calls.length, 0);
    }
  });
}

for (const [label, invalid] of [
  ["legacy unregistered payload", decision],
  ["unknown operation", command("retry")],
  ["missing request ID", command("execute", { ...decision, requestId: undefined })],
  ["invalid request ID", command("execute", { ...decision, requestId: "forged" })],
  ["nested identity override", command("execute", { ...decision, adminUserId: 99 })],
  ["outer identity override", { ...command(), adminUserId: 99 }],
  ["false confirmation", command("reconcile", { ...decision, humanConfirmed: false })],
  ["control character rationale", command("register", { ...decision, rationale: "Invalid\nexecutive rationale" })],
  ["unexpected duration", command("execute", { ...decision, action: "revoke", expectedAuthorityGeneration: decision.requestId })],
  ["missing grant duration", command("register", { ...decision, durationHours: undefined })],
  ["unknown decision field", command("execute", { ...decision, bypass: true })],
  ["missing cancel confirmation", { operation: "cancel", decision }],
  ["false cancel confirmation", { ...command("cancel"), cancellationConfirmed: false }],
  ["cancel flag on execute", { ...command("execute"), cancellationConfirmed: true }]
]) {
  test("rejects " + label + " before invoking services", async () => {
    const f = fixture();
    assert.equal((await f.run(invalid)).status, 400);
    assert.equal(f.calls.length, 0);
  });
}

test("rejects unsupported media type, invalid JSON and oversized body", async () => {
  const f = fixture();
  assert.equal((await f.run(command(), { headers: { "content-type": "text/plain" } })).status, 415);
  assert.equal((await f.run("{invalid", { raw: true })).status, 400);
  assert.equal((await f.run("x".repeat(8193), { raw: true })).status, 413);
  assert.equal(f.calls.length, 0);
});

test("a pre-aborted command cannot dispatch", async () => {
  const controller = new AbortController();
  controller.abort();
  const f = fixture();
  assert.notEqual((await f.run(command("execute"), { signal: controller.signal })).status, 200);
  assert.equal(f.calls.length, 0);
});
