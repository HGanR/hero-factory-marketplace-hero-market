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
  "skipper-governance-reconciliation-service",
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



const {
  verifyHistoricalGovernanceAudit: verify
} = load("skipper-governance-historical-audit");

function authority(patch = {}) {
  return {
    authorizedBy: 1,
    authorizedAfter: 1700000001,
    expiresAfter: 1700086401,
    authorityGeneration: resultingGeneration,
    suspendedAfter: null,
    revokedAfter: null,
    ...patch
  };
}

function audit(input = reviewed, previous = null,
               current = authority()) {
  return {
    id: auditId,
    adminUserId: input.adminUserId,
    prompt: null,
    toolName: "skipper.autonomous.governance",
    actionType: "skipper_authority_" + input.action,
    targetType: "skipper_standing_authorization",
    targetId: input.workflow,
    approvalStatus: "executed",
    createdAfter: 1700000004,
    inputJson: JSON.stringify({
      requestId: input.requestId,
      requestFingerprint:
        createGovernanceFingerprint(input),
      workflow: input.workflow,
      action: input.action,
      rationale: input.rationale.trim(),
      humanConfirmed: true,
      expectedAuthorityGeneration:
        input.expectedAuthorityGeneration,
      durationHours: input.durationHours ?? null
    }),
    outputJson: JSON.stringify({
      previous,
      current
    })
  };
}

function rejectAudit(
  auditRows,
  journalRows = [committed()],
  input = reviewed
) {
  assert.throws(
    () => verify(input, journalRows, auditRows),
    /INVALID_(HISTORICAL_GOVERNANCE_AUDIT|GOVERNANCE_RECONCILIATION_EVIDENCE)/
  );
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

  assert.equal(results[1].status, "rejected");

  assert.equal(
    results[1].reason.message,
    "UNCONFIRMED_RECONCILIATION_OUTCOME"
  );

  if (mode === "concurrent") {
    // A concurrent duplicate permanently invalidates
    // the original invocation before evidence capture.
    assert.equal(results[0].status, "rejected");

    assert.equal(
      results[0].reason.message,
      "UNCONFIRMED_RECONCILIATION_OUTCOME"
    );

    // Suppressing the duplicate must not suppress
    // the original callback's independent failure.
    throw swallow
      ? results[0].reason
      : results[1].reason;
  }

  assert.equal(results[0].status, "fulfilled");

  if (!swallow) {
    throw results[1].reason;
  }

  return results[0].value;
}

function fixture(options = {}) {
  const state = {
    connections: 0,
    transactions: 0,
    queries: [],
    committed: false,
    rolledBack: false
  };

  const responses = [
    [{ id: 1 }],
    [committed()],
    [audit()]
  ];

  const tx = {
    async execute(query) {
      const index = state.queries.length;

      state.queries.push(query);

      assert.match(query.text.trim(), /^SELECT\b/);
      if (
        /FROM skipper_campaign_authority_bindings\s+WHERE authorityGeneration IN\s*\(/.test(
          query.text
        )
      ) {
        assert.match(query.text, /LIMIT 3\b/);
      } else {
        assert.match(query.text, /LIMIT 2\b/);
      }
      assert.match(query.text, /FOR UPDATE/);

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

      const rows =
        options.responses &&
        Object.hasOwn(options.responses, index)
          ? options.responses[index]
          : responses[index];

      return [rows, []];
    }
  };

  const db = {
    async transaction(run) {
      state.transactions++;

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
        state.rolledBack = true;
        throw error;
      }

      state.committed = true;

      if (options.afterCommit) {
        options.afterCommit();
      }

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

  cache.delete(
    "skipper-governance-reconciliation-service"
  );

  const {
    reconcileGovernanceRequest
  } = load(
    "skipper-governance-reconciliation-service"
  );

  return {
    state,
    run(
      admin = 1,
      input = reviewed,
      signal
    ) {
      return reconcileGovernanceRequest(
        admin,
        input,
        signal
      );
    }
  };
}

test("authenticated committed request verifies audit", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.status, "committed");
  assert.equal(result.auditVerified, true);
  assert.equal(result.auditId, auditId);
  assert.equal(result.requestId, requestId);
  assert.equal(result.adminUserId, 1);
  assert.equal(
    result.resultingAuthorityGeneration,
    resultingGeneration
  );

  assert.ok(Object.isFrozen(result));
  assert.equal(f.state.connections, 1);
  assert.equal(f.state.transactions, 1);
  assert.equal(f.state.queries.length, 3);
  assert.equal(f.state.committed, true);
  assert.equal(f.state.rolledBack, false);
});

test("reconciliation locks executive before journal and audit", async () => {
  const f = fixture();

  await f.run();

  const [admin, journal, historical] =
    f.state.queries;

  assert.match(admin.text, /FROM marketplace_users/);
  assert.match(admin.text, /isActive = 1/);
  assert.match(admin.text, /isApproved = 1/);
  assert.match(admin.text, /BINARY username/);

  assert.deepEqual(
    Array.from(admin.values),
    [1, "executive"]
  );

  assert.match(
    journal.text,
    /FROM skipper_governance_requests/
  );

  assert.deepEqual(
    Array.from(journal.values),
    [requestId, 1]
  );

  assert.match(
    historical.text,
    /FROM executive_agent_audit_logs/
  );

  assert.deepEqual(
    Array.from(historical.values),
    [auditId, 1]
  );
});

