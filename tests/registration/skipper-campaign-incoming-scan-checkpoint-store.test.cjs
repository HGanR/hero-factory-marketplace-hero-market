const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const DIR = "src/lib/executive-agent";

const REQUEST = "11111111-1111-4111-8111-111111111111";
const GENERATION = "22222222-2222-4222-8222-222222222222";
const OLD_SCAN = "33333333-3333-4333-8333-333333333333";
const OLD_RUN = "44444444-4444-4444-8444-444444444444";
const RUN = "55555555-5555-4555-8555-555555555555";
const NEW_SCAN = "66666666-6666-4666-8666-666666666666";

const MAILBOX = "skipper@example.test";
const AGENT = "isolated-agent";

const MAILBOX_KEY = crypto
  .createHash("sha256")
  .update(MAILBOX, "utf8")
  .digest("hex");

const NOW_US = 1800000000000000;
const NOW_MS = NOW_US / 1000;
const NOW_SECONDS = NOW_MS / 1000;

const RES_A = "skipper-" + "a".repeat(64);
const RES_B = "skipper-" + "b".repeat(64);

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_DISCOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_THREAD_PROCESSING_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED",
];

const DENIED = [
  "mailboxReadAuthorized",
  "persistenceAuthorized",
  "replyAuthorized",
  "notificationAuthorized",
  "transmissionAuthorized",
  "ownershipReleaseAllowed",
  "automaticRetryAllowed",
];

function compile(name) {
  const file = `${DIR}/${name}.ts`;

  const result = ts.transpileModule(
    fs.readFileSync(file, "utf8"),
    {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    }
  );

  assert.equal(
    (result.diagnostics || []).filter(
      d => d.category === ts.DiagnosticCategory.Error
    ).length,
    0
  );

  return {
    file,
    code: result.outputText,
  };
}

function load(compiled, dependencies = {}, globals = {}) {
  const module = { exports: {} };

  const execute = vm.runInThisContext(
    `(function(require, module, exports, process, Date) {
      ${compiled.code}
    })`,
    { filename: compiled.file }
  );

  execute(
    name => {
      if (name === "server-only") return {};

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies,
          name
        )
      ) {
        return dependencies[name];
      }

      throw new Error("Unexpected import: " + name);
    },
    module,
    module.exports,
    globals.process || { env: {} },
    globals.Date || Date
  );

  return module.exports;
}

const policy = load(
  compile("skipper-campaign-incoming-scan-checkpoint-policy")
);

const normalizer = load(
  compile("skipper-correspondence-identity")
);

const storeCode = compile(
  "skipper-campaign-incoming-scan-checkpoint-store"
);

function scope(overrides = {}) {
  return Object.freeze({
    status: "selected",
    campaignRunId: RUN,
    stage: "incoming_sync",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    initialAuthorityGeneration: GENERATION,
    authorizedBy: 7,
    authorizedAfter: NOW_SECONDS - 60,
    expiresAt: NOW_SECONDS + 3600,
    durationHours: 1,
    repliesEnabled: true,
    notificationsEnabled: true,
    scopeVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    commitConfirmed: false,
    ...overrides,
  });
}

function fence(overrides = {}) {
  return Object.freeze({
    runId: RUN,
    stage: "incoming_sync",
    ownershipVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    recoveryAuthorized: false,
    ownershipReleaseAllowed: false,
    commitConfirmed: false,
    ...overrides,
  });
}

function fresh(overrides = {}) {
  return {
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    scanId: NEW_SCAN,
    mailboxKey: MAILBOX_KEY,
    agentId: AGENT,
    authorizedBy: 7,
    scanState: "running",
    checkpointVersion: 1,
    lastRunId: RUN,
    activeRunId: RUN,
    conversationAfterReservationId: null,
    continuationReservationId: null,
    continuationThreadId: null,
    afterProviderMessageId: null,
    afterInternalDateMs: null,
    attemptReservationId: null,
    attemptThreadId: null,
    completedThreadCount: 0,
    examinedCount: 0,
    excludedCount: 0,
    contentNotConfirmedCount: 0,
    persistedCount: 0,
    outcomeCode: null,
    scanStartedAtUs: NOW_US,
    scanCompletedAtUs: null,
    updatedAtUs: NOW_US,
    ...overrides,
  };
}

