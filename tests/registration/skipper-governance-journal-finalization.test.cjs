const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const crypto = require("node:crypto");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

function load(filename, dependencies = {}, env = {}) {
  const mod = { exports: {} };

  const source = fs.readFileSync(
    path.join(root, filename),
    "utf8"
  );

  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  vm.runInNewContext(code, {
    module: mod,
    exports: mod.exports,
    Buffer,
    process: { env },
    require(name) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return crypto;

      if (Object.hasOwn(dependencies, name)) {
        return dependencies[name];
      }

      throw new Error(
        "Unexpected dependency: " + name
      );
    }
  });

  return mod.exports;
}


const generation = load(
  "skipper-authority-generation.ts"
);

const integer = load(
  "skipper-database-integer.ts"
);

const fingerprint = load(
  "skipper-governance-fingerprint.ts",
  {
    "./skipper-authority-generation": generation,
    "./skipper-campaign-scope": load("skipper-campaign-scope.ts")
  }
);

const input = Object.freeze({
  requestId: "11111111-1111-4111-8111-111111111111",
  adminUserId: 1,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Executive approved standing authority.",
  humanConfirmed: true,
  expectedAuthorityGeneration: null,
  durationHours: 24
});



const auditId =
  "22222222-2222-4222-8222-222222222222";

const resultingGeneration =
  "33333333-3333-4333-8333-333333333333";

const previousGeneration =
  "44444444-4444-4444-8444-444444444444";

const ownership = Object.freeze({
  requestId: input.requestId,
  adminUserId: input.adminUserId,
  workflow: input.workflow,
  action: input.action,
  requestFingerprint:
    fingerprint.createGovernanceFingerprint(input),
  expectedAuthorityGeneration: null,
  status: "pending"
});