for (const [status, rows] of [
  ["missing", []],
  ["pending", [pending()]],
  ["rejected", [rejected()]]
]) {
  test(status + " never retrieves historical audit", async () => {
    const f = fixture({
      responses: { 1: rows }
    });

    const result = await f.run();

    assert.equal(result.status, status);
    assert.equal(result.auditVerified, false);
    assert.equal(f.state.queries.length, 2);
    assert.equal(f.state.committed, true);

    if (status !== "rejected") {
      assert.equal(result.terminal, false);
    }

    for (const field of [
      "execute",
      "retry",
      "executionEnabled",
      "authorityEligible",
      "reconciliationConfirmed"
    ]) {
      assert.equal(
        Object.hasOwn(result, field),
        false
      );
    }
  });
}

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

test("cross-account reconciliation denied before storage", async () => {
  const f = fixture();

  await assert.rejects(
    f.run(2, reviewed),
    /EXECUTIVE_AUTHORITY_REQUIRED/
  );

  assert.equal(f.state.connections, 0);
});

test("missing executive configuration prevents connection", async () => {
  const f = fixture({ username: " " });

  await assert.rejects(
    f.run(),
    /EXECUTIVE_IDENTITY_UNAVAILABLE/
  );

  assert.equal(f.state.connections, 0);
});

for (const [name, patch] of [
  ["request identity", { requestId: "invalid" }],
  ["workflow", { workflow: "unknown" }],
  ["action", { action: "unknown" }],
  ["confirmation", { humanConfirmed: false }],
  ["rationale", { rationale: "short" }],
  ["duration", { durationHours: 721 }],
  ["generation", {
    expectedAuthorityGeneration: "invalid"
  }]
]) {
  test("invalid reviewed " + name + " prevents connection", async () => {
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
  ["null row", [null]],
  ["array row", [[]]],
  ["boolean ID", [{ id: true }]],
  ["noncanonical ID", [{ id: "01" }]]
]) {
  test("executive evidence rejects " + name, async () => {
    const f = fixture({
      responses: { 0: rows }
    });

    await assert.rejects(
      f.run(),
      /EXECUTIVE_AUTHORITY_REQUIRED/
    );

    assert.equal(f.state.queries.length, 1);
    assert.equal(f.state.rolledBack, true);
    assert.equal(f.state.committed, false);
  });
}

test("canonical decimal executive identity is accepted", async () => {
  const f = fixture({
    responses: { 0: [{ id: "1" }] }
  });

  assert.equal(
    (await f.run()).auditVerified,
    true
  );
});

for (const [name, patch] of [
  ["request", { requestId: auditId }],
  ["administrator", { adminUserId: 2 }],
  ["workflow", { workflow: "incoming_reply" }],
  ["action", { action: "revoke" }],
  ["fingerprint", {
    requestFingerprint: "a".repeat(64)
  }],
  ["generation", {
    expectedAuthorityGeneration: previousGeneration
  }],
  ["status", { status: "unknown" }],
  ["timestamp", { createdAfter: 0 }],
  ["missing audit", { auditId: null }]
]) {
  test("journal substitution rejects " + name, async () => {
    const f = fixture({
      responses: {
        1: [{ ...committed(), ...patch }]
      }
    });

    await assert.rejects(
      f.run(),
      /INVALID_GOVERNANCE_RECONCILIATION_EVIDENCE/
    );

    assert.equal(f.state.queries.length, 2);
    assert.equal(f.state.rolledBack, true);
  });
}

for (const [name, rows] of [
  ["missing", []],
  ["duplicate", [audit(), audit()]],
  ["null row", [null]],
  ["incorrect identity", [{
    ...audit(), id: requestId
  }]],
  ["incorrect owner", [{
    ...audit(), adminUserId: 2
  }]],
  ["incorrect action", [{
    ...audit(), actionType: "skipper_authority_revoke"
  }]],
  ["invalid decision", [{
    ...audit(), inputJson: "{}"
  }]],
  ["invalid outcome", [{
    ...audit(), outputJson: "{}"
  }]],
  ["invalid timestamp", [{
    ...audit(), createdAfter: 0
  }]]
]) {
  test("historical retrieval rejects " + name, async () => {
    const f = fixture({
      responses: { 2: rows }
    });

    await assert.rejects(
      f.run(),
      /INVALID_HISTORICAL_GOVERNANCE_AUDIT/
    );

    assert.equal(f.state.queries.length, 3);
    assert.equal(f.state.rolledBack, true);
    assert.equal(f.state.committed, false);
  });
}

for (const stage of [0, 1, 2]) {
  test("malformed storage tuple at stage " + stage, async () => {
    const f = fixture({
      rawResponses: { [stage]: [null, []] }
    });

    await assert.rejects(
      f.run(),
      /INVALID_RECONCILIATION_STORAGE_RESPONSE/
    );

    assert.equal(f.state.queries.length, stage + 1);
    assert.equal(f.state.rolledBack, true);
  });

  test("storage failure at stage " + stage + " never retries", async () => {
    const f = fixture({ failAt: stage });

    await assert.rejects(
      f.run(),
      /SIMULATED_STORAGE_FAILURE/
    );

    assert.equal(f.state.connections, 1);
    assert.equal(f.state.transactions, 1);
    assert.equal(f.state.queries.length, stage + 1);
    assert.equal(f.state.rolledBack, true);
  });

  test("cancellation at stage " + stage + " denies evidence", async () => {
    const controller = new AbortController();

    const f = fixture({
      afterQuery(index) {
        if (index === stage) controller.abort();
      }
    });

    await assert.rejects(
      f.run(1, reviewed, controller.signal)
    );

    assert.equal(f.state.queries.length, stage + 1);
    assert.equal(f.state.rolledBack, true);
  });
}

test("pre-cancelled reconciliation never connects", async () => {
  const controller = new AbortController();

  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.run(1, reviewed, controller.signal)
  );

  assert.equal(f.state.connections, 0);
});

