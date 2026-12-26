const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const runId =
  "55555555-5555-4555-8555-555555555555";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const owner = Object.freeze({
  lockId: "skipper-commercial",
  ownerId: runId,
  acquiredAt: new Date("2026-01-01T00:00:00Z")
});

function execution(stage = "incoming_sync") {
  return {
    runId,
    status: "running",
    stage,
    startedAt: new Date("2026-01-01T00:00:00Z"),
    completedAt: null
  };
}

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-incoming-execution-fence.ts"
  ),
  "utf8"
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function fixture(options = {}) {
  const calls = [];

  const deps = {
    "server-only": {},

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
    },

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  const transaction = {
    async execute(query) {
      const index = calls.length;

      calls.push(query);

      if (options.errorAt === index) {
        throw new Error("Storage unavailable");
      }

      options.afterQuery?.(index);

      return [
        options.responses
          ? options.responses[index]
          : index === 0
            ? [owner]
            : [execution(options.stage)]
      ];
    }
  };

  return {
    calls,

    run(id = runId, stage = "incoming_sync", signal) {
      return module.exports
        .inspectLockedSkipperCampaignIncomingExecutionFence(
          transaction,
          id,
          stage,
          signal
        );
    }
  };
}

for (const stage of [
  "incoming_sync",
  "incoming_replies"
]) {
  test("exact incoming ownership: " + stage, async () => {
    const f = fixture({ stage });

    const receipt = await f.run(runId, stage);

    assert.ok(receipt);
    assert.equal(receipt.runId, runId);
    assert.equal(receipt.stage, stage);
    assert.equal(receipt.ownershipVerified, true);
    assert.equal(receipt.schedulerLockedInTransaction, true);
    assert.equal(Object.isFrozen(receipt), true);

    for (const field of [
      "incomingReadAuthorized",
      "replyAuthorized",
      "notificationAuthorized",
      "transmissionAuthorized",
      "recoveryAuthorized",
      "ownershipReleaseAllowed",
      "commitConfirmed"
    ]) {
      assert.equal(receipt[field], false);
    }

    assert.equal(f.calls.length, 2);
    assert.deepEqual(f.calls[0].values, [runId]);
    assert.deepEqual(f.calls[1].values, [runId, stage]);
  });
}

for (const value of [
  null, "", "invalid", 123, true,
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid incoming execution identity", async () => {
    const f = fixture();

    assert.equal(await f.run(value), null);
    assert.equal(f.calls.length, 0);
  });
}

for (const stage of [
  null, "", 123, "initializing",
  "registration_outreach",
  "finalizing",
  "INCOMING_SYNC",
  "incoming_sync\n"
]) {
  test("invalid incoming stage: " + String(stage), async () => {
    const f = fixture();

    assert.equal(await f.run(runId, stage), null);
    assert.equal(f.calls.length, 0);
  });
}

for (const rows of [
  undefined, null, {}, [],
  [null], [[]], [123],
  [owner, owner],
  [{ ...owner, lockId: "wrong-lock" }],
  [{ ...owner, ownerId: otherId }],
  [{ ...owner, ownerId: null }],
  [{ ...owner, acquiredAt: null }],
  [{ ...owner, acquiredAt: undefined }]
]) {
  test("invalid persistent scheduler evidence", async () => {
    const f = fixture({
      responses: [rows]
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 1);
  });
}

for (const rows of [
  undefined, null, {}, [],
  [null], [[]], [123],
  [execution(), execution()]
]) {
  test("invalid incoming execution journal result", async () => {
    const f = fixture({
      responses: [[owner], rows]
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 2);
  });
}

for (const patch of [
  { runId: otherId },
  { status: "completed" },
  { status: "deferred" },
  { status: "review" },
  { status: null },
  { stage: "registration_outreach" },
  { stage: "incoming_replies" },
  { stage: "initializing" },
  { startedAt: null },
  { startedAt: undefined },
  { completedAt: new Date() },
  { completedAt: undefined }
]) {
  test("incorrect execution evidence: " + JSON.stringify(patch), async () => {
    const f = fixture({
      responses: [
        [owner],
        [{ ...execution(), ...patch }]
      ]
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 2);
  });
}

test("registration stage cannot substitute incoming stage", async () => {
  const f = fixture({
    stage: "registration_outreach"
  });

  assert.equal(
    await f.run(runId, "incoming_replies"),
    null
  );
});

for (const index of [0, 1]) {
  test("database failure is not retried: " + index, async () => {
    const f = fixture({ errorAt: index });

    await assert.rejects(
      () => f.run(),
      /Storage unavailable/
    );

    assert.equal(f.calls.length, index + 1);
  });

  test("cancellation after locking read: " + index, async () => {
    const controller = new AbortController();

    const f = fixture({
      afterQuery(current) {
        if (current === index) {
          controller.abort();
        }
      }
    });

    await assert.rejects(
      () => f.run(
        runId,
        "incoming_sync",
        controller.signal
      )
    );

    assert.equal(f.calls.length, index + 1);
  });
}

test("pre-cancelled execution performs no query", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    () => f.run(
      runId,
      "incoming_sync",
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
});

test("scheduler is locked before incoming execution journal", async () => {
  const f = fixture();
  await f.run();

  assert.match(
    f.calls[0].text,
    /FROM skipper_commercial_scheduler_lock/
  );

  assert.match(
    f.calls[1].text,
    /FROM skipper_commercial_scheduler_runs/
  );

  for (const query of f.calls) {
    assert.match(query.text.trim(), /^SELECT\b/);
    assert.match(query.text, /LIMIT 2\s+FOR UPDATE/);

    assert.doesNotMatch(
      query.text,
      /\b(INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i
    );
  }
});

test("current ownership and exact stage are enforced in SQL", async () => {
  const f = fixture();
  await f.run();

  assert.match(
    f.calls[0].text,
    /BINARY ownerId = BINARY \?/
  );

  assert.match(
    f.calls[0].text,
    /acquiredAt <= UTC_TIMESTAMP\(\)/
  );

  assert.match(
    f.calls[1].text,
    /BINARY stage = BINARY \?/
  );

  assert.match(
    f.calls[1].text,
    /status = 'running'/
  );

  assert.match(
    f.calls[1].text,
    /startedAt <= UTC_TIMESTAMP\(\)/
  );

  assert.match(
    f.calls[1].text,
    /completedAt IS NULL/
  );
});

test("incoming fence has no independent execution capability", () => {
  assert.doesNotMatch(
    source,
    /fetch\(|withSkipperCommercialDb\(|INSERT INTO|UPDATE skipper_|DELETE FROM|finalizeSkipperCommercialExecution\(/
  );
});