function ready(overrides = {}) {
  return fresh({
    scanId: OLD_SCAN,
    scanState: "ready",
    checkpointVersion: 7,
    lastRunId: OLD_RUN,
    activeRunId: null,
    conversationAfterReservationId: RES_A,
    continuationReservationId: RES_B,
    continuationThreadId: "thread101",
    afterProviderMessageId: "incoming105",
    afterInternalDateMs: NOW_MS - 100000,
    completedThreadCount: 1,
    examinedCount: 5,
    excludedCount: 4,
    persistedCount: 1,
    outcomeCode: "SCAN_BOUNDED",
    scanStartedAtUs: NOW_US - 5000,
    updatedAtUs: NOW_US - 1000,
    ...overrides,
  });
}

function complete(overrides = {}) {
  return ready({
    scanState: "complete",
    continuationReservationId: null,
    continuationThreadId: null,
    afterProviderMessageId: null,
    afterInternalDateMs: null,
    outcomeCode: "SCAN_COMPLETE",
    scanCompletedAtUs: NOW_US - 2000,
    ...overrides,
  });
}

const own = (value, key) =>
  Object.prototype.hasOwnProperty.call(value, key);

function harness(options = {}) {
  const controller = new AbortController();

  const env = {
    ADMIN_USERNAME: "executive-test",
    ...Object.fromEntries(
      FLAGS.map(flag => [flag, "true"])
    ),
    ...options.env,
  };

  const config = {
    clientId: "isolated-client",
    clientSecret: "isolated-secret",
    agentId: AGENT,
    mailbox: MAILBOX,
    redirectUri: "https://example.test/callback",
    scopes: ["isolated-scope"],
    ...options.config,
  };

  const state = {
    events: [],
    queries: [],
    mutations: [],
    row: options.previous || null,
    committed: false,
    rolledBack: false,
    uuidCalls: 0,
    now: NOW_MS,
    registrationEnabled:
      options.registrationEnabled !== false,
  };

  function event(name) {
    state.events.push(name);

    if (options.abortAt === name) {
      controller.abort();
    }

    if (options.failAt === name) {
      throw new Error("SIMULATED_STORAGE_FAILURE");
    }

    if (options.onEvent) {
      options.onEvent(name, {
        state,
        env,
        config,
        controller,
      });
    }
  }

  function sql(strings, ...values) {
    return {
      text: strings.join("?"),
      values,
    };
  }

  let reads = 0;

  const transaction = {
    async execute(query) {
      state.queries.push(query);

      if (/\bAS\s+blocked\b/i.test(query.text)) {
        event("holds");

        return [
          own(options, "holds")
            ? options.holds
            : [],
          [],
        ];
      }

      if (
        /^\s*SELECT\b/i.test(query.text) &&
        /skipper_campaign_incoming_scan_checkpoints/i
          .test(query.text)
      ) {
        reads += 1;

        event(reads === 1 ? "read" : "readback");

        if (reads === 1 && own(options, "initialRows")) {
          return [options.initialRows, []];
        }

        let rows = state.row
          ? [{ ...state.row }]
          : [];

        if (reads > 1 && options.readback) {
          rows = options.readback(rows);
        }

        return [rows, []];
      }

      if (
        /^\s*(INSERT INTO|UPDATE)\b/i.test(query.text)
      ) {
        const previous = state.row;

        const kind = /^\s*INSERT INTO\b/i.test(query.text)
          ? "insert"
          : previous?.scanState === "ready"
            ? "resume"
            : "restart";

        event(kind);

        state.mutations.push({ kind, ...query });

        if (kind === "insert") {
          state.row = fresh();
        } else if (kind === "resume") {
          state.row = {
            ...previous,
            scanState: "running",
            checkpointVersion:
              Number(previous.checkpointVersion) + 1,
            lastRunId: RUN,
            activeRunId: RUN,
            outcomeCode: null,
            updatedAtUs: NOW_US,
          };
        } else {
          state.row = fresh({
            checkpointVersion:
              Number(previous.checkpointVersion) + 1,
          });
        }

        if (own(options, "mutationResult")) {
          return options.mutationResult;
        }

        return [{
          affectedRows: own(options, "affectedRows")
            ? options.affectedRows
            : 1,
        }, []];
      }

      throw new Error("Unexpected SQL operation");
    },
  };

  const { claimSkipperCampaignIncomingScan: claim } =
    load(
      storeCode,
      {
        "node:crypto": {
          ...crypto,
          randomUUID() {
            state.uuidCalls += 1;

            return own(options, "newScanId")
              ? options.newScanId
              : NEW_SCAN;
          },
        },

        "drizzle-orm": { sql },

        "./skipper-campaign-registration-claim": {
          campaignRegistrationEnabled() {
            return state.registrationEnabled;
          },
        },

        "./skipper-google-config": {
          getSkipperGoogleConfig() {
            return { ...config };
          },
        },

        "./skipper-correspondence-identity": normalizer,

        "./skipper-campaign-incoming-scan-checkpoint-policy":
          policy,

        "./skipper-campaign-incoming-execution-fence": {
          async inspectLockedSkipperCampaignIncomingExecutionFence(
            tx,
            runId,
            stage
          ) {
            assert.equal(tx, transaction);
            assert.equal(runId, RUN);
            assert.equal(stage, "incoming_sync");

            event("fence");

            return own(options, "fence")
              ? options.fence
              : fence();
          },
        },

        "./skipper-campaign-incoming-scope": {
          async inspectLockedSkipperCampaignIncomingScope(
            tx,
            runId,
            stage
          ) {
            assert.equal(tx, transaction);
            assert.equal(runId, RUN);
            assert.equal(stage, "incoming_sync");

            event("scope");

            return own(options, "scope")
              ? options.scope
              : scope();
          },
        },

        "./skipper-commercial-db": {
          async withSkipperCommercialDb(work) {
            event("open");

            return work({
              async transaction(callback) {
                event("begin");

                const before = state.row;

                let result;

                try {
                  result = await callback(transaction);
                } catch (error) {
                  state.row = before;
                  state.rolledBack = true;
                  state.events.push("rollback");
                  throw error;
                }

                event("commit");
                state.committed = true;

                if (options.replaceCommitResult) {
                  return options.replaceCommitResult(
                    result
                  );
                }

                return result;
              },
            });
          },
        },
      },
      {
        process: { env },

        Date: class extends Date {
          static now() {
            return state.now;
          }
        },
      }
    );

  assert.equal(typeof claim, "function");

  return {
    state,
    controller,
    env,
    config,

    run(runId = RUN) {
      return claim(runId, controller.signal);
    },
  };
}