test("connection failure never opens transaction", async () => {
  const f = fixture({
    connectionFailure: true
  });

  await assert.rejects(
    f.run(),
    /SIMULATED_CONNECTION_FAILURE/
  );

  assert.equal(f.state.transactions, 0);
});

test("transaction failure returns no verified receipt", async () => {
  const f = fixture({
    commitFailure: true
  });

  await assert.rejects(
    f.run(),
    /SIMULATED_COMMIT_FAILURE/
  );

  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
});

test("lost transaction response never retries", async () => {
  const f = fixture({
    lostResponse: true
  });

  await assert.rejects(
    f.run(),
    /SIMULATED_LOST_RESPONSE/
  );

  assert.equal(f.state.committed, true);
  assert.equal(f.state.transactions, 1);
  assert.equal(f.state.connections, 1);
});

test("post-transaction cancellation prevents disclosure", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterCommit() {
      controller.abort();
    }
  });

  await assert.rejects(
    f.run(1, reviewed, controller.signal)
  );

  assert.equal(f.state.committed, true);
  assert.equal(f.state.queries.length, 3);
});

test("caller mutation cannot change captured decision", async () => {
  const input = { ...reviewed };

  const f = fixture({
    afterQuery(index) {
      if (index === 0) {
        input.adminUserId = 2;
        input.requestId = auditId;
        input.rationale = "Substituted executive decision.";
      }
    }
  });

  const result = await f.run(1, input);

  assert.equal(result.adminUserId, 1);
  assert.equal(result.requestId, requestId);
  assert.equal(result.auditVerified, true);
});

test("verified historical receipt grants no execution permission", async () => {
  const f = fixture();

  const result = await f.run();

  for (const field of [
    "execute",
    "retry",
    "executionEnabled",
    "authorityEligible",
    "authorized",
    "governanceCommitted"
  ]) {
    assert.equal(
      Object.hasOwn(result, field),
      false
    );
  }

  assert.equal(
    Reflect.set(result, "auditVerified", false),
    false
  );
});


for (const boundary of [
  "alterTransactionEvidence",
  "alterAdapterEvidence"
]) {
  for (const [name, alter] of [
    ["null evidence", () => null],
    ["undefined evidence", () => undefined],
    ["empty evidence", () => ({})],
    ["identical clone", result => ({ ...result })],
    ["frozen identical clone", result =>
      Object.freeze({ ...result })],
    ["substituted request", result => ({
      ...result, requestId: auditId
    })],
    ["substituted administrator", result => ({
      ...result, adminUserId: 2
    })],
    ["substituted fingerprint", result => ({
      ...result, requestFingerprint: "a".repeat(64)
    })],
    ["substituted workflow", result => ({
      ...result, workflow: "incoming_reply"
    })],
    ["substituted action", result => ({
      ...result, action: "revoke"
    })],
    ["substituted audit", result => ({
      ...result, auditId: requestId
    })],
    ["substituted generation", result => ({
      ...result,
      resultingAuthorityGeneration: previousGeneration
    })],
    ["substituted resolution", result => ({
      ...result, resolvedAfter: 0
    })],
    ["substituted audit timestamp", result => ({
      ...result, auditCreatedAfter: 0
    })],
    ["removed verification", result => ({
      ...result, auditVerified: false
    })],
    ["substituted status", result => ({
      ...result, status: "pending"
    })],
    ["injected execution permission", result => ({
      ...result, executionEnabled: true
    })]
  ]) {
    test(
      "post-transaction provenance rejects " +
      boundary + ": " + name,
      async () => {
        const f = fixture({
          [boundary]: alter
        });

        await assert.rejects(
          f.run(),
          /UNCONFIRMED_RECONCILIATION_OUTCOME/
        );

        assert.equal(f.state.connections, 1);
        assert.equal(f.state.transactions, 1);
        assert.equal(f.state.queries.length, 3);
        assert.equal(f.state.committed, true);
        assert.equal(f.state.rolledBack, false);
      }
    );
  }

  for (const [status, rows] of [
    ["missing", []],
    ["pending", [pending()]],
    ["rejected", [rejected()]]
  ]) {
    test(
      "post-transaction provenance rejects cloned " +
      status + " evidence at " + boundary,
      async () => {
        const f = fixture({
          responses: { 1: rows },
          [boundary]: result =>
            Object.freeze({ ...result })
        });

        await assert.rejects(
          f.run(),
          /UNCONFIRMED_RECONCILIATION_OUTCOME/
        );

        assert.equal(f.state.queries.length, 2);
        assert.equal(f.state.committed, true);
      }
    );
  }
}

test("fabricated receipt without transaction is denied", async () => {
  const valid = await fixture().run();

  const f = fixture({
    skipTransaction: true,
    fabricatedEvidence: valid
  });

  await assert.rejects(
    f.run(),
    /UNCONFIRMED_RECONCILIATION_OUTCOME/
  );

  assert.equal(f.state.connections, 1);
  assert.equal(f.state.transactions, 0);
  assert.equal(f.state.queries.length, 0);
});

test("previous invocation receipt cannot replace current evidence", async () => {
  const previous = await fixture().run();

  const f = fixture({
    alterAdapterEvidence() {
      return previous;
    }
  });

  await assert.rejects(
    f.run(),
    /UNCONFIRMED_RECONCILIATION_OUTCOME/
  );

  assert.equal(f.state.transactions, 1);
});

test("exact validated reference survives both boundaries", async () => {
  let captured;

  const f = fixture({
    alterTransactionEvidence(result) {
      captured = result;
      return result;
    },
    alterAdapterEvidence(result) {
      assert.equal(result, captured);
      return result;
    }
  });

  const result = await f.run();

  assert.equal(result, captured);
  assert.equal(result.auditVerified, true);
  assert.ok(Object.isFrozen(result));
});

