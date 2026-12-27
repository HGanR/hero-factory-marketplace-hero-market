const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

const SOURCE =
  "src/lib/executive-agent/" +
  "skipper-campaign-incoming-scan-reconciliation.ts";

const RUN =
  "11111111-1111-4111-8111-111111111111";

const OTHER_RUN =
  "22222222-2222-4222-8222-222222222222";

const source =
  fs.readFileSync(SOURCE, "utf8");

const compiled = ts.transpileModule(
  source,
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(
    object, key
  );
}

function owner(overrides = {}) {
  return {
    lockId: "skipper-commercial",
    ownerId: RUN,
    ...overrides,
  };
}

function harness(options = {}) {
  const queries = [];
  const controller = new AbortController();

  const module = { exports: {} };

  const load = new Function(
    "require",
    "module",
    "exports",
    "process",
    compiled
  );

  load(
    name => {
      if (name === "server-only") return {};

      if (name === "drizzle-orm") {
        return {
          sql(strings, ...values) {
            return {
              text: strings.join("?"),
              values,
            };
          },
        };
      }

      throw new Error(
        "Unexpected runtime import: " + name
      );
    },
    module,
    module.exports,
    {
      env: options.env || {},
    }
  );

  const transaction = {
    async execute(query) {
      queries.push(query);

      const index = queries.length;

      if (options.cancelAt === index) {
        controller.abort();
      }

      if (options.failAt === index) {
        throw new Error(
          "Simulated database failure"
        );
      }

      if (index === 1) {
        return has(options, "ownerResult")
          ? options.ownerResult
          : [[owner()]];
      }

      if (index === 2) {
        return has(options, "unresolvedResult")
          ? options.unresolvedResult
          : [[]];
      }

      if (index === 3) {
        return has(options, "readyResult")
          ? options.readyResult
          : [[]];
      }

      throw new Error(
        "Unexpected database operation"
      );
    },
  };

  return {
    queries,
    controller,

    run(runId = RUN) {
      return module.exports
        .inspectLockedSkipperCampaignIncomingScanReconciliation(
          transaction,
          runId,
          controller.signal
        );
    },
  };
}

function assertRestricted(receipt) {
  for (const key of [
    "mailboxReadAuthorized",
    "persistenceAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "recoveryAuthorized",
    "ownershipReleaseAllowed",
    "automaticRetryAllowed",
    "commitConfirmed",
  ]) {
    assert.equal(
      receipt[key],
      false,
      key
    );
  }
}

test("clear checkpoint evidence is recognized", async () => {
  const h = harness();
  const result = await h.run();

  assert.equal(result.runId, RUN);
  assert.equal(result.ownershipVerified, true);
  assert.equal(
    result.schedulerLockedInTransaction,
    true
  );
  assert.equal(
    result.unresolvedScansPresent,
    false
  );
  assert.equal(
    result.currentRunReadyPresent,
    false
  );
  assert.equal(
    result.reconciliationEvidenceOnly,
    true
  );

  assert.ok(Object.isFrozen(result));

  assertRestricted(result);

  assert.equal(h.queries.length, 3);
});

test("unresolved scans retain protection", async () => {
  const result = await harness({
    unresolvedResult: [[{ blocked: 1 }]],
  }).run();

  assert.equal(
    result.unresolvedScansPresent,
    true
  );

  assert.equal(
    result.currentRunReadyPresent,
    false
  );

  assertRestricted(result);
});

test("ready checkpoint distinguished from unresolved work", async () => {
  const result = await harness({
    readyResult: [[{ blocked: 1 }]],
  }).run();

  assert.equal(
    result.unresolvedScansPresent,
    false
  );

  assert.equal(
    result.currentRunReadyPresent,
    true
  );

  assertRestricted(result);
});

test("global unresolved and current ready evidence coexist", async () => {
  const result = await harness({
    unresolvedResult: [[{ blocked: 1 }]],
    readyResult: [[{ blocked: 1 }]],
  }).run();

  assert.equal(
    result.unresolvedScansPresent,
    true
  );

  assert.equal(
    result.currentRunReadyPresent,
    true
  );

  assertRestricted(result);
});

