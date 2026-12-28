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
  "skipper-governance-rejection-service",
  "skipper-governance-journal-ownership",
  "skipper-governance-historical-audit",
  "skipper-governance-reconciliation-evidence",
  "skipper-governance-fingerprint",
  "skipper-campaign-scope",
  "skipper-database-integer",
  "skipper-authority-generation"
]);

const cache = new Map();
let activeAdapter;
let activeEnvironment;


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
      process: { env: activeEnvironment },
      require(dependency) {
        if (dependency === "server-only") return {};

        if (dependency === "drizzle-orm") {
          return {
            sql(strings, ...values) {
              return {
                text: strings.join("?"),
                values
              };
            }
          };
        }

        if (dependency === "./skipper-commercial-db") {
          return {
            withSkipperCommercialDb: activeAdapter
          };
        }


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

const CANCELLED = "EXECUTIVE_CANCELLED";

function cancelled(input = reviewed) {
  return {
    ...pending(input),
    status: "rejected",
    rejectionCode: CANCELLED,
    resolvedAfter: 1700000005
  };
}


async function exerciseDuplicateBoundary(
  callback, argument, mode, swallow
) {
  if (!mode) {
    return callback(argument);
  }

  let first;
  let duplicate;

  if (mode === "concurrent") {
    first = callback(argument);
    duplicate = callback(argument);
  } else {
    first = await callback(argument);
    duplicate = callback(argument);
  }

  const results = await Promise.allSettled([
    first,
    duplicate
  ]);

  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");

  if (!swallow) {
    throw results[1].reason;
  }

  return results[0].value;
}

function fixture(options = {}) {
  const input = options.input ?? reviewed;

  const state = {
    connections: 0,
    transactions: 0,
    queries: [],
    committed: false,
    rolledBack: false,
    journal: {
      ...pending(input),
      resolvedAt: null,
      ...options.journal
    }
  };

  const tx = {
    async execute(query) {
      const index = state.queries.length;

      state.queries.push(query);

      assert.ok(index < 4);

      if (index === 2) {
        assert.match(query.text.trim(), /^UPDATE\b/);
        assert.match(
          query.text,
          /UPDATE skipper_governance_requests/
        );
      } else {
        assert.match(query.text.trim(), /^SELECT\b/);
        assert.match(query.text, /LIMIT 2/);
        assert.match(query.text, /FOR UPDATE/);
      }

      if (options.failAt === index) {
        throw new Error("SIMULATED_STORAGE_FAILURE");
      }

      if (options.afterQuery) {
        options.afterQuery(index);
      }

      if (
        options.rawResponses &&
        Object.hasOwn(options.rawResponses, index)
      ) {
        return options.rawResponses[index];
      }

      if (index === 0) {
        return [
          options.adminRows ?? [{ id: 1 }],
          []
        ];
      }

      if (index === 1) {
        return [
          options.journalRows ?? [{ ...state.journal }],
          []
        ];
      }

      if (index === 2) {
        state.journal = {
          ...state.journal,
          status: "rejected",
          rejectionCode: CANCELLED,
          resolvedAfter: 1700000005,
          resolvedAt: "2023-11-14 22:13:25"
        };

        return [{ affectedRows: 1 }, []];
      }

      return [
        options.readbackRows ?? [{
          ...state.journal,
          ...options.readback
        }],
        []
      ];
    }
  };

  const db = {
    async transaction(run) {
      state.transactions++;

      const before = { ...state.journal };

      let result;

      try {
        result = await exerciseDuplicateBoundary(
          run,
          tx,
          options.duplicateTransaction,
          options.swallowDuplicate
        );

        if (options.commitFailure) {
          throw new Error("SIMULATED_COMMIT_FAILURE");
        }
      } catch (error) {
        state.journal = before;
        state.rolledBack = true;
        throw error;
      }

      state.committed = true;

      options.afterCommit?.();

      if (options.lostResponse) {
        throw new Error("SIMULATED_LOST_RESPONSE");
      }

      if (options.alterTransactionEvidence) {
        return options.alterTransactionEvidence(result);
      }

      return result;
    }
  };

  activeEnvironment = {
    ADMIN_USERNAME:
      options.username === undefined
        ? "executive"
        : options.username
  };

  activeAdapter = async (run, signal) => {
    state.connections++;

    signal?.throwIfAborted();

    if (options.connectionFailure) {
      throw new Error("SIMULATED_CONNECTION_FAILURE");
    }

    if (options.skipTransaction) {
      return options.fabricatedEvidence;
    }

    const result = await exerciseDuplicateBoundary(
      run,
      db,
      options.duplicateAdapter,
      options.swallowDuplicate
    );

    if (options.alterAdapterEvidence) {
      return options.alterAdapterEvidence(result);
    }

    return result;
  };

  cache.delete("skipper-governance-rejection-service");
  cache.delete("skipper-governance-journal-ownership");

  const {
    rejectPendingGovernanceRequest
  } = load("skipper-governance-rejection-service");

  return {
    state,
    run(admin = 1, decision = input,
        confirmed = true, signal) {
      return rejectPendingGovernanceRequest(
        admin, decision, confirmed, signal
      );
    }
  };
}

function assertRollback(f, queries) {
  assert.equal(f.state.connections, 1);
  assert.equal(f.state.transactions, 1);
  assert.equal(f.state.queries.length, queries);
  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
}

test("explicit cancellation commits immutable rejection", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.status, "rejected");
  assert.equal(result.terminal, true);
  assert.equal(result.auditVerified, false);
  assert.equal(result.rejectionCommitted, true);
  assert.equal(result.rejectionCode, CANCELLED);
  assert.equal(result.requestId, requestId);
  assert.equal(result.adminUserId, 1);
  assert.equal(result.resolvedAfter, 1700000005);

  assert.equal(
    result.requestFingerprint,
    createGovernanceFingerprint(reviewed)
  );

  assert.ok(Object.isFrozen(result));
  assert.equal(f.state.queries.length, 4);
  assert.equal(f.state.committed, true);
  assert.equal(f.state.journal.status, "rejected");
});