test("validated evidence cannot acquire execution permission", async () => {
  const f = fixture({
    alterAdapterEvidence(result) {
      assert.equal(
        Reflect.set(result, "executionEnabled", true),
        false
      );

      assert.equal(
        Reflect.set(result, "auditVerified", false),
        false
      );

      return result;
    }
  });

  const result = await f.run();

  assert.equal(result.auditVerified, true);
  assert.equal(
    Object.hasOwn(result, "executionEnabled"),
    false
  );
});

for (const code of [
  "AUTHORITY_GENERATION_CONFLICT",
  "TIMEOUT",
  "STORAGE_FAILURE",
  "FABRICATED",
  "REJECTED",
  "CANCELLED",
  "EXECUTIVE_CANCELLED ",
  " EXECUTIVE_CANCELLED",
  "EXECUTIVE_CANCELLED\n",
  "executive_cancelled",
  "EXECUTIVE_CANCELLED_EXTRA",
  "",
  null,
  undefined,
  true,
  1,
  {}
]) {
  test(
    "authenticated reconciliation rejects unauthorized code: " +
      String(code),
    async () => {
      const f = fixture({
        responses: {
          1: [{
            ...pending(),
            status: "rejected",
            rejectionCode: code,
            resolvedAfter: 1700000005
          }]
        }
      });

      await assert.rejects(
        f.run(),
        /INVALID_GOVERNANCE_RECONCILIATION_EVIDENCE/
      );

      assert.equal(f.state.connections, 1);
      assert.equal(f.state.transactions, 1);
      assert.equal(f.state.queries.length, 2);
      assert.equal(f.state.committed, false);
      assert.equal(f.state.rolledBack, true);
    }
  );
}

test(
  "authenticated reconciliation accepts exact executive cancellation",
  async () => {
    const f = fixture({
      responses: {
        1: [{
          ...pending(),
          status: "rejected",
          rejectionCode: "EXECUTIVE_CANCELLED",
          resolvedAfter: 1700000005
        }]
      }
    });

    const result = await f.run();

    assert.equal(result.status, "rejected");
    assert.equal(result.terminal, true);
    assert.equal(result.auditVerified, false);

    assert.equal(
      result.rejectionCode,
      "EXECUTIVE_CANCELLED"
    );

    assert.equal(f.state.queries.length, 2);
    assert.equal(f.state.committed, true);
    assert.ok(Object.isFrozen(result));

    for (const field of [
      "executionEnabled",
      "governanceCommitted",
      "authorized",
      "retry",
      "auditId",
      "resultingAuthorityGeneration"
    ]) {
      assert.equal(Object.hasOwn(result, field), false);
    }
  }
);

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
            {
              message:
                "UNCONFIRMED_RECONCILIATION_OUTCOME"
            }
          );

          assert.equal(f.state.connections, 1);
          assert.equal(f.state.transactions, 1);
          assert.equal(f.state.queries.length, 3);

          const rolledBack =
            mode === "concurrent" ||
            (boundary === "Transaction" && !swallow);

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


function persistentCampaignFixture(consultation) {
  const input = {
    ...reviewed,
    durationHours: 72,
    campaignScope: {
      audience: "pending_accounts",
      durationHours: 72,
      replies: true,
      notify: true,
      ...(consultation === undefined ? {} : { specialistConsultation: consultation })
    }
  };

  const historical = audit(
    input,
    null,
    authority({
      expiresAfter: 1700000001 + 72 * 3600
    })
  );

  const decision = JSON.parse(historical.inputJson);

  decision.campaignScope = {
    ...input.campaignScope
  };

  decision.authorityKind = "campaign";
  decision.campaignRequestId = input.requestId;

  historical.inputJson = JSON.stringify(decision);

  const stored = {
    requestId: input.requestId,
    boundRequestId: input.requestId,
    requestFingerprint:
      createGovernanceFingerprint(input),
    fingerprintVersion: consultation === undefined ? 2 : 3,
    specialistConsultationEnabled: consultation === undefined ? null : consultation ? 1 : 0,
    adminUserId: 1,
    audience: "pending_accounts",
    durationHours: 72,
    repliesEnabled: 1,
    notificationsEnabled: 1,
    authorityGeneration: resultingGeneration
  };

  return {
    input,
    stored,
    historical,
    journal: committed(input)
  };
}

function persistentCampaignAdapter(
  campaign,
  rows = [campaign.stored],
  options = {}
) {
  return fixture({
    ...options,
    responses: {
      1: [campaign.journal],
      2: [campaign.historical],
      3: rows
    }
  });
}

function assertCampaignRollback(f) {
  assert.equal(f.state.connections, 1);
  assert.equal(f.state.transactions, 1);
  assert.equal(f.state.queries.length, 4);
  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
}

test("persistent campaign verifies exact stored permissions", async () => {
  const campaign = persistentCampaignFixture();
  const f = persistentCampaignAdapter(campaign);

  const result = await f.run(1, campaign.input);

  assert.equal(result.status, "committed");
  assert.equal(result.auditVerified, true);
  assert.equal(result.requestId, requestId);

  assert.equal(
    result.resultingAuthorityGeneration,
    resultingGeneration
  );

  assert.equal(f.state.queries.length, 4);
  assert.equal(f.state.committed, true);
  assert.equal(f.state.rolledBack, false);

  const query = f.state.queries[3];

  assert.match(
    query.text,
    /FROM skipper_campaign_scopes/
  );

  assert.match(
    query.text,
    /JOIN skipper_campaign_authority_bindings/
  );

  assert.deepEqual(
    Array.from(query.values),
    [requestId, resultingGeneration]
  );

  assert.ok(Object.isFrozen(result));

  for (const field of [
    "execute",
    "retry",
    "executionEnabled",
    "authorityEligible",
    "authorized"
  ]) {
    assert.equal(Object.hasOwn(result, field), false);
  }
});

