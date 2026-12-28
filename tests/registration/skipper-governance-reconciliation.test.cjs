const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const allowed = new Set([
  "skipper-governance-reconciliation-evidence",
  "skipper-governance-fingerprint",
  "skipper-campaign-scope",
  "skipper-database-integer",
  "skipper-authority-generation"
]);

const cache = new Map();

function load(name) {
  assert.ok(allowed.has(name));

  if (cache.has(name)) {
    return cache.get(name).exports;
  }

  const filename = path.join(root, name + ".ts");
  const source = fs.readFileSync(filename, "utf8");

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    },
    reportDiagnostics: true
  });

  assert.equal(
    compiled.diagnostics.filter(
      d => d.category === ts.DiagnosticCategory.Error
    ).length,
    0
  );

  const module = { exports: {} };

  cache.set(name, module);

  vm.runInNewContext(
    compiled.outputText,
    {
      module,
      exports: module.exports,
      Buffer,
      require(dependency) {
        if (dependency === "server-only") return {};

        if (
          dependency === "node:crypto" ||
          dependency === "crypto"
        ) {
          return require(dependency);
        }

        if (dependency.startsWith("./")) {
          return load(dependency.slice(2));
        }

        throw new Error(
          "Unexpected dependency: " + dependency
        );
      }
    },
    { filename }
  );

  return module.exports;
}

const {
  validateGovernanceReconciliationEvidence: validate
} = load(
  "skipper-governance-reconciliation-evidence"
);

const {
  createGovernanceFingerprint
} = load("skipper-governance-fingerprint");

const requestId =
  "11111111-1111-4111-8111-111111111111";

const auditId =
  "22222222-2222-4222-8222-222222222222";

const resultingGeneration =
  "33333333-3333-4333-8333-333333333333";

const previousGeneration =
  "44444444-4444-4444-8444-444444444444";

const reviewed = Object.freeze({
  requestId,
  adminUserId: 1,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Executive reviewed authorization.",
  humanConfirmed: true,
  expectedAuthorityGeneration: null,
  durationHours: 24
});

function pending(input = reviewed) {
  return {
    requestId: input.requestId,
    adminUserId: input.adminUserId,
    workflow: input.workflow,
    action: input.action,
    requestFingerprint:
      createGovernanceFingerprint(input),
    expectedAuthorityGeneration:
      input.expectedAuthorityGeneration,
    status: "pending",
    auditId: null,
    resultingAuthorityGeneration: null,
    rejectionCode: null,
    resolvedAfter: null,
    createdAfter: 1700000000,
    databaseNow: 1700000010
  };
}

function committed(input = reviewed) {
  return {
    ...pending(input),
    status: "committed",
    auditId,
    resultingAuthorityGeneration: resultingGeneration,
    resolvedAfter: 1700000005
  };
}

function rejected(input = reviewed) {
  return {
    ...pending(input),
    status: "rejected",
    rejectionCode: "EXECUTIVE_CANCELLED",
    resolvedAfter: 1700000005
  };
}

function deny(rows, input = reviewed) {
  assert.throws(
    () => validate(input, rows),
    /INVALID_GOVERNANCE_RECONCILIATION_EVIDENCE/
  );
}

test("missing journal remains nonterminal", () => {
  const result = validate(reviewed, []);

  assert.equal(result.status, "missing");
  assert.equal(result.terminal, false);
  assert.equal(result.auditVerified, false);
  assert.ok(Object.isFrozen(result));
});

test("pending journal preserves uncertainty", () => {
  const result = validate(reviewed, [pending()]);

  assert.equal(result.status, "pending");
  assert.equal(result.terminal, false);
  assert.equal(result.auditVerified, false);
  assert.ok(Object.isFrozen(result));
});