test("rejection locks executive and journal before mutation", async () => {
  const f = fixture();
  await f.run();

  const [admin, journal, update, readback] =
    f.state.queries;

  assert.match(admin.text, /FROM marketplace_users/);
  assert.match(admin.text, /BINARY username/);
  assert.match(admin.text, /isActive = 1/);
  assert.match(admin.text, /isApproved = 1/);

  assert.deepEqual(
    Array.from(admin.values),
    [1, "executive"]
  );

  for (const query of [journal, readback]) {
    assert.match(
      query.text,
      /FROM skipper_governance_requests/
    );

    assert.deepEqual(
      Array.from(query.values),
      [requestId, 1]
    );
  }

  assert.deepEqual(
    Array.from(update.values),
    [
      CANCELLED,
      requestId,
      1,
      reviewed.workflow,
      reviewed.action,
      createGovernanceFingerprint(reviewed),
      null
    ]
  );

  for (const pattern of [
    /status = 'rejected'/,
    /status = 'pending'/,
    /auditId IS NULL/,
    /resultingAuthorityGeneration IS NULL/,
    /rejectionCode IS NULL/,
    /resolvedAt IS NULL/,
    /expectedAuthorityGeneration <=>/,
    /createdAt <= UTC_TIMESTAMP\(\)/
  ]) {
    assert.match(update.text, pattern);
  }

  for (const query of f.state.queries) {
    assert.doesNotMatch(
      query.text,
      /skipper_autonomous_correspondence_authorizations/
    );

    assert.doesNotMatch(
      query.text,
      /executive_agent_audit_logs/
    );
  }
});

for (const admin of [
  0, -1, 1.5, true, "1",
  2147483648, NaN, Infinity, null
]) {
  test("invalid administrator: " + String(admin), async () => {
    const f = fixture();

    await assert.rejects(
      f.run(admin),
      /INVALID_ADMINISTRATOR/
    );

    assert.equal(f.state.connections, 0);
  });
}