for (const [field, value] of [
  ["requestId", auditId],
  ["boundRequestId", auditId],
  ["requestFingerprint", "0".repeat(64)],
  ["fingerprintVersion", 1],
  ["adminUserId", 2],
  ["audience", "future_enrollments"],
  ["durationHours", 73],
  ["repliesEnabled", 0],
  ["notificationsEnabled", 0],
  ["authorityGeneration", previousGeneration],
  ["fingerprintVersion", "02"],
  ["durationHours", "072"],
  ["repliesEnabled", true],
  ["notificationsEnabled", null]
]) {
  test(
    "persistent campaign rejects substituted " +
      field + "=" + String(value),
    async () => {
      const campaign = persistentCampaignFixture();

      const f = persistentCampaignAdapter(
        campaign,
        [{ ...campaign.stored, [field]: value }]
      );

      await assert.rejects(
        f.run(1, campaign.input),
        /CAMPAIGN_RECONCILIATION_MISMATCH/
      );

      assertCampaignRollback(f);
    }
  );
}

for (const [label, makeRows] of [
  ["missing", row => []],
  ["duplicate", row => [row, row]],
  ["null row", row => [null]],
  ["array row", row => [[]]]
]) {
  test(
    "persistent campaign rejects " + label,
    async () => {
      const campaign = persistentCampaignFixture();

      const f = persistentCampaignAdapter(
        campaign,
        makeRows(campaign.stored)
      );

      await assert.rejects(
        f.run(1, campaign.input),
        /CAMPAIGN_RECONCILIATION_UNAVAILABLE/
      );

      assertCampaignRollback(f);
    }
  );
}

test("persistent campaign accepts canonical decimal evidence", async () => {
  const campaign = persistentCampaignFixture();

  const f = persistentCampaignAdapter(
    campaign,
    [{
      ...campaign.stored,
      fingerprintVersion: "2",
      adminUserId: "1",
      durationHours: "72",
      repliesEnabled: "1",
      notificationsEnabled: "1"
    }]
  );

  const result = await f.run(1, campaign.input);

  assert.equal(result.auditVerified, true);
  assert.equal(f.state.queries.length, 4);
  assert.equal(f.state.committed, true);
});

test("persistent campaign rejects malformed storage tuple", async () => {
  const campaign = persistentCampaignFixture();

  const f = persistentCampaignAdapter(
    campaign,
    [campaign.stored],
    { rawResponses: { 3: [null, []] } }
  );

  await assert.rejects(
    f.run(1, campaign.input),
    /INVALID_RECONCILIATION_STORAGE_RESPONSE/
  );

  assertCampaignRollback(f);
});

test("persistent campaign storage failure never retries", async () => {
  const campaign = persistentCampaignFixture();

  const f = persistentCampaignAdapter(
    campaign,
    [campaign.stored],
    { failAt: 3 }
  );

  await assert.rejects(
    f.run(1, campaign.input),
    /SIMULATED_STORAGE_FAILURE/
  );

  assertCampaignRollback(f);
});

test("persistent campaign cancellation denies receipt", async () => {
  const campaign = persistentCampaignFixture();
  const controller = new AbortController();

  const f = persistentCampaignAdapter(
    campaign,
    [campaign.stored],
    {
      afterQuery(index) {
        if (index === 3) {
          controller.abort(
            new Error("CAMPAIGN_TEST_CANCELLED")
          );
        }
      }
    }
  );

  await assert.rejects(
    f.run(1, campaign.input, controller.signal),
    /CAMPAIGN_TEST_CANCELLED/
  );

  assertCampaignRollback(f);
});

test("caller cannot mutate nested campaign permissions", async () => {
  const campaign = persistentCampaignFixture();

  const f = persistentCampaignAdapter(
    campaign,
    [campaign.stored],
    {
      afterQuery(index) {
        if (index === 0) {
          campaign.input.campaignScope.audience =
            "future_enrollments";

          campaign.input.campaignScope.durationHours = 73;
          campaign.input.campaignScope.replies = false;
          campaign.input.campaignScope.notify = false;
        }
      }
    }
  );

  const result = await f.run(1, campaign.input);

  assert.equal(result.auditVerified, true);
  assert.equal(result.status, "committed");
  assert.equal(f.state.queries.length, 4);
  assert.equal(f.state.committed, true);
});

test("legacy reconciliation never queries campaign storage", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.auditVerified, true);
  assert.equal(f.state.queries.length, 3);

  assert.ok(
    f.state.queries.every(
      query => !query.text.includes("skipper_campaign_")
    )
  );
});


const lifecycleCampaignId =
  "55555555-5555-4555-8555-555555555555";

function persistentLifecycleFixture(
  action,
  classification = "campaign"
) {
  const input = {
    ...reviewed,
    action,
    expectedAuthorityGeneration: previousGeneration
  };

  delete input.durationHours;

  const previous = authority({
    authorityGeneration: previousGeneration,
    authorizedAfter: 1699999900,
    expiresAfter: 1700086300,
    suspendedAfter:
      action === "resume" ? 1699999990 : null
  });

  const current = {
    ...previous,
    authorityGeneration: resultingGeneration,
    suspendedAfter:
      action === "suspend" ? 1700000002 : null,
    revokedAfter:
      action === "revoke" ? 1700000002 : null
  };

  const historical = audit(input, previous, current);
  const decision = JSON.parse(historical.inputJson);

  if (classification !== "absent") {
    decision.authorityKind = classification;
  }

  if (classification === "campaign") {
    decision.campaignRequestId = lifecycleCampaignId;
  }

  historical.inputJson = JSON.stringify(decision);

  return {
    input,
    historical,
    journal: committed(input),
    bindings: [
      {
        authorityGeneration: previousGeneration,
        requestId: lifecycleCampaignId
      },
      {
        authorityGeneration: resultingGeneration,
        requestId: lifecycleCampaignId
      }
    ]
  };
}