test("committed journal requires independent audit verification", () => {
  const result = validate(reviewed, [committed()]);

  assert.equal(result.status, "committed");
  assert.equal(result.terminal, true);
  assert.equal(result.auditVerified, false);
  assert.equal(result.auditId, auditId);

  assert.equal(
    result.resultingAuthorityGeneration,
    resultingGeneration
  );

  assert.ok(Object.isFrozen(result));
});

test("rejected journal preserves terminal rejection evidence", () => {
  const result = validate(reviewed, [rejected()]);

  assert.equal(result.status, "rejected");
  assert.equal(result.terminal, true);
  assert.equal(result.auditVerified, false);

  assert.equal(
    result.rejectionCode,
    "EXECUTIVE_CANCELLED"
  );

  assert.ok(Object.isFrozen(result));
});

test("canonical decimal database values are accepted", () => {
  const result = validate(reviewed, [{
    ...committed(),
    adminUserId: "1",
    createdAfter: "1700000000",
    resolvedAfter: "1700000005",
    databaseNow: "1700000010"
  }]);

  assert.equal(result.adminUserId, 1);
  assert.equal(result.resolvedAfter, 1700000005);
});

for (const [name, rows] of [
  ["null", null],
  ["object", {}],
  ["string", "pending"],
  ["duplicate", [pending(), pending()]],
  ["null row", [null]],
  ["array row", [[]]],
  ["primitive row", [1]]
]) {
  test(`malformed journal: ${name}`, () => {
    deny(rows);
  });
}

for (const [name, patch] of [
  ["request", { requestId: auditId }],
  ["administrator", { adminUserId: 2 }],
  ["boolean administrator", { adminUserId: true }],
  ["noncanonical administrator", { adminUserId: "01" }],
  ["workflow", { workflow: "incoming_reply" }],
  ["action", { action: "revoke" }],
  ["fingerprint", { requestFingerprint: "a".repeat(64) }],
  ["malformed fingerprint", { requestFingerprint: "invalid" }],
  ["reviewed generation", {
    expectedAuthorityGeneration: previousGeneration
  }],
  ["unknown status", { status: "approved" }],
  ["missing status", { status: undefined }]
]) {
  test(`substituted evidence: ${name}`, () => {
    deny([{ ...pending(), ...patch }]);
  });
}

for (const [name, patch] of [
  ["audit", { auditId }],
  ["resulting generation", {
    resultingAuthorityGeneration: resultingGeneration
  }],
  ["rejection", { rejectionCode: "REJECTED" }],
  ["resolution", { resolvedAfter: 1700000005 }],
  ["missing audit field", { auditId: undefined }],
  ["missing resolution field", { resolvedAfter: undefined }]
]) {
  test(`pending journal rejects ${name}`, () => {
    deny([{ ...pending(), ...patch }]);
  });
}

for (const [name, patch] of [
  ["zero creation", { createdAfter: 0 }],
  ["negative creation", { createdAfter: -1 }],
  ["future creation", { createdAfter: 1700000020 }],
  ["fractional creation", { createdAfter: 1700000000.5 }],
  ["noncanonical creation", { createdAfter: "01700000000" }],
  ["missing creation", { createdAfter: undefined }],
  ["boolean clock", { databaseNow: true }],
  ["negative clock", { databaseNow: -1 }],
  ["unsafe clock", {
    databaseNow: Number.MAX_SAFE_INTEGER + 1
  }],
  ["missing clock", { databaseNow: undefined }]
]) {
  test(`invalid journal timestamp: ${name}`, () => {
    deny([{ ...pending(), ...patch }]);
  });
}

for (const [name, patch] of [
  ["missing audit", { auditId: null }],
  ["invalid audit", { auditId: "invalid" }],
  ["noncanonical audit", {
    auditId: auditId + "\n"
  }],
  ["missing resulting generation", {
    resultingAuthorityGeneration: null
  }],
  ["invalid resulting generation", {
    resultingAuthorityGeneration: "invalid"
  }],
  ["unexpected rejection", {
    rejectionCode: "REJECTED"
  }],
  ["missing rejection field", {
    rejectionCode: undefined
  }],
  ["missing resolution", { resolvedAfter: null }],
  ["premature resolution", { resolvedAfter: 1699999999 }],
  ["future resolution", { resolvedAfter: 1700000020 }],
  ["noncanonical resolution", {
    resolvedAfter: "01700000005"
  }]
]) {
  test(`committed journal rejects ${name}`, () => {
    deny([{ ...committed(), ...patch }]);
  });
}

