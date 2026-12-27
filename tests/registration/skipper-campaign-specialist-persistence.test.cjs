const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "../../src/lib/executive-agent");
const modules = new Set(["skipper-campaign-scope", "skipper-authority-generation",
  "skipper-governance-fingerprint", "skipper-database-integer",
  "skipper-governance-request-registration", "skipper-governance-registration-owner",
  "skipper-governance-journal-ownership"]);
const request = Object.freeze({
  requestId: "11111111-1111-4111-8111-111111111111", adminUserId: 1,
  workflow: "registration_outreach", action: "grant",
  rationale: "Executive approved this bounded campaign.", humanConfirmed: true,
  expectedAuthorityGeneration: null, durationHours: 72,
  campaignScope: Object.freeze({ audience: "pending_accounts", durationHours: 72, replies: true, notify: true })
});
const v3 = bit => ({ ...request, campaignScope: { ...request.campaignScope, specialistConsultation: bit } });

function fixture(options = {}) {
  const env = { ADMIN_USERNAME: "executive", ...options.env };
  const queries = [];
  const state = { connections: 0, committed: false, rolledBack: false };
  const cache = new Map();
  function load(name) {
    assert.ok(modules.has(name), name);
    if (cache.has(name)) return cache.get(name).exports;
    const mod = { exports: {} };
    cache.set(name, mod);
    const result = ts.transpileModule(fs.readFileSync(path.join(ROOT, name + ".ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      reportDiagnostics: true
    });
    assert.equal(result.diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error).length, 0);
    vm.runInNewContext(result.outputText, {
      module: mod, exports: mod.exports, Buffer, process: { env },
      require(dep) {
        if (dep === "server-only") return {};
        if (dep === "node:crypto") return crypto;
        if (dep === "drizzle-orm") return { sql: (strings, ...values) => ({ text: strings.join("?"), values }) };
        if (dep === "./skipper-commercial-db") return { withSkipperCommercialDb: async work => {
          state.connections++;
          return work({ transaction: async task => {
            try {
              const result = await task(tx);
              state.committed = true;
              return result;
            } catch (error) {
              state.rolledBack = true;
              throw error;
            }
          }});
        }};
        if (dep.startsWith("./")) return load(dep.slice(2));
        throw new Error("Unexpected dependency: " + dep);
      }
    }, { filename: name + ".ts" });
    return mod.exports;
  }
  const tx = {
    async execute(query) {
      queries.push(query);
      options.afterQuery?.(query, queries.length, env);
      if (/FROM marketplace_users/.test(query.text)) return [[{ id: 1 }], []];
      if (/INSERT INTO skipper_governance_requests/.test(query.text)) return [{ affectedRows: 1 }, []];
      if (/INSERT INTO skipper_campaign_scopes/.test(query.text)) return [{ affectedRows: options.scopeInsertion ?? 1 }, []];
      if (/FROM skipper_governance_requests/.test(query.text)) return [[{
        requestId: request.requestId, adminUserId: 1, workflow: "registration_outreach", action: "grant",
        requestFingerprint: load("skipper-governance-fingerprint").createGovernanceFingerprint(options.input),
        expectedAuthorityGeneration: null, status: "pending", auditId: null, resultingAuthorityGeneration: null,
        rejectionCode: null, resolvedAt: null, createdAfter: 1700000000, databaseNow: 1700000001
      }], []];
      if (/FROM skipper_campaign_scopes/.test(query.text)) return [[{
        requestId: request.requestId,
        requestFingerprint: load("skipper-governance-fingerprint").createGovernanceFingerprint(options.input),
        fingerprintVersion: 3, specialistConsultationEnabled: 1,
        adminUserId: 1, audience: "pending_accounts", durationHours: 72, repliesEnabled: 1, notificationsEnabled: 1,
        ...options.scopeRow
      }], []];
      throw new Error("Unexpected query");
    }
  };
  return { queries, env, state, tx, load, register: input => load("skipper-governance-registration-owner").registerGovernanceRequest(input),
    lock: input => load("skipper-governance-journal-ownership").lockPendingGovernanceRequest(tx, input) };
}
const enabled = { SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED: "true" };

test("V1/V2 and V3 canonical hashes are independently reproduced; absent is distinct from false and true", () => {
  const f = fixture();
  const { createGovernanceFingerprint: hash } = f.load("skipper-governance-fingerprint");
  const parts = [request.requestId, 1, request.workflow, request.action, request.rationale, true, null, 72];
  const digest = parts => crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  const v1 = hash({ ...request, campaignScope: undefined });
  const v2 = hash(request);
  assert.equal(v1, digest(["skipper-governance-request-v1", ...parts]));
  assert.equal(v2, digest(["skipper-governance-request-v2", ...parts, "pending_accounts", true, true]));
  for (const bit of [false, true]) {
    assert.equal(hash(v3(bit)), digest(["skipper-governance-request-v3", ...parts, "pending_accounts", true, true, bit]));
    assert.notEqual(hash(v3(bit)), v2);
  }
  assert.notEqual(hash(v3(true)), hash(v3(false)));
});