for (const confirmation of [
  false, null, 0, 1, "true", {}
]) {
  test("invalid cancellation confirmation: " +
    String(confirmation), async () => {
    const f = fixture();

    await assert.rejects(
      f.run(1, reviewed, confirmation),
      /CANCELLATION_CONFIRMATION_REQUIRED/
    );

    assert.equal(f.state.connections, 0);
  });
}

test("cross-account cancellation is denied", async () => {
  const f = fixture();

  await assert.rejects(
    f.run(2),
    /EXECUTIVE_AUTHORITY_REQUIRED/
  );

  assert.equal(f.state.connections, 0);
});

test("missing executive configuration fails closed", async () => {
  const f = fixture({ username: " " });

  await assert.rejects(
    f.run(),
    /EXECUTIVE_IDENTITY_UNAVAILABLE/
  );

  assert.equal(f.state.connections, 0);
});

for (const [name, patch] of [
  ["request", { requestId: "invalid" }],
  ["workflow", { workflow: "invalid" }],
  ["action", { action: "invalid" }],
  ["confirmation", { humanConfirmed: false }],
  ["rationale", { rationale: "short" }],
  ["duration", { durationHours: 721 }],
  ["generation", { expectedAuthorityGeneration: "bad" }]
]) {
  test("invalid decision: " + name, async () => {
    const f = fixture();

    await assert.rejects(
      f.run(1, { ...reviewed, ...patch })
    );

    assert.equal(f.state.connections, 0);
  });
}

for (const [name, rows] of [
  ["missing", []],
  ["incorrect", [{ id: 2 }]],
  ["duplicate", [{ id: 1 }, { id: 1 }]],
  ["null", [null]],
  ["array", [[]]],
  ["boolean", [{ id: true }]],
  ["noncanonical", [{ id: "01" }]]
]) {
  test("executive readback rejects " + name, async () => {
    const f = fixture({ adminRows: rows });

    await assert.rejects(
      f.run(),
      /EXECUTIVE_AUTHORITY_REQUIRED/
    );

    assertRollback(f, 1);
  });
}

for (const status of ["committed", "rejected"]) {
  test("terminal journal cannot be cancelled: " + status,
    async () => {
      const f = fixture({ journal: { status } });

      await assert.rejects(
        f.run(),
        /GOVERNANCE_REQUEST_ALREADY_RESOLVED/
      );

      assertRollback(f, 2);
      assert.equal(f.state.journal.status, status);
    }
  );
}

test("missing journal cannot become a rejection", async () => {
  const f = fixture({ journalRows: [] });

  await assert.rejects(
    f.run(),
    /GOVERNANCE_REQUEST_NOT_FOUND/
  );

  assertRollback(f, 2);
});

for (const [name, patch] of [
  ["request", { requestId: auditId }],
  ["administrator", { adminUserId: 2 }],
  ["workflow", { workflow: "incoming_reply" }],
  ["action", { action: "revoke" }],
  ["fingerprint", { requestFingerprint: "a".repeat(64) }],
  ["generation", {
    expectedAuthorityGeneration: previousGeneration
  }]
]) {
  test("substituted journal denies cancellation: " + name,
    async () => {
      const f = fixture({ journal: patch });

      await assert.rejects(
        f.run(),
        /GOVERNANCE_REQUEST_MISMATCH/
      );

      assertRollback(f, 2);
    }
  );
}

for (const affectedRows of [
  0, 2, true, "01", null, undefined
]) {
  test("unconfirmed mutation: " + String(affectedRows),
    async () => {
      const f = fixture({
        rawResponses: {
          2: [{ affectedRows }, []]
        }
      });

      await assert.rejects(
        f.run(),
        /UNCONFIRMED_JOURNAL_REJECTION/
      );

      assertRollback(f, 3);
    }
  );
}