test("canonical numeric database strings accepted", async () => {
  const result = await harness({
    unresolvedResult: [[{ blocked: "1" }]],
    readyResult: [[{ blocked: "1" }]],
  }).run();

  assert.equal(
    result.unresolvedScansPresent,
    true
  );

  assert.equal(
    result.currentRunReadyPresent,
    true
  );
});

test("disabled campaign flags cannot bypass protection", async () => {
  const result = await harness({
    env: {
      SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED:
        "false",
      SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED:
        "false",
      SKIPPER_CORRESPONDENCE_SYNC_ENABLED:
        "false",
    },

    unresolvedResult: [[{ blocked: 1 }]],
  }).run();

  assert.equal(
    result.unresolvedScansPresent,
    true
  );

  assertRestricted(result);
});

test("scheduler ownership is locked before checkpoint inspection", async () => {
  const h = harness();

  await h.run();

  assert.match(
    h.queries[0].text,
    /FROM skipper_commercial_scheduler_lock/
  );

  assert.match(
    h.queries[1].text,
    /FROM skipper_campaign_incoming_scan_checkpoints/
  );

  assert.match(
    h.queries[2].text,
    /FROM skipper_campaign_incoming_scan_checkpoints/
  );

  for (const query of h.queries) {
    assert.match(query.text, /FOR UPDATE/);
  }

  assert.deepEqual(
    h.queries[0].values,
    [RUN]
  );

  assert.deepEqual(
    h.queries[1].values,
    []
  );

  assert.deepEqual(
    h.queries[2].values,
    [RUN]
  );
});

test("global reconciliation is not scoped to one campaign", async () => {
  const h = harness();

  await h.run();

  const query = h.queries[1];

  assert.deepEqual(query.values, []);

  assert.doesNotMatch(
    query.text,
    /campaignRequestId\s*=/
  );

  assert.doesNotMatch(
    query.text,
    /authorityGeneration\s*=/
  );

  assert.doesNotMatch(
    query.text,
    /lastRunId\s*=/
  );
});

for (const value of [
  null,
  "",
  "invalid",
  42,
  true,
  {},
  [],
  RUN.toUpperCase().replace(/1/g, "A"),
  "11111111-1111-1111-1111-111111111111",
  RUN + " ",
]) {
  test("invalid run rejected: " + JSON.stringify(value), async () => {
    const h = harness();

    await assert.rejects(
      () => h.run(value)
    );

    assert.equal(h.queries.length, 0);
  });
}

for (const [label, result] of [
  ["missing owner", [[]]],
  ["duplicate owners", [[owner(), owner()]]],
  ["wrong owner", [[owner({ ownerId: OTHER_RUN })]]],
  ["wrong lock", [[owner({ lockId: "other" })]]],
  ["null owner", [[null]]],
  ["numeric owner", [[42]]],
  ["array owner", [[[]]]],
  ["missing owner field", [[{ lockId: "skipper-commercial" }]]],
  ["unexpected owner field", [[owner({ extra: true })]]],
  ["malformed response", {}],
  ["null response", null],
  ["undefined response", undefined],
  ["null rows", [null]],
  ["nonarray rows", [{}]],
]) {
  test("reject invalid ownership: " + label, async () => {
    const h = harness({
      ownerResult: result,
    });

    await assert.rejects(() => h.run());

    assert.equal(h.queries.length, 1);
  });
}

test("owner accessors are never evaluated", async () => {
  let evaluated = false;

  const record = owner();

  Object.defineProperty(
    record,
    "ownerId",
    {
      enumerable: true,
      get() {
        evaluated = true;
        return RUN;
      },
    }
  );

  const h = harness({
    ownerResult: [[record]],
  });

  await assert.rejects(() => h.run());

  assert.equal(evaluated, false);
  assert.equal(h.queries.length, 1);
});

const invalidResults = [
  ["undefined", undefined],
  ["null", null],
  ["nonarray", {}],
  ["null rows", [null]],
  ["nonarray rows", [{}]],
  ["duplicate rows", [[{ blocked: 1 }, { blocked: 1 }]]],
  ["null row", [[null]]],
  ["scalar row", [[1]]],
  ["array row", [[[]]]],
  ["missing marker", [[{}]]],
  ["extra field", [[{ blocked: 1, extra: true }]]],
  ["zero", [[{ blocked: 0 }]]],
  ["negative", [[{ blocked: -1 }]]],
  ["two", [[{ blocked: 2 }]]],
  ["fraction", [[{ blocked: 1.5 }]]],
  ["boolean", [[{ blocked: true }]]],
  ["false", [[{ blocked: false }]]],
  ["noncanonical string", [[{ blocked: "01" }]]],
  ["decimal string", [[{ blocked: "1.0" }]]],
  ["whitespace string", [[{ blocked: " 1" }]]],
  ["NaN", [[{ blocked: NaN }]]],
  ["Infinity", [[{ blocked: Infinity }]]],
  ["missing value", [[{ blocked: undefined }]]],
];