function fixture(options = {}) {
  const queries = [];

  const reviewed = options.ownership || ownership;

  const row = {
    ...reviewed,
    status: "committed",
    auditId,
    resultingAuthorityGeneration: resultingGeneration,
    rejectionCode: null,
    createdAfter: 1700000000,
    resolvedAfter: 1700000005,
    databaseNow: 1700000010,
    ...options.row
  };

  const finalizer = load(
    "skipper-governance-journal-finalization.ts",
    {
      "drizzle-orm": {
        sql(strings, ...values) {
          return {
            text: strings.join("?"),
            values
          };
        }
      },
      "./skipper-governance-fingerprint": fingerprint,
      "./skipper-authority-generation": generation,
      "./skipper-database-integer": integer
    }
  );

  const tx = {
    async execute(query) {
      queries.push(query);

      if (/UPDATE skipper_governance_requests/i.test(query.text)) {
        options.afterUpdate?.();

        if (options.updateFailure) {
          throw new Error("UPDATE_FAILURE");
        }

        return Object.hasOwn(options, "mutation")
          ? options.mutation
          : [{ affectedRows: 1 }, []];
      }

      if (/FROM skipper_governance_requests/i.test(query.text)) {
        options.afterReadback?.();

        if (options.readbackFailure) {
          throw new Error("READBACK_FAILURE");
        }

        return Object.hasOwn(options, "readback")
          ? options.readback
          : [[row], []];
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return {
    queries,
    row,
    run(
      request = reviewed,
      audit = auditId,
      resulting = resultingGeneration,
      signal
    ) {
      return finalizer.finalizeGovernanceJournal(
        tx, request, audit, resulting, signal
      );
    }
  };
}

test("valid finalization returns immutable transactional evidence", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.status, "committed");
  assert.equal(result.requestId, ownership.requestId);
  assert.equal(result.adminUserId, ownership.adminUserId);
  assert.equal(result.workflow, ownership.workflow);
  assert.equal(result.action, ownership.action);
  assert.equal(result.auditId, auditId);

  assert.equal(
    result.requestFingerprint,
    ownership.requestFingerprint
  );

  assert.equal(
    result.resultingAuthorityGeneration,
    resultingGeneration
  );

  assert.equal(f.queries.length, 2);

  assert.equal(
    Object.hasOwn(result, "transactionCommitted"),
    false
  );
});

test("finalization binds every reviewed decision field", async () => {
  const f = fixture();
  await f.run();

  assert.deepEqual(
    Array.from(f.queries[0].values),
    [
      auditId,
      resultingGeneration,
      ownership.requestId,
      ownership.adminUserId,
      ownership.workflow,
      ownership.action,
      ownership.requestFingerprint,
      null
    ]
  );
});

test("conditional update requires unresolved pending record", async () => {
  const f = fixture();
  await f.run();

  const query = f.queries[0].text;

  assert.match(query, /AND status\s*=\s*'pending'/i);
  assert.match(query, /AND auditId IS NULL/i);
  assert.match(query, /AND resultingAuthorityGeneration IS NULL/i);
  assert.match(query, /AND rejectionCode IS NULL/i);
  assert.match(query, /AND resolvedAt IS NULL/i);
  assert.match(query, /AND createdAt <= UTC_TIMESTAMP/i);
  assert.match(query, /expectedAuthorityGeneration\s*<=>/i);
});

test("readback locks exact request and administrator", async () => {
  const f = fixture();
  await f.run();

  assert.match(f.queries[1].text, /FOR UPDATE/i);
  assert.match(f.queries[1].text, /LIMIT 2/i);

  assert.deepEqual(
    Array.from(f.queries[1].values),
    [ownership.requestId, ownership.adminUserId]
  );
});

test("lifecycle finalization binds previous generation", async () => {
  const decision = {
    ...input,
    action: "revoke",
    durationHours: undefined,
    expectedAuthorityGeneration: previousGeneration
  };

  const reviewed = {
    ...ownership,
    action: "revoke",
    expectedAuthorityGeneration: previousGeneration,
    requestFingerprint:
      fingerprint.createGovernanceFingerprint(decision)
  };

  const f = fixture({ ownership: reviewed });

  const result = await f.run();

  assert.equal(result.action, "revoke");

  assert.equal(
    f.queries[0].values[7],
    previousGeneration
  );
});

for (const [name, change] of [
  ["invalid request ID", { requestId: "invalid" }],
  ["invalid administrator", { adminUserId: 0 }],
  ["oversized administrator", { adminUserId: 2147483648 }],
  ["string administrator", { adminUserId: "1" }],
  ["invalid fingerprint", { requestFingerprint: "invalid" }],
  ["invalid workflow", { workflow: "unknown" }],
  ["invalid action", { action: "unknown" }],
  ["committed ownership", { status: "committed" }],
  ["rejected ownership", { status: "rejected" }],
  ["malformed previous generation",
    { expectedAuthorityGeneration: "invalid" }],
  ["missing lifecycle generation", { action: "revoke" }]
]) {
  test(name + " fails before storage", async () => {
    const f = fixture();

    await assert.rejects(
      f.run({ ...ownership, ...change }),
      /INVALID_JOURNAL_OWNERSHIP/
    );

    assert.equal(f.queries.length, 0);
  });
}

test("invalid ownership containers are rejected", async () => {
  for (const value of [null, [], {}, true]) {
    const f = fixture();

    await assert.rejects(
      f.run(value),
      /INVALID_JOURNAL_OWNERSHIP/
    );

    assert.equal(f.queries.length, 0);
  }
});

test("malformed audit identity prevents finalization", async () => {
  const f = fixture();

  await assert.rejects(
    f.run(ownership, "invalid"),
    /INVALID_JOURNAL_AUDIT_ID/
  );

  assert.equal(f.queries.length, 0);
});

test("malformed resulting generation prevents finalization", async () => {
  const f = fixture();

  await assert.rejects(
    f.run(ownership, auditId, "invalid"),
    /INVALID_RESULTING_AUTHORITY_GENERATION/
  );

  assert.equal(f.queries.length, 0);
});

test("unchanged generation cannot finalize", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({
      ...ownership,
      expectedAuthorityGeneration: resultingGeneration
    }),
    /INVALID_RESULTING_AUTHORITY_GENERATION/
  );

  assert.equal(f.queries.length, 0);
});

for (const [name, mutation] of [
  ["zero affected rows", [{ affectedRows: 0 }, []]],
  ["multiple affected rows", [{ affectedRows: 2 }, []]],
  ["boolean affected rows", [{ affectedRows: true }, []]],
  ["noncanonical affected rows", [{ affectedRows: "01" }, []]],
  ["missing affected rows", [{}, []]],
  ["malformed mutation result", null]
]) {
  test(name + " denies finalization", async () => {
    const f = fixture({ mutation });

    await assert.rejects(
      f.run(),
      /UNCONFIRMED_JOURNAL_FINALIZATION/
    );

    assert.equal(f.queries.length, 1);
  });
}