function assertDenied(receipt) {
  assert.ok(Object.isFrozen(receipt));

  for (const field of DENIED) {
    assert.equal(receipt[field], false, field);
  }
}

function assertClaimed(result) {
  assert.equal(result.status, "claimed");
  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.commitConfirmed, true);

  assertDenied(result);

  assert.ok(Object.isFrozen(result.checkpoint));
  assert.ok(Object.isFrozen(result.continuation));

  assert.equal(result.checkpoint.scanState, "running");
  assert.equal(result.checkpoint.activeRunId, RUN);

  assert.equal(
    result.continuation.campaignRunId,
    RUN
  );

  assert.equal(
    result.continuation.scanId,
    result.checkpoint.scanId
  );

  assert.equal(
    result.continuation.checkpointVersion,
    result.checkpoint.checkpointVersion
  );

  assert.equal(
    result.continuation.continuationOnly,
    true
  );

  assert.equal(
    result.continuation.commitConfirmed,
    false
  );

  assertDenied(result.continuation);
}

test("fresh scan is acquired transactionally", async () => {
  const h = harness();
  const result = await h.run();

  assertClaimed(result);

  assert.equal(result.checkpoint.scanId, NEW_SCAN);
  assert.equal(result.checkpoint.checkpointVersion, 1);
  assert.equal(result.continuation.conversationCursor, null);
  assert.equal(result.continuation.candidateCursor, null);

  assert.equal(h.state.committed, true);
  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.mutations[0].kind, "insert");

  assert.deepEqual(h.state.events, [
    "open",
    "begin",
    "fence",
    "scope",
    "holds",
    "read",
    "insert",
    "readback",
    "commit",
  ]);
});