function originalLifecycleGrantFixture(consultation) {
  const initialGeneration =
    "66666666-6666-4666-8666-666666666666";

  const originalAuditId =
    "77777777-7777-4777-8777-777777777777";

  const input = {
    ...reviewed,
    requestId: lifecycleCampaignId,
    action: "grant",
    expectedAuthorityGeneration: null,
    durationHours: 24,
    campaignScope: {
      audience: "pending_accounts",
      durationHours: 24,
      replies: true,
      notify: true,
      ...(consultation === undefined ? {} : { specialistConsultation: consultation })
    }
  };

  const journal = {
    ...committed(input),
    auditId: originalAuditId,
    resultingAuthorityGeneration: initialGeneration,
    createdAfter: 1699999899,
    resolvedAfter: 1699999902
  };

  const historical = audit(
    input,
    null,
    authority({
      authorityGeneration: initialGeneration,
      authorizedAfter: 1699999900,
      expiresAfter: 1700086300
    })
  );

  historical.id = originalAuditId;
  historical.createdAfter = 1699999901;

  const decision = JSON.parse(historical.inputJson);

  decision.campaignScope = input.campaignScope;
  decision.authorityKind = "campaign";
  decision.campaignRequestId = lifecycleCampaignId;

  historical.inputJson = JSON.stringify(decision);

  const permissions = {
    requestId: lifecycleCampaignId,
    boundRequestId: lifecycleCampaignId,
    requestFingerprint: journal.requestFingerprint,
    fingerprintVersion: consultation === undefined ? 2 : 3,
    specialistConsultationEnabled: consultation === undefined ? null : consultation ? 1 : 0,
    adminUserId: input.adminUserId,
    audience: input.campaignScope.audience,
    durationHours: input.durationHours,
    repliesEnabled: 1,
    notificationsEnabled: 1,
    authorityGeneration: initialGeneration
  };

  return {
    input,
    journal,
    historical,
    permissions
  };
}

function persistentLifecycleAdapter(
  lifecycle,
  rows = lifecycle.bindings,
  options = {}
) {
  const original = originalLifecycleGrantFixture();

  return fixture({
    ...options,
    responses: {
      1: [lifecycle.journal],
      2: [lifecycle.historical],
      3: rows,
      4: [original.journal],
      5: [original.historical],
      6: [original.permissions],
      ...options.responses
    }
  });
}

for (const action of ["suspend", "resume", "revoke"]) {
  test(action + " verifies original grant and lifecycle continuity", async () => {
    const lifecycle = persistentLifecycleFixture(action);
    const f = persistentLifecycleAdapter(lifecycle);

    const receipt = await f.run(1, lifecycle.input);

    assert.equal(receipt.status, "committed");
    assert.equal(receipt.auditVerified, true);
    assert.equal(receipt.terminal, true);
    assert.equal(receipt.requestId, lifecycle.input.requestId);
    assert.equal(receipt.action, lifecycle.input.action);
    assert.equal(receipt.resultingAuthorityGeneration, resultingGeneration);
    assert.equal(Object.isFrozen(receipt), true);

    for (const field of ["execute", "retry", "executionEnabled", "authorized"]) {
      assert.equal(Object.hasOwn(receipt, field), false);
    }

    assert.equal(f.state.connections, 1);
    assert.equal(f.state.transactions, 1);
    assert.equal(f.state.queries.length, 7);
    assert.equal(f.state.committed, true);
    assert.equal(f.state.rolledBack, false);

    const query = f.state.queries[3];

    assert.match(
      query.text,
      /FROM skipper_campaign_authority_bindings/
    );

    assert.deepEqual(
      Array.from(query.values),
      [previousGeneration, resultingGeneration]
    );
  });

  for (const classification of ["legacy", "absent"]) {
    test(
      action + " rejects disguised campaign: " + classification,
      async () => {
        const lifecycle = persistentLifecycleFixture(
          action,
          classification
        );

        const f = persistentLifecycleAdapter(lifecycle);

        await assert.rejects(
          f.run(1, lifecycle.input),
          /CAMPAIGN_CLASSIFICATION_MISMATCH/
        );

        assertCampaignRollback(f);
      }
    );

    test(
      action + " verifies genuine legacy: " + classification,
      async () => {
        const lifecycle = persistentLifecycleFixture(
          action,
          classification
        );

        const f = persistentLifecycleAdapter(lifecycle, []);

        const result = await f.run(1, lifecycle.input);

        assert.equal(result.auditVerified, true);
        assert.equal(result.status, "committed");
        assert.equal(f.state.queries.length, 4);
        assert.equal(f.state.committed, true);
      }
    );
  }
}