test("canonical decimal database evidence is accepted", async () => {
  const f = fixture({
    mutation: [{ affectedRows: "1" }, []],
    row: {
      adminUserId: "1",
      createdAfter: "1700000000",
      resolvedAfter: "1700000005",
      databaseNow: "1700000010"
    }
  });

  assert.equal((await f.run()).status, "committed");
});

for (const [name, row] of [
  ["substituted request", { requestId: auditId }],
  ["substituted administrator", { adminUserId: 2 }],
  ["substituted workflow", { workflow: "incoming_reply" }],
  ["substituted action", { action: "revoke" }],
  ["substituted fingerprint", { requestFingerprint: "a".repeat(64) }],
  ["substituted previous generation",
    { expectedAuthorityGeneration: previousGeneration }],
  ["substituted audit", { auditId: previousGeneration }],
  ["substituted resulting generation",
    { resultingAuthorityGeneration: previousGeneration }],
  ["unresolved status", { status: "pending" }],
  ["rejected status", { status: "rejected" }],
  ["unexpected rejection", { rejectionCode: "unexpected" }],
  ["missing rejection evidence", { rejectionCode: undefined }]
]) {
  test(name + " invalidates finalization readback", async () => {
    const f = fixture({ row });

    await assert.rejects(
      f.run(),
      /INVALID_FINALIZED_JOURNAL_READBACK/
    );

    assert.equal(f.queries.length, 2);
  });
}

for (const [name, readback] of [
  ["missing journal", [[], []]],
  ["ambiguous journal", [[{}, {}], []]],
  ["malformed journal", null],
  ["null journal row", [[null], []]],
  ["array journal row", [[[]], []]]
]) {
  test(name + " denies finalization", async () => {
    const f = fixture({ readback });

    await assert.rejects(
      f.run(),
      /INVALID_FINALIZED_JOURNAL_READBACK/
    );
  });
}

for (const [name, row] of [
  ["zero creation", { createdAfter: 0 }],
  ["resolution before creation", { resolvedAfter: 1699999999 }],
  ["future resolution", { resolvedAfter: 1700000011 }],
  ["invalid database clock", { databaseNow: true }],
  ["missing resolution", { resolvedAfter: undefined }],
  ["noncanonical resolution", { resolvedAfter: "01700000005" }]
]) {
  test(name + " invalidates finalization timestamp", async () => {
    const f = fixture({ row });

    await assert.rejects(
      f.run(),
      /INVALID_FINALIZED_JOURNAL_TIMESTAMP/
    );
  });
}

test("pre-aborted finalization never reaches storage", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.run(ownership, auditId, resultingGeneration, controller.signal)
  );

  assert.equal(f.queries.length, 0);
});

for (const stage of ["afterUpdate", "afterReadback"]) {
  test("cancellation at " + stage + " denies finalization evidence", async () => {
    const controller = new AbortController();

    const f = fixture({
      [stage]() {
        controller.abort();
      }
    });

    await assert.rejects(
      f.run(ownership, auditId, resultingGeneration, controller.signal)
    );

    assert.equal(
      f.queries.length,
      stage === "afterUpdate" ? 1 : 2
    );
  });
}

test("update failure propagates without retry", async () => {
  const f = fixture({ updateFailure: true });

  await assert.rejects(f.run(), /UPDATE_FAILURE/);

  assert.equal(f.queries.length, 1);
});

test("readback failure propagates without retry", async () => {
  const f = fixture({ readbackFailure: true });

  await assert.rejects(f.run(), /READBACK_FAILURE/);

  assert.equal(f.queries.length, 2);
});

test("caller mutation cannot substitute captured ownership", async () => {
  const reviewed = { ...ownership };

  const f = fixture({
    afterUpdate() {
      reviewed.adminUserId = 2;
      reviewed.requestFingerprint = "a".repeat(64);
    }
  });

  const result = await f.run(reviewed);

  assert.equal(result.adminUserId, ownership.adminUserId);

  assert.equal(
    result.requestFingerprint,
    ownership.requestFingerprint
  );
});