test("fresh scan binds exact persisted identity", async () => {
  const h = harness();
  await h.run();

  const values = h.state.mutations[0].values;

  assert.deepEqual(values, [
    REQUEST,
    GENERATION,
    NEW_SCAN,
    MAILBOX_KEY,
    AGENT,
    7,
    RUN,
    RUN,
  ]);
});

test("ready scan preserves durable progress", async () => {
  const previous = ready();
  const h = harness({ previous });

  const result = await h.run();

  assertClaimed(result);

  assert.equal(result.checkpoint.scanId, OLD_SCAN);
  assert.equal(result.checkpoint.checkpointVersion, 8);
  assert.equal(result.checkpoint.examinedCount, 5);
  assert.equal(result.checkpoint.excludedCount, 4);
  assert.equal(result.checkpoint.persistedCount, 1);
  assert.equal(result.checkpoint.completedThreadCount, 1);

  assert.equal(
    result.checkpoint.scanStartedAtUs,
    previous.scanStartedAtUs
  );

  assert.equal(
    result.continuation.conversationCursor.afterReservationId,
    RES_A
  );

  assert.equal(
    result.continuation.candidateCursor.reservationId,
    RES_B
  );

  assert.equal(
    result.continuation.candidateCursor.campaignRunId,
    RUN
  );

  assert.equal(
    result.continuation.candidateCursor.afterProviderMessageId,
    "incoming105"
  );

  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.mutations[0].kind, "resume");
  assert.equal(h.state.uuidCalls, 0);
});

test("ready scan without partial thread resumes conversation", async () => {
  const h = harness({
    previous: ready({
      continuationReservationId: null,
      continuationThreadId: null,
      afterProviderMessageId: null,
      afterInternalDateMs: null,
    }),
  });

  const result = await h.run();

  assertClaimed(result);

  assert.equal(
    result.continuation.conversationCursor.afterReservationId,
    RES_A
  );

  assert.equal(
    result.continuation.candidateCursor,
    null
  );
});

test("completed scan starts a distinct fresh scan", async () => {
  const h = harness({
    previous: complete(),
  });

  const result = await h.run();

  assertClaimed(result);

  assert.equal(result.checkpoint.scanId, NEW_SCAN);
  assert.notEqual(result.checkpoint.scanId, OLD_SCAN);
  assert.equal(result.checkpoint.checkpointVersion, 8);
  assert.equal(result.checkpoint.examinedCount, 0);
  assert.equal(result.checkpoint.persistedCount, 0);
  assert.equal(result.checkpoint.completedThreadCount, 0);
  assert.equal(result.checkpoint.scanCompletedAtUs, null);
  assert.equal(result.continuation.conversationCursor, null);
  assert.equal(result.continuation.candidateCursor, null);

  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.mutations[0].kind, "restart");
});

test("canonical database numeric strings are normalized", async () => {
  const h = harness({
    readback(rows) {
      return rows.map(row =>
        Object.fromEntries(
          Object.entries(row).map(
            ([key, value]) => [
              key,
              typeof value === "number"
                ? String(value)
                : value,
            ]
          )
        )
      );
    },
  });

  const result = await h.run();

  assertClaimed(result);
  assert.equal(result.checkpoint.checkpointVersion, 1);
  assert.equal(result.checkpoint.authorizedBy, 7);
});

test("no active scope performs no mutation", async () => {
  const h = harness({
    scope: Object.freeze({ status: "none" }),
  });

  const result = await h.run();

  assert.equal(result.status, "none");
  assert.equal(result.commitConfirmed, true);
  assertDenied(result);

  assert.equal(h.state.mutations.length, 0);
  assert.ok(!h.state.events.includes("read"));
});

