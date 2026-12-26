const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const { MySqlDialect } = require("drizzle-orm/mysql-core");

const dir = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

function loadModule(name, dependencies = {}) {
  const filename = path.join(dir, name + ".ts");

  const compiled = ts.transpileModule(
    fs.readFileSync(filename, "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        strict: true,
      },
    }
  ).outputText;

  const loaded = { exports: {} };

  function restrictedRequire(name) {
    if (name === "server-only") return {};

    if (
      name === "drizzle-orm" ||
      name === "node:crypto"
    ) return require(name);

    if (
      Object.prototype.hasOwnProperty.call(
        dependencies, name
      )
    ) return dependencies[name];

    throw new Error(
      "Unexpected dependency: " + name
    );
  }

  vm.runInThisContext(
    "(function(require,module,exports){" +
    compiled + "\n})",
    { filename }
  )(
    restrictedRequire,
    loaded,
    loaded.exports
  );

  return loaded.exports;
}

const generation = loadModule(
  "skipper-authority-generation"
);

const {
  inspectLockedSkipperCampaignExecutionFence: inspect,
} = loadModule(
  "skipper-campaign-execution-fence",
  {
    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration:
        generation.isSkipperAuthorityGeneration,
    },
  }
);

const RUN =
  "11111111-1111-4111-8111-111111111111";

const OTHER =
  "22222222-2222-4222-8222-222222222222";

function owner(overrides = {}) {
  return {
    lockId: "skipper-commercial",
    ownerId: RUN,
    acquiredAt: "2026-12-25 12:00:00",
    ...overrides,
  };
}

function run(overrides = {}) {
  return {
    runId: RUN,
    status: "running",
    stage: "registration_outreach",
    startedAt: "2026-12-25 12:00:00",
    completedAt: null,
    ...overrides,
  };
}

function transaction(
  responses = [[owner()], [run()]],
  options = {}
) {
  const calls = [];

  return {
    calls,

    async execute(query) {
      calls.push(query);

      const index = calls.length - 1;

      if (options.onExecute) {
        options.onExecute(index);
      }

      if (options.failAt === index) {
        throw new Error("DATABASE_FAILURE");
      }

      if (index >= responses.length) {
        throw new Error("UNEXPECTED_QUERY");
      }

      return [responses[index]];
    },
  };
}

test("verified execution returns exact restricted fence", async () => {
  const tx = transaction();

  const result = await inspect(tx, RUN);

  assert.deepEqual(result, {
    runId: RUN,
    stage: "registration_outreach",
    ownershipVerified: true,
    schedulerLockedInTransaction: true,
    transmissionAuthorized: false,
    recoveryAuthorized: false,
    ownershipReleaseAllowed: false,
    commitConfirmed: false,
  });

  assert.equal(Object.isFrozen(result), true);
  assert.equal(tx.calls.length, 2);
});

test("returned fence cannot be modified", async () => {
  const result = await inspect(transaction(), RUN);

  assert.equal(
    Reflect.set(result, "transmissionAuthorized", true),
    false
  );

  assert.equal(result.transmissionAuthorized, false);
});

for (const [label, value] of [
  ["undefined", undefined],
  ["null", null],
  ["empty", ""],
  ["number", 123],
  ["boolean", true],
  ["object", {}],
  ["array", [RUN]],
  ["uppercase", RUN.replace(/1/g, "A")],
  ["invalid version", RUN.replace("-4111-", "-3111-")],
  ["invalid variant", RUN.replace("-8111-", "-7111-")],
  ["leading space", " " + RUN],
  ["trailing space", RUN + " "],
  ["newline", RUN + "\n"],
  ["truncated", RUN.slice(0, -1)],
  ["oversized", RUN + RUN],
  ["invalid characters", "z".repeat(36)],
]) {
  test("invalid execution identity: " + label, async () => {
    const tx = transaction();

    assert.equal(await inspect(tx, value), null);
    assert.equal(tx.calls.length, 0);
  });
}

for (const [label, rows] of [
  ["no scheduler row", []],
  ["duplicate scheduler rows", [owner(), owner()]],
  ["null result", null],
  ["undefined result", undefined],
  ["object result", {}],
  ["null row", [null]],
  ["array row", [[]]],
  ["string row", ["invalid"]],
  ["wrong lock", [owner({ lockId: "other" })]],
  ["wrong owner", [owner({ ownerId: OTHER })]],
  ["unowned scheduler", [owner({ ownerId: null })]],
  ["missing owner", [owner({ ownerId: undefined })]],
  ["missing acquisition time", [
    owner({ acquiredAt: undefined })
  ]],
  ["null acquisition time", [
    owner({ acquiredAt: null })
  ]],
]) {
  test("reject scheduler evidence: " + label, async () => {
    const tx = transaction([rows]);

    assert.equal(await inspect(tx, RUN), null);
    assert.equal(tx.calls.length, 1);
  });
}