for (const [label, makeRows, error] of [
  [
    "missing both bindings",
    rows => [],
    "CAMPAIGN_LIFECYCLE_BINDINGS_UNAVAILABLE"
  ],
  [
    "missing previous binding",
    rows => [rows[1]],
    "CAMPAIGN_LIFECYCLE_BINDINGS_UNAVAILABLE"
  ],
  [
    "missing resulting binding",
    rows => [rows[0]],
    "CAMPAIGN_LIFECYCLE_BINDINGS_UNAVAILABLE"
  ],
  [
    "excess bindings",
    rows => [...rows, rows[0]],
    "CAMPAIGN_LIFECYCLE_BINDINGS_UNAVAILABLE"
  ],
  [
    "duplicate generation",
    rows => [rows[0], rows[0]],
    "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
  ],
  [
    "substituted campaign identity",
    rows => [rows[0], {
      ...rows[1],
      requestId: auditId
    }],
    "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
  ],
  [
    "substituted generation",
    rows => [rows[0], {
      ...rows[1],
      authorityGeneration: auditId
    }],
    "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
  ],
  [
    "null binding",
    rows => [rows[0], null],
    "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
  ],
  [
    "array binding",
    rows => [rows[0], []],
    "CAMPAIGN_LIFECYCLE_BINDINGS_MISMATCH"
  ]
]) {
  test("persistent lifecycle rejects " + label, async () => {
    const lifecycle = persistentLifecycleFixture("suspend");

    const f = persistentLifecycleAdapter(
      lifecycle,
      makeRows(lifecycle.bindings)
    );

    await assert.rejects(
      f.run(1, lifecycle.input),
      new RegExp(error)
    );

    assertCampaignRollback(f);
  });
}

test("lifecycle binding order cannot alter campaign identity", async () => {
  const lifecycle = persistentLifecycleFixture("resume");

  const f = persistentLifecycleAdapter(
    lifecycle,
    [...lifecycle.bindings].reverse()
  );

  const receipt = await f.run(1, lifecycle.input);

  assert.equal(receipt.status, "committed");
  assert.equal(receipt.auditVerified, true);
  assert.equal(receipt.terminal, true);
  assert.equal(receipt.requestId, lifecycle.input.requestId);
  assert.equal(receipt.action, lifecycle.input.action);
  assert.equal(receipt.resultingAuthorityGeneration, resultingGeneration);
  assert.equal(Object.isFrozen(receipt), true);

  for (const field of ["execute", "retry", "executionEnabled", "authorized"]) {
    assert.equal(Object.hasOwn(receipt, field), false);
  }

  assert.equal(f.state.connections, 1);
  assert.equal(f.state.transactions, 1);
  assert.equal(f.state.queries.length, 7);
  assert.equal(f.state.committed, true);
  assert.equal(f.state.rolledBack, false);
});

test("lifecycle storage failure never retries", async () => {
  const lifecycle = persistentLifecycleFixture("suspend");

  const f = persistentLifecycleAdapter(
    lifecycle,
    lifecycle.bindings,
    { failAt: 3 }
  );

  await assert.rejects(
    f.run(1, lifecycle.input),
    /SIMULATED_STORAGE_FAILURE/
  );

  assertCampaignRollback(f);
});

test("lifecycle cancellation prevents reconciliation", async () => {
  const lifecycle = persistentLifecycleFixture("revoke");
  const controller = new AbortController();

  const f = persistentLifecycleAdapter(
    lifecycle,
    lifecycle.bindings,
    {
      afterQuery(index) {
        if (index === 3) {
          controller.abort(
            new Error("LIFECYCLE_TEST_CANCELLED")
          );
        }
      }
    }
  );

  await assert.rejects(
    f.run(1, lifecycle.input, controller.signal),
    /LIFECYCLE_TEST_CANCELLED/
  );

  assertCampaignRollback(f);
});


function assertOriginalGrantRollback(f, queries) {
  assert.equal(f.state.connections, 1);
  assert.equal(f.state.transactions, 1);
  assert.equal(f.state.queries.length, queries);
  assert.equal(f.state.committed, false);
  assert.equal(f.state.rolledBack, true);
}

for (const [stage, name, field, error] of [
  [4, "journal", "journal",
    "CAMPAIGN_ORIGINAL_GRANT_UNAVAILABLE"],
  [5, "audit", "historical",
    "CAMPAIGN_ORIGINAL_AUDIT_UNAVAILABLE"],
  [6, "permissions", "permissions",
    "CAMPAIGN_ORIGINAL_PERMISSIONS_UNAVAILABLE"]
]) {
  for (const [label, makeRows] of [
    ["missing", row => []],
    ["duplicate", row => [row, row]],
    ["null", row => [null]],
    ["array", row => [[]]]
  ]) {
    test(
      "original " + name + " rejects " + label,
      async () => {
        const lifecycle =
          persistentLifecycleFixture("suspend");

        const original =
          originalLifecycleGrantFixture();

        const f = persistentLifecycleAdapter(
          lifecycle,
          lifecycle.bindings,
          {
            responses: {
              [stage]: makeRows(original[field])
            }
          }
        );

        await assert.rejects(
          f.run(1, lifecycle.input),
          new RegExp(error)
        );

        assertOriginalGrantRollback(f, stage + 1);
      }
    );
  }
}

for (const [field, value] of [
  ["requestId", auditId],
  ["workflow", "incoming_reply"],
  ["action", "resume"],
  ["status", "pending"],
  ["status", "rejected"]
]) {
  test(
    "original grant rejects substituted " +
      field + "=" + value,
    async () => {
      const lifecycle =
        persistentLifecycleFixture("suspend");

      const original =
        originalLifecycleGrantFixture();

      const f = persistentLifecycleAdapter(
        lifecycle,
        lifecycle.bindings,
        {
          responses: {
            4: [{
              ...original.journal,
              [field]: value
            }]
          }
        }
      );

      await assert.rejects(
        f.run(1, lifecycle.input),
        /CAMPAIGN_ORIGINAL_GRANT_MISMATCH/
      );

      assertOriginalGrantRollback(f, 5);
    }
  );
}