for (const input of [request, v3(false), v3(true)]) {
  test("persists exact version and consultation bit: " + input.campaignScope.specialistConsultation, async () => {
    const f = fixture({ env: enabled });
    const receipt = await f.register(input);
    assert.equal(receipt.registrationCommitted, true);
    assert.equal(f.state.committed, true);
    assert.equal(f.queries.length, 3);
    const scopeInsert = f.queries[2];
    assert.match(scopeInsert.text, /specialistConsultationEnabled/);
    assert.equal(scopeInsert.values[1], receipt.requestFingerprint);
    const bit = input.campaignScope.specialistConsultation;
    assert.equal(scopeInsert.values[2], bit === undefined ? 2 : 3);
    assert.equal(scopeInsert.values[8], bit === undefined ? null : bit ? 1 : 0);
  });
}

for (const bit of [false, true]) {
  test("V3 registration disabled by default before any database connection: " + bit, async () => {
    const f = fixture();
    await assert.rejects(f.register(v3(bit)), /CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY/);
    assert.equal(f.state.connections, 0);
    assert.equal(f.queries.length, 0);
  });
}

for (const value of [undefined, null, 1, "true", [], {}]) {
  test("invalid consultation field cannot be dropped: " + String(value), async () => {
    const f = fixture({ env: enabled });
    await assert.rejects(f.register(v3(value)), /INVALID_CAMPAIGN_SCOPE/);
    assert.equal(f.state.connections, 0);
    assert.equal(f.queries.length, 0);
  });
}

for (const kind of ["inherited", "hidden", "getter", "unknown"]) {
  test("noncanonical scope is rejected before cloning: " + kind, async () => {
    const f = fixture({ env: enabled });
    let scope = { ...request.campaignScope };
    if (kind === "inherited") scope = Object.assign(Object.create({ specialistConsultation: true }), scope);
    if (kind === "hidden") Object.defineProperty(scope, "specialistConsultation", { value: true });
    if (kind === "getter") Object.defineProperty(scope, "specialistConsultation", { enumerable: true, get() { throw new Error("getter called"); } });
    if (kind === "unknown") scope.extraPermission = true;
    await assert.rejects(f.register({ ...request, campaignScope: scope }), /INVALID_CAMPAIGN_SCOPE/);
    assert.equal(f.state.connections, 0);
  });
}

test("caller mutation after registration starts cannot change hash or permission", async () => {
  const input = v3(true);
  const f = fixture({ env: enabled, afterQuery: () => { input.campaignScope.specialistConsultation = false; } });
  const originalHash = f.load("skipper-governance-fingerprint").createGovernanceFingerprint(v3(true));
  const receipt = await f.register(input);
  assert.equal(receipt.requestFingerprint, originalHash);
  assert.equal(f.queries[2].values[8], 1);
});

for (const n of [1, 2, 3]) {
  test("disabling V3 during registration rolls back transaction: query " + n, async () => {
    const f = fixture({ env: enabled, afterQuery: (_query, index, env) => {
      if (index === n) env.SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED = "false";
    }});
    await assert.rejects(f.register(v3(true)), /CAMPAIGN_CONSULTATION_PERSISTENCE_NOT_READY/);
    assert.equal(f.state.committed, false);
    assert.equal(f.state.rolledBack, true);
  });
}

test("unconfirmed scope insertion rolls back journal", async () => {
  const f = fixture({ env: enabled, scopeInsertion: 0 });
  await assert.rejects(f.register(v3(true)), /UNCONFIRMED_REQUEST_REGISTRATION/);
  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
});

for (const bit of [1, "1"]) {
  test("locked V3 readback verifies exact bit: " + String(bit), async () => {
    const input = v3(true);
    const f = fixture({ env: enabled, input, scopeRow: { specialistConsultationEnabled: bit } });
    assert.equal((await f.lock(input)).status, "pending");
    assert.equal(f.queries.length, 3);
    assert.match(f.queries[2].text, /FOR UPDATE/);
  });
}

for (const patch of [{ fingerprintVersion: 2 }, { fingerprintVersion: "03" }, { specialistConsultationEnabled: 0 }, { specialistConsultationEnabled: null }, { specialistConsultationEnabled: undefined }, { specialistConsultationEnabled: "01" }, { specialistConsultationEnabled: true }]) {
  test("locked V3 permission mismatch fails: " + JSON.stringify(patch), async () => {
    const input = v3(true);
    const f = fixture({ env: enabled, input, scopeRow: patch });
    await assert.rejects(f.lock(input), /CAMPAIGN_SCOPE_MISMATCH/);
  });
}