for (const [name, patch] of [
  ["audit", { auditId }],
  ["resulting generation", {
    resultingAuthorityGeneration: resultingGeneration
  }],
  ["missing rejection", { rejectionCode: null }],
  ["empty rejection", { rejectionCode: "" }],
  ["lowercase rejection", { rejectionCode: "rejected" }],
  ["oversized rejection", {
    rejectionCode: "A".repeat(65)
  }],
  ["control characters", {
    rejectionCode: "REJECTED\n"
  }],
  ["unsafe rejection", {
    rejectionCode: "<REJECTED>"
  }],
  ["future resolution", {
    resolvedAfter: 1700000020
  }],
  ["missing resolution", {
    resolvedAfter: null
  }]
]) {
  test(`rejected journal rejects ${name}`, () => {
    deny([{ ...rejected(), ...patch }]);
  });
}

for (const action of [
  "suspend",
  "resume",
  "revoke"
]) {
  const input = {
    ...reviewed,
    action,
    durationHours: undefined,
    expectedAuthorityGeneration: previousGeneration
  };

  test(`${action} accepts rotated generation`, () => {
    const result = validate(input, [committed(input)]);

    assert.equal(result.action, action);
    assert.equal(result.auditVerified, false);

    assert.equal(
      result.expectedAuthorityGeneration,
      previousGeneration
    );
  });

  test(`${action} rejects unchanged generation`, () => {
    deny([{
      ...committed(input),
      resultingAuthorityGeneration: previousGeneration
    }], input);
  });
}

test("changed rationale cannot reconcile original decision", () => {
  deny([pending()], {
    ...reviewed,
    rationale: "Different executive authorization."
  });
});

test("changed duration cannot reconcile original decision", () => {
  deny([pending()], {
    ...reviewed,
    durationHours: 48
  });
});

test("renewed grant rejects unchanged generation", () => {
  const input = {
    ...reviewed,
    expectedAuthorityGeneration: previousGeneration
  };

  deny([{
    ...committed(input),
    resultingAuthorityGeneration: previousGeneration
  }], input);
});

test("missing human confirmation cannot reconcile", () => {
  assert.throws(() => validate({
    ...reviewed,
    humanConfirmed: false
  }, [pending()]));
});

test("invalid request containers fail closed", () => {
  for (const input of [null, [], undefined, "invalid"]) {
    assert.throws(() => validate(input, []));
  }
});

test("pre-cancelled reconciliation denies evidence", () => {
  const controller = new AbortController();

  controller.abort();

  assert.throws(() => validate(
    reviewed,
    [committed()],
    controller.signal
  ));
});

test("cancelled reconciliation cannot report missing", () => {
  const controller = new AbortController();

  controller.abort();

  assert.throws(() => validate(
    reviewed,
    [],
    controller.signal
  ));
});

test("caller cannot mutate returned reconciliation evidence", () => {
  const result = validate(reviewed, [committed()]);

  assert.equal(
    Reflect.set(result, "auditVerified", true),
    false
  );

  assert.equal(result.auditVerified, false);
});

test("journal cannot self-certify historical audit", () => {
  const result = validate(reviewed, [{
    ...committed(),
    auditVerified: true,
    terminal: true
  }]);

  assert.equal(result.auditVerified, false);
});

test("reconciliation evidence contains no execution permission", () => {
  const result = validate(reviewed, [committed()]);

  for (const field of [
    "execute",
    "retry",
    "authorityEligible",
    "executionEnabled",
    "authorized"
  ]) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(result, field),
      false
    );
  }
});