for (const [field, value] of [
  ["requestId", auditId],
  ["boundRequestId", auditId],
  ["requestFingerprint", "0".repeat(64)],
  ["fingerprintVersion", 1],
  ["fingerprintVersion", "02"],
  ["adminUserId", 2],
  ["audience", "future_enrollments"],
  ["durationHours", 72],
  ["durationHours", "024"],
  ["repliesEnabled", 0],
  ["repliesEnabled", true],
  ["notificationsEnabled", 0],
  ["notificationsEnabled", null],
  ["authorityGeneration", previousGeneration]
]) {
  test(
    "original permissions reject substituted " +
      field + "=" + String(value),
    async () => {
      const lifecycle =
        persistentLifecycleFixture("resume");

      const original =
        originalLifecycleGrantFixture();

      const f = persistentLifecycleAdapter(
        lifecycle,
        lifecycle.bindings,
        {
          responses: {
            6: [{
              ...original.permissions,
              [field]: value
            }]
          }
        }
      );

      await assert.rejects(
        f.run(1, lifecycle.input),
        /CAMPAIGN_ORIGINAL_PERMISSIONS_MISMATCH/
      );

      assertOriginalGrantRollback(f, 7);
    }
  );
}

for (const [field, value] of [
  ["audience", "future_enrollments"],
  ["replies", false],
  ["notify", false]
]) {
  test(
    "original fingerprint rejects altered " + field,
    async () => {
      const lifecycle =
        persistentLifecycleFixture("revoke");

      const original =
        originalLifecycleGrantFixture();

      const decision = JSON.parse(
        original.historical.inputJson
      );

      decision.campaignScope[field] = value;

      original.historical.inputJson =
        JSON.stringify(decision);

      const f = persistentLifecycleAdapter(
        lifecycle,
        lifecycle.bindings,
        {
          responses: {
            5: [original.historical]
          }
        }
      );

      await assert.rejects(
        f.run(1, lifecycle.input),
        /INVALID_GOVERNANCE_RECONCILIATION_EVIDENCE/
      );

      assertOriginalGrantRollback(f, 6);
    }
  );
}

test("original authority rejects shifted campaign window", async () => {
  const lifecycle =
    persistentLifecycleFixture("suspend");

  const original =
    originalLifecycleGrantFixture();

  const outcome = JSON.parse(
    original.historical.outputJson
  );

  outcome.current.authorizedAfter -= 1;
  outcome.current.expiresAfter -= 1;

  original.historical.outputJson =
    JSON.stringify(outcome);

  const f = persistentLifecycleAdapter(
    lifecycle,
    lifecycle.bindings,
    {
      responses: {
        5: [original.historical]
      }
    }
  );

  await assert.rejects(
    f.run(1, lifecycle.input),
    /CAMPAIGN_ORIGINAL_AUTHORITY_MISMATCH/
  );

  assertOriginalGrantRollback(f, 7);
});

for (const stage of [4, 5, 6]) {
  test(
    "original grant storage failure never retries: " +
      stage,
    async () => {
      const lifecycle =
        persistentLifecycleFixture("suspend");

      const f = persistentLifecycleAdapter(
        lifecycle,
        lifecycle.bindings,
        { failAt: stage }
      );

      await assert.rejects(
        f.run(1, lifecycle.input),
        /SIMULATED_STORAGE_FAILURE/
      );

      assertOriginalGrantRollback(f, stage + 1);
    }
  );

  test(
    "original grant cancellation denies receipt: " +
      stage,
    async () => {
      const lifecycle =
        persistentLifecycleFixture("resume");

      const controller = new AbortController();

      const f = persistentLifecycleAdapter(
        lifecycle,
        lifecycle.bindings,
        {
          afterQuery(index) {
            if (index === stage) {
              controller.abort(
                new Error("ORIGINAL_GRANT_CANCELLED")
              );
            }
          }
        }
      );

      await assert.rejects(
        f.run(
          1,
          lifecycle.input,
          controller.signal
        ),
        /ORIGINAL_GRANT_CANCELLED/
      );

      assertOriginalGrantRollback(f, stage + 1);
    }
  );
}

for (const consultation of [true, false]) {
  test("V3 reconciliation verifies explicit specialist consultation: " + consultation, async () => {
    const campaign = persistentCampaignFixture(consultation);
    const f = persistentCampaignAdapter(campaign);
    const result = await f.run(1, campaign.input);
    assert.equal(result.auditVerified, true);
    assert.equal(f.state.committed, true);

    const wrong = persistentCampaignAdapter(campaign, [{
      ...campaign.stored, specialistConsultationEnabled: consultation ? 0 : 1
    }]);
    await assert.rejects(wrong.run(1, campaign.input), /CAMPAIGN_RECONCILIATION_MISMATCH/);
    assertCampaignRollback(wrong);
  });
}

test("V2 reconciliation refuses persisted consultation bit", async () => {
  const campaign = persistentCampaignFixture();
  const f = persistentCampaignAdapter(campaign, [{ ...campaign.stored, specialistConsultationEnabled: 1 }]);
  await assert.rejects(f.run(1, campaign.input), /CAMPAIGN_RECONCILIATION_MISMATCH/);
  assertCampaignRollback(f);
});

for (const action of ["suspend", "resume", "revoke"]) {
  test("V3 original grant reconciles across campaign lifecycle: " + action, async () => {
    const lifecycle = persistentLifecycleFixture(action);
    const original = originalLifecycleGrantFixture(true);
    const f = persistentLifecycleAdapter(lifecycle, lifecycle.bindings, {
      responses: {
        4: [original.journal], 5: [original.historical], 6: [original.permissions]
      }
    });
    const receipt = await f.run(1, lifecycle.input);
    assert.equal(receipt.auditVerified, true);
    assert.equal(receipt.action, action);
    assert.equal(f.state.committed, true);
  });
}