for (const [name, patch] of [
  ["request", { requestId: auditId }],
  ["administrator", { adminUserId: 2 }],
  ["workflow", { workflow: "incoming_reply" }],
  ["action", { action: "revoke" }],
  ["fingerprint", { requestFingerprint: "a".repeat(64) }],
  ["generation", {
    expectedAuthorityGeneration: previousGeneration
  }],
  ["audit", { auditId }],
  ["resulting generation", {
    resultingAuthorityGeneration: resultingGeneration
  }],
  ["rejection code", {
    rejectionCode: "AUTHORITY_GENERATION_CONFLICT"
  }],
  ["missing rejection", { rejectionCode: null }],
  ["unresolved", { resolvedAfter: null }],
  ["future resolution", { resolvedAfter: 1700000020 }],
  ["premature resolution", { resolvedAfter: 1699999999 }]
]) {
  test("invalid rejection readback: " + name, async () => {
    const f = fixture({ readback: patch });

    await assert.rejects(
      f.run(),
      /INVALID_(GOVERNANCE_RECONCILIATION_EVIDENCE|REJECTION_EVIDENCE)/
    );

    assertRollback(f, 4);
    assert.equal(f.state.journal.status, "pending");
  });
}

for (const [name, rows] of [
  ["missing", []],
  ["duplicate", [cancelled(), cancelled()]],
  ["null row", [null]],
  ["array row", [[]]]
]) {
  test("malformed rejection readback: " + name, async () => {
    const f = fixture({ readbackRows: rows });

    await assert.rejects(f.run());

    assertRollback(f, 4);
  });
}

for (const stage of [0, 1, 2, 3]) {
  test("storage failure at stage " + stage, async () => {
    const f = fixture({ failAt: stage });

    await assert.rejects(
      f.run(),
      /SIMULATED_STORAGE_FAILURE/
    );

    assertRollback(f, stage + 1);
    assert.equal(f.state.journal.status, "pending");
  });

  test("cancellation at stage " + stage, async () => {
    const controller = new AbortController();

    const f = fixture({
      afterQuery(index) {
        if (index === stage) controller.abort();
      }
    });

    await assert.rejects(
      f.run(1, reviewed, true, controller.signal)
    );

    assertRollback(f, stage + 1);
    assert.equal(f.state.journal.status, "pending");
  });
}

test("pre-aborted cancellation never connects", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.run(1, reviewed, true, controller.signal)
  );

  assert.equal(f.state.connections, 0);
});

test("connection failure never opens transaction", async () => {
  const f = fixture({ connectionFailure: true });

  await assert.rejects(
    f.run(),
    /SIMULATED_CONNECTION_FAILURE/
  );

  assert.equal(f.state.transactions, 0);
});

test("failed commit never confirms rejection", async () => {
  const f = fixture({ commitFailure: true });

  await assert.rejects(
    f.run(),
    /SIMULATED_COMMIT_FAILURE/
  );

  assertRollback(f, 4);
  assert.equal(f.state.journal.status, "pending");
});

test("lost commit response never retries rejection", async () => {
  const f = fixture({ lostResponse: true });

  await assert.rejects(
    f.run(),
    /SIMULATED_LOST_RESPONSE/
  );

  assert.equal(f.state.committed, true);
  assert.equal(f.state.journal.status, "rejected");
  assert.equal(f.state.transactions, 1);
  assert.equal(f.state.connections, 1);
  assert.equal(f.state.queries.length, 4);
});

test("post-commit cancellation denies confirmation", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterCommit() {
      controller.abort();
    }
  });

  await assert.rejects(
    f.run(1, reviewed, true, controller.signal)
  );

  assert.equal(f.state.committed, true);
  assert.equal(f.state.journal.status, "rejected");
});