for (const [label, result] of invalidResults) {
  test("invalid unresolved evidence: " + label, async () => {
    const h = harness({
      unresolvedResult: result,
    });

    await assert.rejects(() => h.run());

    assert.equal(h.queries.length, 2);
  });

  test("invalid ready evidence: " + label, async () => {
    const h = harness({
      readyResult: result,
    });

    await assert.rejects(() => h.run());

    assert.equal(h.queries.length, 3);
  });
}

for (const key of [
  "unresolvedResult",
  "readyResult",
]) {
  test("checkpoint accessor is not evaluated: " + key, async () => {
    let evaluated = false;

    const record = {};

    Object.defineProperty(
      record,
      "blocked",
      {
        enumerable: true,
        get() {
          evaluated = true;
          return 1;
        },
      }
    );

    const h = harness({
      [key]: [[record]],
    });

    await assert.rejects(() => h.run());

    assert.equal(evaluated, false);
  });
}

test("pre-cancellation prevents storage operations", async () => {
  const h = harness();

  h.controller.abort();

  await assert.rejects(() => h.run());

  assert.equal(h.queries.length, 0);
});

for (const index of [1, 2, 3]) {
  test("cancellation after operation " + index, async () => {
    const h = harness({
      cancelAt: index,
    });

    await assert.rejects(() => h.run());

    assert.equal(
      h.queries.length,
      index
    );
  });

  test("database failure at operation " + index, async () => {
    const h = harness({
      failAt: index,
    });

    await assert.rejects(() => h.run());

    assert.equal(
      h.queries.length,
      index
    );
  });
}

test("missing checkpoint schema cannot authorize release", async () => {
  const h = harness({
    failAt: 2,

    env: {
      SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED:
        "false",
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.queries.length, 2);
});

for (const [label, pattern] of [
  ["historical unresolved states",
    /scanState IN \('running', 'review'\)/],
  ["unknown states",
    /scanState NOT IN/],
  ["active run retention",
    /activeRunId IS NOT NULL/],
  ["attempt reservation retention",
    /attemptReservationId IS NOT NULL/],
  ["attempt thread retention",
    /attemptThreadId IS NOT NULL/],
  ["unconfirmed content",
    /contentNotConfirmedCount <> 0/],
  ["missing completion timestamp",
    /scanCompletedAt IS NULL/],
  ["partial conversation",
    /continuationReservationId IS NOT NULL/],
  ["partial provider message",
    /afterProviderMessageId IS NOT NULL/],
]) {
  test("global hold SQL contract: " + label, async () => {
    const h = harness();

    await h.run();

    assert.match(
      h.queries[1].text,
      pattern
    );
  });
}

test("ready detection is tied to the current scheduler run", async () => {
  const h = harness();

  await h.run();

  assert.deepEqual(
    h.queries[2].values,
    [RUN]
  );

  assert.match(
    h.queries[2].text,
    /BINARY lastRunId = BINARY \?/
  );

  assert.match(
    h.queries[2].text,
    /scanState = 'ready'/
  );
});

test("all evidence queries remain read-only", async () => {
  const h = harness();

  await h.run();

  for (const query of h.queries) {
    assert.match(
      query.text,
      /^\s*SELECT\b/i
    );

    assert.doesNotMatch(
      query.text,
      /\b(?:INSERT INTO|DELETE FROM|UPDATE skipper_|REPLACE INTO)\b/i
    );
  }
});

test("guard has no independent connection or provider execution", () => {
  assert.doesNotMatch(
    source,
    /\bwithSkipperCommercialDb\s*\(/
  );

  assert.doesNotMatch(
    source,
    /\bfetch\s*\(/
  );

  assert.doesNotMatch(
    source,
    /process\.env/
  );
});