for (const [label, rows] of [
  ["missing execution journal", []],
  ["duplicate execution journals", [run(), run()]],
  ["null result", null],
  ["undefined result", undefined],
  ["object result", {}],
  ["null row", [null]],
  ["array row", [[]]],
  ["string row", ["invalid"]],
  ["wrong execution identity", [run({ runId: OTHER })]],
  ["completed execution", [run({ status: "completed" })]],
  ["deferred execution", [run({ status: "deferred" })]],
  ["review execution", [run({ status: "review" })]],
  ["unknown status", [run({ status: "unknown" })]],
  ["missing status", [run({ status: undefined })]],
  ["initializing stage", [run({ stage: "initializing" })]],
  ["incoming synchronization", [run({ stage: "incoming_sync" })]],
  ["incoming replies", [run({ stage: "incoming_replies" })]],
  ["finalizing stage", [run({ stage: "finalizing" })]],
  ["unknown stage", [run({ stage: "unknown" })]],
  ["missing stage", [run({ stage: undefined })]],
  ["missing start time", [run({ startedAt: undefined })]],
  ["null start time", [run({ startedAt: null })]],
  ["completed timestamp", [
    run({ completedAt: "2026-12-25 12:05:00" })
  ]],
  ["missing completed field", [
    run({ completedAt: undefined })
  ]],
]) {
  test("reject execution journal: " + label, async () => {
    const tx = transaction([[owner()], rows]);

    assert.equal(await inspect(tx, RUN), null);
    assert.equal(tx.calls.length, 2);
  });
}

test("pre-aborted operation performs no query", async () => {
  const controller = new AbortController();
  controller.abort();

  const tx = transaction();

  await assert.rejects(
    inspect(tx, RUN, controller.signal),
    { name: "AbortError" }
  );

  assert.equal(tx.calls.length, 0);
});

for (const index of [0, 1]) {
  test("abort during query " + index, async () => {
    const controller = new AbortController();

    const tx = transaction(
      [[owner()], [run()]],
      {
        onExecute(current) {
          if (current === index) controller.abort();
        },
      }
    );

    await assert.rejects(
      inspect(tx, RUN, controller.signal),
      { name: "AbortError" }
    );

    assert.equal(tx.calls.length, index + 1);
  });

  test("database failure is propagated without retry " + index, async () => {
    const tx = transaction(
      [[owner()], [run()]],
      { failAt: index }
    );

    await assert.rejects(
      inspect(tx, RUN),
      /DATABASE_FAILURE/
    );

    assert.equal(tx.calls.length, index + 1);
  });
}

test("scheduler row is locked before execution journal", async () => {
  const tx = transaction();

  await inspect(tx, RUN);

  const dialect = new MySqlDialect();

  const first = dialect.sqlToQuery(tx.calls[0]);
  const second = dialect.sqlToQuery(tx.calls[1]);

  assert.match(
    first.sql,
    /FROM skipper_commercial_scheduler_lock/
  );

  assert.match(
    second.sql,
    /FROM skipper_commercial_scheduler_runs/
  );

  assert.match(first.sql, /FOR UPDATE/);
  assert.match(second.sql, /FOR UPDATE/);

  assert.match(first.sql, /LIMIT 2/);
  assert.match(second.sql, /LIMIT 2/);

  assert.deepEqual(first.params, [
    "skipper-commercial"
  ]);

  assert.deepEqual(second.params, [RUN]);

  assert.equal(second.sql.includes(RUN), false);
});

test("execution query requires active registration stage", async () => {
  const tx = transaction();

  await inspect(tx, RUN);

  const dialect = new MySqlDialect();

  const query = dialect.sqlToQuery(
    tx.calls[1]
  ).sql;

  for (const predicate of [
    "AND status = 'running'",
    "AND stage = 'registration_outreach'",
    "AND startedAt IS NOT NULL",
    "AND startedAt <= UTC_TIMESTAMP()",
    "AND completedAt IS NULL",
  ]) {
    assert.ok(
      query.includes(predicate),
      predicate
    );
  }
});

test("queries contain no mutation or ownership release", async () => {
  const tx = transaction();

  await inspect(tx, RUN);

  const dialect = new MySqlDialect();

  for (const query of tx.calls) {
    const statement = dialect.sqlToQuery(query).sql;

    assert.match(statement.trim(), /^SELECT\b/);

    assert.doesNotMatch(
      statement,
      /\b(INSERT|DELETE|REPLACE|ALTER|DROP|TRUNCATE)\b/i
    );

    assert.doesNotMatch(
      statement,
      /\bUPDATE\s+skipper_/i
    );
  }
});

test("source contains no independent execution capability", () => {
  const source = fs.readFileSync(
    path.join(
      dir,
      "skipper-campaign-execution-fence.ts"
    ),
    "utf8"
  );

  for (const forbidden of [
    "withSkipperCommercialDb(",
    "fetch(",
    ".commit(",
    ".rollback(",
    "process.env",
    "reserveSkipperSend(",
    "finalizeSkipperCommercialExecution(",
    "acquireSkipperCommercialExecution(",
  ]) {
    assert.equal(
      source.includes(forbidden),
      false,
      forbidden
    );
  }
});