for (const boundary of [
  "alterTransactionEvidence",
  "alterAdapterEvidence"
]) {
  for (const [name, alter] of [
    ["null", () => null],
    ["undefined", () => undefined],
    ["empty", () => ({})],
    ["clone", result => ({ ...result })],
    ["frozen clone", result => Object.freeze({ ...result })],
    ["request", result => ({ ...result, requestId: auditId })],
    ["administrator", result => ({ ...result, adminUserId: 2 })],
    ["status", result => ({ ...result, status: "committed" })],
    ["rejection code", result => ({
      ...result, rejectionCode: "FABRICATED"
    })],
    ["execution permission", result => ({
      ...result, executionEnabled: true
    })]
  ]) {
    test("rejection provenance: " + boundary + " " + name,
      async () => {
        const f = fixture({ [boundary]: alter });

        await assert.rejects(
          f.run(),
          /UNCONFIRMED_REJECTION_OUTCOME/
        );

        assert.equal(f.state.committed, true);
        assert.equal(f.state.rolledBack, false);
        assert.equal(f.state.transactions, 1);
        assert.equal(f.state.queries.length, 4);
      }
    );
  }
}

test("fabricated rejection without transaction is denied", async () => {
  const previous = await fixture().run();

  const f = fixture({
    skipTransaction: true,
    fabricatedEvidence: previous
  });

  await assert.rejects(
    f.run(),
    /UNCONFIRMED_REJECTION_OUTCOME/
  );

  assert.equal(f.state.transactions, 0);
  assert.equal(f.state.queries.length, 0);
});

test("previous invocation cannot substitute rejection", async () => {
  const previous = await fixture().run();

  const f = fixture({
    alterAdapterEvidence() {
      return previous;
    }
  });

  await assert.rejects(
    f.run(),
    /UNCONFIRMED_REJECTION_OUTCOME/
  );
});

test("caller cannot change captured cancellation decision", async () => {
  const input = { ...reviewed };

  const f = fixture({
    afterQuery(index) {
      if (index === 0) {
        input.requestId = auditId;
        input.adminUserId = 2;
        input.rationale = "Substituted executive decision.";
      }
    }
  });

  const result = await f.run(1, input);

  assert.equal(result.requestId, requestId);
  assert.equal(result.adminUserId, 1);
});

test("rejection receipt grants no execution authority", async () => {
  const result = await fixture().run();

  for (const field of [
    "execute",
    "retry",
    "authorized",
    "executionEnabled",
    "authorityEligible",
    "governanceCommitted",
    "auditId",
    "resultingAuthorityGeneration"
  ]) {
    assert.equal(Object.hasOwn(result, field), false);
  }

  assert.equal(
    Reflect.set(result, "executionEnabled", true),
    false
  );
});

test("lifecycle cancellation binds reviewed generation", async () => {
  const input = {
    ...reviewed,
    action: "revoke",
    expectedAuthorityGeneration: previousGeneration
  };

  delete input.durationHours;

  const f = fixture({ input });

  const result = await f.run();

  assert.equal(result.action, "revoke");

  assert.equal(
    result.expectedAuthorityGeneration,
    previousGeneration
  );

  assert.equal(
    f.state.queries[2].values.at(-1),
    previousGeneration
  );
});

// Adversarial invocation ownership tests.

for (const boundary of ["Transaction", "Adapter"]) {
  for (const mode of ["sequential", "concurrent"]) {
    for (const swallow of [false, true]) {
      test(
        `invocation ownership: ${boundary} ${mode} swallowed=${swallow}`,
        async () => {
          const f = fixture({
            ["duplicate" + boundary]: mode,
            swallowDuplicate: swallow
          });

          await assert.rejects(
            f.run(),
            swallow
              ? /UNCONFIRMED_REJECTION_OUTCOME/
              : /DUPLICATE_|UNCONFIRMED_/
          );

          assert.equal(f.state.connections, 1);
          assert.equal(f.state.transactions, 1);
          assert.equal(f.state.queries.length, 4);

          const rolledBack =
            boundary === "Transaction" && !swallow;

          assert.equal(
            f.state.rolledBack,
            rolledBack
          );

          assert.equal(
            f.state.committed,
            !rolledBack
          );
        }
      );
    }
  }
}