for (const flag of FLAGS) {
  test(`disabled execution interlock: ${flag}`, async () => {
    const h = harness({
      env: { [flag]: "false" },
    });

    const result = await h.run();

    assert.equal(result.status, "disabled");
    assert.equal(result.commitConfirmed, false);
    assertDenied(result);

    assert.equal(h.state.events.length, 0);
  });
}

test("disabled registration prevents acquisition", async () => {
  const h = harness({
    registrationEnabled: false,
  });

  const result = await h.run();

  assert.equal(result.status, "disabled");
  assert.equal(result.commitConfirmed, false);
  assertDenied(result);
  assert.equal(h.state.events.length, 0);
});

for (const badRun of [
  null,
  "",
  7,
  {},
  "invalid",
  RUN.toUpperCase().replace(/5/, "A"),
]) {
  test(`invalid execution identity: ${JSON.stringify(badRun)}`,
    async () => {
      const h = harness();

      await assert.rejects(() => h.run(badRun));

      assert.equal(h.state.events.length, 0);
    }
  );
}

for (const value of [
  null,
  {},
  false,
  1,
  "",
  [{ blocked: 1 }],
  [{ blocked: 1 }, { blocked: 1 }],
]) {
  test(`unresolved or invalid global hold: ${JSON.stringify(value)}`,
    async () => {
      const h = harness({ holds: value });

      await assert.rejects(() => h.run());

      assert.equal(h.state.mutations.length, 0);
      assert.equal(h.state.committed, false);
    }
  );
}

test("global hold also blocks a no-scope result", async () => {
  const h = harness({
    scope: Object.freeze({ status: "none" }),
    holds: [{ blocked: 1 }],
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.mutations.length, 0);
  assert.equal(h.state.committed, false);
});

for (const [key, value] of [
  ["runId", OLD_RUN],
  ["stage", "incoming_replies"],
  ["ownershipVerified", false],
  ["schedulerLockedInTransaction", false],
  ["incomingReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["recoveryAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["commitConfirmed", true],
]) {
  test(`reject invalid scheduler fence: ${key}`, async () => {
    const h = harness({
      fence: fence({ [key]: value }),
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.mutations.length, 0);
    assert.equal(h.state.committed, false);
  });
}

test("missing scheduler fence blocks acquisition", async () => {
  const h = harness({ fence: null });

  await assert.rejects(() => h.run());
  assert.equal(h.state.mutations.length, 0);
});

for (const [key, value] of [
  ["campaignRunId", OLD_RUN],
  ["stage", "incoming_replies"],
  ["campaignRequestId", "invalid"],
  ["campaignRequestId", RUN],
  ["authorityGeneration", REQUEST],
  ["authorizedBy", 0],
  ["authorizedBy", "7"],
  ["authorizedBy", 2147483648],
  ["scopeVerified", false],
  ["schedulerLockedInTransaction", false],
  ["incomingReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["commitConfirmed", true],
  ["authorizedAfter", NOW_SECONDS + 1],
  ["expiresAt", NOW_SECONDS],
]) {
  test(`reject invalid campaign scope: ${key}`, async () => {
    const h = harness({
      scope: scope({ [key]: value }),
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.mutations.length, 0);
    assert.equal(h.state.committed, false);
  });
}

for (const [name, previous] of [
  ["different mailbox", ready({
    mailboxKey: "f".repeat(64),
  })],

  ["different agent", ready({
    agentId: "another-agent",
  })],

  ["different administrator", ready({
    authorizedBy: 8,
  })],

  ["different campaign", ready({
    campaignRequestId:
      "77777777-7777-4777-8777-777777777777",
  })],

  ["same execution", ready({
    lastRunId: RUN,
  })],

  ["running checkpoint", fresh({
    scanId: OLD_SCAN,
    lastRunId: OLD_RUN,
    activeRunId: OLD_RUN,
  })],

  ["review checkpoint", ready({
    scanState: "review",
    activeRunId: OLD_RUN,
    outcomeCode: "REVIEW_REQUIRED",
  })],

  ["maximum version", ready({
    checkpointVersion: Number.MAX_SAFE_INTEGER,
  })],

  ["unconfirmed content", ready({
    contentNotConfirmedCount: 1,
    examinedCount: 6,
  })],

  ["unresolved attempt", ready({
    attemptReservationId: RES_B,
    attemptThreadId: "thread101",
  })],
]) {
  test(`reject previous checkpoint: ${name}`, async () => {
    const h = harness({ previous });

    await assert.rejects(() => h.run());

    assert.equal(h.state.mutations.length, 0);
    assert.equal(h.state.committed, false);
  });
}

for (const rows of [
  null,
  false,
  {},
  [null],
  [ready(), ready()],
]) {
  test("reject malformed initial checkpoint rows", async () => {
    const h = harness({ initialRows: rows });

    await assert.rejects(() => h.run());

    assert.equal(h.state.mutations.length, 0);
    assert.equal(h.state.committed, false);
  });
}

for (const affectedRows of [
  undefined,
  null,
  false,
  true,
  0,
  2,
  -1,
  "1",
  1.5,
  NaN,
  Infinity,
]) {
  test(`reject mutation outcome: ${String(affectedRows)}`,
    async () => {
      const h = harness({ affectedRows });

      await assert.rejects(() => h.run());

      assert.equal(h.state.committed, false);
      assert.equal(h.state.rolledBack, true);
      assert.equal(h.state.row, null);
      assert.equal(h.state.mutations.length, 1);
    }
  );
}

for (const [key, value] of [
  ["scanId", OLD_SCAN],
  ["checkpointVersion", 2],
  ["lastRunId", OLD_RUN],
  ["activeRunId", OLD_RUN],
  ["campaignRequestId", OLD_RUN],
  ["authorityGeneration", OLD_RUN],
  ["mailboxKey", "f".repeat(64)],
  ["agentId", "another-agent"],
  ["authorizedBy", 8],
  ["examinedCount", 1],
  ["excludedCount", 1],
  ["persistedCount", 1],
  ["conversationAfterReservationId", RES_A],
  ["attemptReservationId", RES_A],
  ["attemptThreadId", "thread101"],
  ["scanState", "ready"],
  ["outcomeCode", "UNEXPECTED"],
  ["scanCompletedAtUs", NOW_US],
  ["updatedAtUs", 0],
]) {
  test(`reject substituted readback: ${key}`, async () => {
    const h = harness({
      readback(rows) {
        return [{
          ...rows[0],
          [key]: value,
        }];
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.committed, false);
    assert.equal(h.state.rolledBack, true);
    assert.equal(h.state.row, null);
  });
}

for (const rows of [
  [],
  null,
  {},
  [null],
  [fresh(), fresh()],
]) {
  test("reject ambiguous checkpoint readback", async () => {
    const h = harness({
      readback() {
        return rows;
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.committed, false);
    assert.equal(h.state.rolledBack, true);
  });
}

test("resumption cannot lose counters or cursor", async () => {
  const h = harness({
    previous: ready(),

    readback(rows) {
      return [{
        ...rows[0],
        conversationAfterReservationId: null,
      }];
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.rolledBack, true);
  assert.equal(h.state.row.scanState, "ready");
  assert.equal(h.state.row.checkpointVersion, 7);
});

for (const newScanId of [
  "",
  "invalid",
  REQUEST,
  GENERATION,
  RUN,
  OLD_SCAN,
]) {
  test(`completed scan rejects substituted new scan ID: ${newScanId}`,
    async () => {
      const h = harness({
        previous: complete(),
        newScanId,
      });

      await assert.rejects(() => h.run());

      assert.equal(h.state.committed, false);
      assert.equal(h.state.row.scanId, OLD_SCAN);
    }
  );
}

test("pre-cancellation performs no database work", async () => {
  const h = harness();

  h.controller.abort();

  await assert.rejects(() => h.run());

  assert.equal(h.state.events.length, 0);
});

for (const boundary of [
  "fence",
  "scope",
  "holds",
  "read",
  "insert",
  "readback",
]) {
  test(`cancellation at ${boundary} fails closed`, async () => {
    const h = harness({
      abortAt: boundary,
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.committed, false);
    assert.equal(h.state.row, null);
  });

  test(`database failure at ${boundary} is not retried`, async () => {
    const h = harness({
      failAt: boundary,
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.committed, false);

    assert.equal(
      h.state.events.filter(
        name => name === boundary
      ).length,
      1
    );

    assert.ok(h.state.mutations.length <= 1);
  });
}

for (const boundary of [
  "fence",
  "scope",
  "read",
  "insert",
  "readback",
]) {
  test(`feature flag change at ${boundary}`, async () => {
    const h = harness({
      onEvent(name, context) {
        if (name === boundary) {
          context.env[
            "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED"
          ] = "false";
        }
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.committed, false);
  });
}

for (const field of [
  "clientId",
  "clientSecret",
  "agentId",
  "mailbox",
  "redirectUri",
  "scopes",
]) {
  test(`configuration drift rejected: ${field}`, async () => {
    const h = harness({
      onEvent(name, context) {
        if (name === "readback") {
          context.config[field] =
            field === "scopes"
              ? ["changed-scope"]
              : "changed-value";
        }
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.committed, false);
  });
}

test("administrator configuration change fails closed", async () => {
  const h = harness({
    onEvent(name, context) {
      if (name === "readback") {
        context.env.ADMIN_USERNAME = "different-admin";
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.committed, false);
});

test("scope expiration before commit fails closed", async () => {
  const h = harness({
    onEvent(name, context) {
      if (name === "readback") {
        context.state.now =
          (NOW_SECONDS + 3601) * 1000;
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.committed, false);
});

test("uncertain commit cannot authorize continuation", async () => {
  const h = harness({
    failAt: "commit",
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.mutations.length, 1);

  assert.equal(
    h.state.events.filter(
      name => name === "commit"
    ).length,
    1
  );
});

test("substituted transaction return fails closed", async () => {
  const h = harness({
    replaceCommitResult() {
      return Object.freeze({
        status: "claimed",
        commitConfirmed: true,
      });
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.mutations.length, 1);
});

test("cancellation during commit produces no authorized receipt", async () => {
  const h = harness({
    abortAt: "commit",
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.mutations.length, 1);
});

test("expired authority after commit produces no continuation", async () => {
  const h = harness({
    onEvent(name, context) {
      if (name === "commit") {
        context.state.now =
          (NOW_SECONDS + 3601) * 1000;
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.committed, true);
});

test("readback queries request transactional locks", async () => {
  const h = harness();

  await h.run();

  const reads = h.state.queries.filter(
    query => /^\s*SELECT\b/i.test(query.text)
  );

  assert.equal(reads.length, 3);

  for (const query of reads) {
    assert.match(query.text, /FOR\s+UPDATE/i);
  }
});

test("continuation uses conditional version-bound update", async () => {
  const h = harness({
    previous: ready(),
  });

  await h.run();

  const mutation = h.state.mutations[0];

  assert.match(mutation.text, /^\s*UPDATE\b/i);
  assert.match(mutation.text, /checkpointVersion/i);
  assert.match(mutation.text, /scanState\s*=\s*'ready'/i);
  assert.match(mutation.text, /activeRunId\s+IS\s+NULL/i);

  assert.ok(mutation.values.includes(7));
  assert.ok(mutation.values.includes(OLD_SCAN));
  assert.ok(mutation.values.includes(OLD_RUN));
});

test("completed scan restart uses conditional update", async () => {
  const h = harness({
    previous: complete(),
  });

  await h.run();

  const mutation = h.state.mutations[0];

  assert.match(mutation.text, /^\s*UPDATE\b/i);
  assert.match(mutation.text, /scanState\s*=\s*'complete'/i);
  assert.match(mutation.text, /activeRunId\s+IS\s+NULL/i);

  assert.ok(mutation.values.includes(OLD_SCAN));
  assert.ok(mutation.values.includes(NEW_SCAN));
});

test("checkpoint receipts exclude credentials and plaintext", async () => {
  const h = harness();

  const result = await h.run();
  const serialized = JSON.stringify(result);

  for (const secret of [
    "isolated-client",
    "isolated-secret",
    MAILBOX,
    "isolated-scope",
  ]) {
    assert.ok(!serialized.includes(secret));
  }
});
