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
  "SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED",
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
  if (globals.process?.env) {
    dependencies = {
      ...dependencies,
      "./skipper-campaign-database-binding":
        require("./skipper-campaign-database-binding-fixture.cjs")(globals.process.env),
    };
  }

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

const progressPolicy = load(
  compile("skipper-campaign-incoming-scan-progress-policy"),
  {
    "./skipper-campaign-incoming-scan-checkpoint-policy":
      policy,
  }
);

const progressOwnership = load(
  compile("skipper-incoming-message-ownership"),
  {
    "node:crypto": crypto,
    "drizzle-orm": {
      sql() {
        throw new Error("Unexpected ownership mutation");
      },
    },
  }
);

const progressEvidenceCode = compile(
  "skipper-campaign-incoming-scan-persistence-evidence"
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
      SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED: "true",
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

      if (
        /FROM\s+skipper_campaign_incoming_correspondence\b/i
          .test(query.text)
      ) {
        event("correspondence");

        return [
          own(options, "evidenceRows")
            ? options.evidenceRows
            : [],
          [],
        ];
      }

      if (
        /FROM\s+skipper_incoming_message_ownership\b/i
          .test(query.text)
      ) {
        event("message-ownership");

        return [
          own(options, "evidenceOwners")
            ? options.evidenceOwners
            : [],
          [],
        ];
      }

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

        const kind = /SET\s+scanState\s*=\s*\?/i
          .test(query.text)
          ? "progress"
          : /SET\s+attemptReservationId\s*=/i
          .test(query.text)
          ? "attempt"
          : /^\s*INSERT INTO\b/i.test(query.text)
            ? "insert"
            : previous?.scanState === "ready"
              ? "resume"
              : "restart";

        event(kind);

        state.mutations.push({ kind, ...query });

        if (kind === "progress") {
          const v = query.values;

          state.row = {
            ...previous,

            scanState: v[0],
            checkpointVersion: v[1],
            activeRunId: v[2],

            conversationAfterReservationId: v[3],
            continuationReservationId: v[4],
            continuationThreadId: v[5],
            afterProviderMessageId: v[6],
            afterInternalDateMs: v[7],

            attemptReservationId: v[8],
            attemptThreadId: v[9],

            completedThreadCount: v[10],
            examinedCount: v[11],
            excludedCount: v[12],
            contentNotConfirmedCount: v[13],
            persistedCount: v[14],

            outcomeCode: v[15],
            updatedAtUs: NOW_US,
          };

        } else if (kind === "attempt") {
          state.row = {
            ...previous,
            attemptReservationId: query.values[0],
            attemptThreadId: query.values[1],
            checkpointVersion: query.values[2],
            updatedAtUs: NOW_US,
          };
        } else if (kind === "insert") {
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

  const progressEvidence = load(
    progressEvidenceCode,
    {
      "drizzle-orm": { sql },

      "./skipper-campaign-registration-claim": {
        campaignRegistrationEnabled() {
          return state.registrationEnabled;
        },
      },

      "./skipper-incoming-message-ownership":
        progressOwnership,

      "./skipper-campaign-incoming-scan-progress-policy":
        progressPolicy,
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

  const {
    claimSkipperCampaignIncomingScan: claim,
    markSkipperCampaignIncomingScanAttempt: markAttempt,

    recordSkipperCampaignIncomingScanProgress:
      recordProgress,
  } =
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

        "./skipper-campaign-conversation-threads": {
          async inspectLockedSkipperCampaignConversationThreads(
            tx,
            runId,
            cursor
          ) {
            assert.equal(tx, transaction);
            assert.equal(runId, RUN);

            event("conversation");

            state.conversationCursor = cursor;

            if (!own(options, "freshPage")) {
              throw new Error(
                "Unexpected conversation inspection"
              );
            }

            return options.freshPage;
          },
        },

        "./skipper-campaign-incoming-scan-progress-policy":
          progressPolicy,

        "./skipper-campaign-incoming-suppression": {
          async screenLockedSkipperCampaignIncomingSuppression(tx, scope, thread, evidence) {
            assert.equal(tx, transaction);
            event("suppression");
            return Object.freeze({
              incomingId: evidence.persistedRecordId,
              memberId: thread.memberId,
              campaignRunId: scope.campaignRunId,
              screeningRecordedInTransaction: true,
              suppressionPersisted: options.suppressed === true,
              commitConfirmed: false,
              replyAuthorized: false,
              notificationAuthorized: false,
              transmissionAuthorized: false,
              ownershipReleaseAllowed: false,
              automaticRetryAllowed: false,
            });
          },
          async assertLockedSkipperCampaignIncomingSuppressionCoverage(tx, runId, scope) {
            assert.equal(tx, transaction);
            assert.equal(runId, RUN);
            event("coverage");
            return Object.freeze({
              campaignRunId: runId,
              campaignRequestId: scope.status === "selected" ? scope.campaignRequestId : null,
              suppressionCoverageVerified: true,
              commitConfirmed: false,
              replyAuthorized: false,
              notificationAuthorized: false,
              transmissionAuthorized: false,
              ownershipReleaseAllowed: false,
              automaticRetryAllowed: false,
            });
          },
        },

        "./skipper-campaign-incoming-scan-persistence-evidence": {
          async inspectLockedSkipperCampaignIncomingScanPersistenceEvidence(
            ...args
          ) {
            event("evidence");

            assert.equal(args[0], transaction);

            const result =
              await progressEvidence
                .inspectLockedSkipperCampaignIncomingScanPersistenceEvidence(
                  ...args
                );

            return options.evidenceTransform
              ? options.evidenceTransform(result)
              : result;
          },
        },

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

    mark(receipt, selection) {
      return markAttempt(
        receipt,
        selection,
        controller.signal
      );
    },

    record(receipt, selection, processing) {
      return recordProgress(
        receipt,
        selection,
        processing,
        controller.signal
      );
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

function attemptThread(overrides = {}) {
  return Object.freeze({
    reservationId: RES_A,
    registrationAttemptId:
      "77777777-7777-4777-8777-777777777777",
    registrationClaimId:
      "88888888-8888-4888-8888-888888888888",
    outreachRunId: OLD_RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 7,
    memberId: 11,
    recipientEmail: "member@example.test",
    providerMessageId: "outbound101",
    providerThreadId: "thread101",
    providerAcceptedAtMs: NOW_MS - 10000,
    ...overrides,
  });
}

function attemptSelection(
  threads = [attemptThread()],
  pageOverrides = {},
  receiptOverrides = {}
) {
  const page = Object.freeze({
    status: "selected",
    scope: scope(),
    threads: Object.freeze(threads),
    nextCursor: null,
    mailboxReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ...pageOverrides,
  });

  return Object.freeze({
    campaignRunId: RUN,
    page,
    commitConfirmed: true,
    selectionOnly: true,
    mailboxReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    ...receiptOverrides,
  });
}

function attemptClaim(checkpoint = fresh()) {
  const normalized =
    policy.normalizeSkipperCampaignIncomingScanCheckpoint(
      checkpoint
    );

  assert.ok(normalized);

  const continuation =
    policy.deriveSkipperCampaignIncomingScanContinuation(
      normalized,
      RUN
    );

  assert.ok(continuation);

  return Object.freeze({
    status: "claimed",
    campaignRunId: RUN,
    checkpoint: normalized,
    continuation,
    commitConfirmed: true,
    ...Object.fromEntries(
      DENIED.map(field => [field, false])
    ),
  });
}

function activeContinuation(overrides = {}) {
  return ready({
    scanState: "running",
    checkpointVersion: 8,
    lastRunId: RUN,
    activeRunId: RUN,
    outcomeCode: null,
    afterInternalDateMs: NOW_MS - 5000,
    ...overrides,
  });
}

function attemptHarness(options = {}) {
  const previous = own(options, "previous")
    ? options.previous
    : fresh();

  const selection = own(options, "selection")
    ? options.selection
    : attemptSelection();

  const claim = own(options, "claim")
    ? options.claim
    : attemptClaim(
        own(options, "claimCheckpoint")
          ? options.claimCheckpoint
          : previous
      );

  const freshPage = own(options, "freshPage")
    ? options.freshPage
    : selection?.page;

  const h = harness({
    ...options,
    previous,
    freshPage,
  });

  return {
    ...h,
    claim,
    selection,

    runAttempt() {
      return h.mark(claim, selection);
    },
  };
}

function assertRecorded(result) {
  assert.equal(result.status, "attempt_recorded");
  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.attemptRecorded, true);
  assert.equal(result.commitConfirmed, true);

  assertDenied(result);

  assert.ok(Object.isFrozen(result.checkpoint));

  assert.equal(result.checkpoint.scanState, "running");
  assert.equal(result.checkpoint.activeRunId, RUN);
  assert.equal(result.checkpoint.lastRunId, RUN);

  assert.equal(
    result.checkpoint.attemptReservationId,
    result.reservationId
  );

  assert.equal(
    result.checkpoint.attemptThreadId,
    result.providerThreadId
  );

  assert.equal(
    policy.deriveSkipperCampaignIncomingScanContinuation(
      result.checkpoint,
      RUN
    ),
    null
  );
}

test("attempt records first eligible conversation", async () => {
  const h = attemptHarness();
  const result = await h.runAttempt();

  assertRecorded(result);

  assert.equal(result.reservationId, RES_A);
  assert.equal(result.providerThreadId, "thread101");
  assert.equal(result.checkpoint.checkpointVersion, 2);
  assert.equal(result.conversationCursor, null);
  assert.equal(result.candidateCursor, null);

  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.mutations[0].kind, "attempt");

  assert.deepEqual(h.state.events, [
    "open",
    "begin",
    "fence",
    "scope",
    "holds",
    "read",
    "conversation",
    "attempt",
    "readback",
    "commit",
  ]);
});

test("attempt SQL binds exact ownership and version", async () => {
  const h = attemptHarness();

  await h.runAttempt();

  const mutation = h.state.mutations[0];

  assert.deepEqual(mutation.values, [
    RES_A,
    "thread101",
    2,
    REQUEST,
    GENERATION,
    NEW_SCAN,
    1,
    RUN,
    RUN,
    MAILBOX_KEY,
    AGENT,
    7,
    RES_A,
    RES_A,
    "thread101",
  ]);

  assert.match(
    mutation.text,
    /attemptReservationId\s+IS\s+NULL/i
  );

  assert.match(
    mutation.text,
    /attemptThreadId\s+IS\s+NULL/i
  );

  assert.match(
    mutation.text,
    /scanState\s*=\s*'running'/i
  );

  assert.match(
    mutation.text,
    /contentNotConfirmedCount\s*=\s*0/i
  );

  assert.match(
    mutation.text,
    /checkpointVersion\s*=/i
  );
});

test("attempt does not advance counters or scan cursors", async () => {
  const h = attemptHarness();
  const result = await h.runAttempt();

  for (const field of [
    "completedThreadCount",
    "examinedCount",
    "excludedCount",
    "contentNotConfirmedCount",
    "persistedCount",
  ]) {
    assert.equal(result.checkpoint[field], 0);
  }

  assert.equal(result.checkpoint.outcomeCode, null);

  assert.equal(
    result.checkpoint.conversationAfterReservationId,
    null
  );

  assert.equal(
    result.checkpoint.scanStartedAtUs,
    NOW_US
  );
});

test("attempt resumes exact existing partial conversation", async () => {
  const previous = activeContinuation();

  const selection = attemptSelection([
    attemptThread({
      reservationId: RES_B,
    }),
  ]);

  const h = attemptHarness({
    previous,
    selection,
  });

  const result = await h.runAttempt();

  assertRecorded(result);

  assert.equal(result.checkpoint.scanId, OLD_SCAN);
  assert.equal(result.checkpoint.checkpointVersion, 9);
  assert.equal(result.reservationId, RES_B);
  assert.equal(result.checkpoint.examinedCount, 5);
  assert.equal(result.checkpoint.persistedCount, 1);

  assert.equal(
    result.conversationCursor.afterReservationId,
    RES_A
  );

  assert.equal(
    result.candidateCursor.reservationId,
    RES_B
  );

  assert.equal(
    result.candidateCursor.afterProviderMessageId,
    "incoming105"
  );

  assert.deepEqual(
    h.state.conversationCursor,
    result.conversationCursor
  );
});

test("multiple eligible conversations cannot skip first", async () => {
  const h = attemptHarness({
    selection: attemptSelection([
      attemptThread(),

      attemptThread({
        reservationId: RES_B,
        memberId: 12,
        providerThreadId: "thread102",
        providerMessageId: "outbound102",
      }),
    ]),
  });

  const result = await h.runAttempt();

  assertRecorded(result);

  assert.equal(result.reservationId, RES_A);
  assert.equal(h.state.mutations.length, 1);
});

test("canonical numeric readback is accepted", async () => {
  const h = attemptHarness({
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

  const result = await h.runAttempt();

  assertRecorded(result);
  assert.equal(result.checkpoint.checkpointVersion, 2);
});

test("second attempt cannot replace recorded marker", async () => {
  const original = attemptHarness();

  const recorded = await original.runAttempt();

  const h = attemptHarness({
    claim: original.claim,
    previous: recorded.checkpoint,
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 0);

  assert.equal(
    h.state.row.attemptReservationId,
    RES_A
  );
});

for (const [field, value] of [
  ["status", "none"],
  ["campaignRunId", OLD_RUN],
  ["commitConfirmed", false],
  ["mailboxReadAuthorized", true],
  ["persistenceAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["automaticRetryAllowed", true],
]) {
  test(`reject invalid claim receipt: ${field}`, async () => {
    const h = attemptHarness({
      claim: Object.freeze({
        ...attemptClaim(),
        [field]: value,
      }),
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.events.length, 0);
  });
}

test("mutable claim receipt is rejected", async () => {
  const h = attemptHarness({
    claim: { ...attemptClaim() },
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.events.length, 0);
});

test("nonstandard claim prototype is rejected", async () => {
  const claim = Object.freeze(
    Object.assign(
      Object.create({
        unexpectedAuthority: true,
      }),
      attemptClaim()
    )
  );

  const h = attemptHarness({ claim });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.events.length, 0);
});

test("claim accessor cannot be evaluated", async () => {
  let accessed = false;

  const claim = { ...attemptClaim() };

  Object.defineProperty(claim, "campaignRunId", {
    enumerable: true,

    get() {
      accessed = true;
      return RUN;
    },
  });

  const h = attemptHarness({
    claim: Object.freeze(claim),
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(accessed, false);
  assert.equal(h.state.events.length, 0);
});

for (const [field, value] of [
  ["scanId", OLD_SCAN],
  ["checkpointVersion", 2],
  ["campaignRunId", OLD_RUN],
  ["continuationOnly", false],
  ["commitConfirmed", true],
  ["mailboxReadAuthorized", true],
  ["automaticRetryAllowed", true],
]) {
  test(`reject substituted continuation: ${field}`, async () => {
    const claim = attemptClaim();

    const h = attemptHarness({
      claim: Object.freeze({
        ...claim,

        continuation: Object.freeze({
          ...claim.continuation,
          [field]: value,
        }),
      }),
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.mutations.length, 0);
  });
}

for (const [field, value] of [
  ["campaignRunId", OLD_RUN],
  ["commitConfirmed", false],
  ["selectionOnly", false],
  ["mailboxReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test(`reject invalid selection receipt: ${field}`, async () => {
    const h = attemptHarness({
      selection: attemptSelection(
        [attemptThread()],
        {},
        { [field]: value }
      ),
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.mutations.length, 0);
  });
}

for (const [field, value] of [
  ["status", "none"],
  ["mailboxReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["threads", Object.freeze([])],
  ["threads", [attemptThread()]],
  ["threads", null],
]) {
  test(`reject invalid selected page: ${field}`, async () => {
    const h = attemptHarness({
      selection: attemptSelection(
        [attemptThread()],
        { [field]: value }
      ),
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.mutations.length, 0);
  });
}

for (const previous of [
  fresh({ checkpointVersion: 2 }),

  fresh({
    updatedAtUs: NOW_US + 1,
  }),

  fresh({
    attemptReservationId: RES_A,
    attemptThreadId: "thread101",
  }),

  fresh({
    mailboxKey: "f".repeat(64),
  }),

  fresh({
    agentId: "different-agent",
  }),

  fresh({
    authorizedBy: 8,
  }),

  fresh({
    contentNotConfirmedCount: 1,
    examinedCount: 1,
  }),

  fresh({
    scanState: "review",
    outcomeCode: "REVIEW_REQUIRED",
  }),
]) {
  test("stale or unresolved stored checkpoint is rejected",
    async () => {
      const h = attemptHarness({
        previous,
        claim: attemptClaim(),
      });

      await assert.rejects(() => h.runAttempt());

      assert.equal(h.state.mutations.length, 0);
      assert.equal(h.state.committed, false);
    }
  );
}

test("missing persisted checkpoint cannot authorize attempt", async () => {
  const h = attemptHarness({
    previous: null,
    claim: attemptClaim(),
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 0);
});

test("maximum checkpoint version cannot be incremented", async () => {
  const previous = fresh({
    checkpointVersion: Number.MAX_SAFE_INTEGER,
  });

  const h = attemptHarness({ previous });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.events.length, 0);
});

for (const holds of [
  null,
  false,
  {},
  [{ blocked: 1 }],
  [{ blocked: 1 }, { blocked: 1 }],
]) {
  test("other unresolved checkpoint blocks attempt", async () => {
    const h = attemptHarness({ holds });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.mutations.length, 0);
  });
}

for (const field of [
  "reservationId",
  "registrationAttemptId",
  "registrationClaimId",
  "outreachRunId",
  "campaignRequestId",
  "authorityGeneration",
  "authorizedBy",
  "memberId",
  "recipientEmail",
  "providerMessageId",
  "providerThreadId",
  "providerAcceptedAtMs",
]) {
  test(`changed locked conversation rejected: ${field}`, async () => {
    const original = attemptThread();

    const changed = Object.freeze({
      ...original,

      [field]:
        typeof original[field] === "number"
          ? original[field] + 1
          : original[field] + "-changed",
    });

    const h = attemptHarness({
      freshPage: attemptSelection([changed]).page,
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.mutations.length, 0);
  });
}

for (const [name, threads] of [
  [
    "duplicate reservation",
    [
      attemptThread(),
      attemptThread({
        memberId: 12,
        providerThreadId: "thread102",
      }),
    ],
  ],

  [
    "duplicate member",
    [
      attemptThread(),
      attemptThread({
        reservationId: RES_B,
        providerThreadId: "thread102",
      }),
    ],
  ],

  [
    "duplicate provider thread",
    [
      attemptThread(),
      attemptThread({
        reservationId: RES_B,
        memberId: 12,
      }),
    ],
  ],

  [
    "reversed conversation ordering",
    [
      attemptThread({
        reservationId: RES_B,
        memberId: 12,
        providerThreadId: "thread102",
      }),
      attemptThread(),
    ],
  ],

  [
    "future provider acceptance",
    [
      attemptThread({
        providerAcceptedAtMs: NOW_MS + 1,
      }),
    ],
  ],

  [
    "provider acceptance before authorization",
    [
      attemptThread({
        providerAcceptedAtMs:
          (NOW_SECONDS - 61) * 1000,
      }),
    ],
  ],

  [
    "invalid provider thread identifier",
    [
      attemptThread({
        providerThreadId: "invalid thread",
      }),
    ],
  ],

  [
    "invalid member identity",
    [
      attemptThread({
        memberId: 0,
      }),
    ],
  ],
]) {
  test(`reject invalid conversation page: ${name}`, async () => {
    const h = attemptHarness({
      selection: attemptSelection(threads),
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.mutations.length, 0);
  });
}

test("conversation cannot move behind durable cursor", async () => {
  const previous = activeContinuation({
    conversationAfterReservationId: RES_B,
    continuationReservationId: null,
    continuationThreadId: null,
    afterProviderMessageId: null,
    afterInternalDateMs: null,
  });

  const h = attemptHarness({
    previous,
    selection: attemptSelection([
      attemptThread({ reservationId: RES_A }),
    ]),
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 0);
});

test("continuation cannot switch provider thread", async () => {
  const h = attemptHarness({
    previous: activeContinuation(),

    selection: attemptSelection([
      attemptThread({
        reservationId: RES_B,
        providerThreadId: "different-thread",
      }),
    ]),
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 0);
});

test("continuation cannot skip to later reservation", async () => {
  const h = attemptHarness({
    previous: activeContinuation(),

    selection: attemptSelection([
      attemptThread({
        reservationId: "skipper-" + "c".repeat(64),
      }),
    ]),
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 0);
});

for (const freshPage of [
  null,
  false,
  {},
  Object.freeze({
    status: "none",
    threads: Object.freeze([]),
    nextCursor: null,
    mailboxReadAuthorized: false,
  }),
  attemptSelection([]).page,
]) {
  test("missing or malformed locked selection is rejected",
    async () => {
      const h = attemptHarness({ freshPage });

      await assert.rejects(() => h.runAttempt());

      assert.equal(h.state.mutations.length, 0);
    }
  );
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
  test(`attempt rejects mutation outcome: ${String(affectedRows)}`,
    async () => {
      const h = attemptHarness({ affectedRows });

      await assert.rejects(() => h.runAttempt());

      assert.equal(h.state.rolledBack, true);
      assert.equal(h.state.committed, false);
      assert.equal(h.state.row.attemptReservationId, null);
      assert.equal(h.state.mutations.length, 1);
    }
  );
}

for (const [field, value] of [
  ["attemptReservationId", RES_B],
  ["attemptThreadId", "substituted-thread"],
  ["checkpointVersion", 1],
  ["activeRunId", OLD_RUN],
  ["lastRunId", OLD_RUN],
  ["scanId", OLD_SCAN],
  ["campaignRequestId", OLD_RUN],
  ["authorityGeneration", OLD_RUN],
  ["authorizedBy", 8],
  ["mailboxKey", "f".repeat(64)],
  ["agentId", "another-agent"],
  ["scanStartedAtUs", NOW_US - 1],
  ["scanCompletedAtUs", NOW_US],
  ["examinedCount", 1],
  ["excludedCount", 1],
  ["persistedCount", 1],
  ["completedThreadCount", 1],
  ["conversationAfterReservationId", RES_A],
  ["outcomeCode", "UNEXPECTED"],
]) {
  test(`attempt rejects readback substitution: ${field}`,
    async () => {
      const h = attemptHarness({
        readback(rows) {
          return [{
            ...rows[0],
            [field]: value,
          }];
        },
      });

      await assert.rejects(() => h.runAttempt());

      assert.equal(h.state.rolledBack, true);
      assert.equal(h.state.committed, false);
      assert.equal(h.state.row.attemptReservationId, null);
    }
  );
}

for (const rows of [
  [],
  null,
  {},
  [null],
  [fresh(), fresh()],
]) {
  test("attempt rejects ambiguous readback rows", async () => {
    const h = attemptHarness({
      readback() {
        return rows;
      },
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.rolledBack, true);
    assert.equal(h.state.committed, false);
  });
}

test("pre-cancelled attempt performs no database work", async () => {
  const h = attemptHarness();

  h.controller.abort();

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.events.length, 0);
});

for (const boundary of [
  "fence",
  "scope",
  "holds",
  "read",
  "conversation",
  "attempt",
  "readback",
]) {
  test(`attempt cancellation at ${boundary}`, async () => {
    const h = attemptHarness({
      abortAt: boundary,
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.committed, false);
    assert.equal(h.state.row.attemptReservationId, null);
  });

  test(`attempt storage failure at ${boundary}`, async () => {
    const h = attemptHarness({
      failAt: boundary,
    });

    await assert.rejects(() => h.runAttempt());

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

for (const flag of FLAGS) {
  test(`attempt requires enabled interlock: ${flag}`, async () => {
    const h = attemptHarness({
      env: { [flag]: "false" },
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.events.length, 0);
  });
}

for (const boundary of [
  "conversation",
  "attempt",
  "readback",
]) {
  test(`attempt flag drift at ${boundary}`, async () => {
    const h = attemptHarness({
      onEvent(name, context) {
        if (name === boundary) {
          context.env[
            "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED"
          ] = "false";
        }
      },
    });

    await assert.rejects(() => h.runAttempt());

    assert.equal(h.state.committed, false);
  });
}

test("attempt rejects changed mailbox configuration", async () => {
  const h = attemptHarness({
    onEvent(name, context) {
      if (name === "conversation") {
        context.config.mailbox = "changed@example.test";
      }
    },
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 0);
});

test("attempt rejects changed administrator configuration", async () => {
  const h = attemptHarness({
    onEvent(name, context) {
      if (name === "readback") {
        context.env.ADMIN_USERNAME = "changed-admin";
      }
    },
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.rolledBack, true);
});

test("attempt rejects authority expiration before mutation", async () => {
  const h = attemptHarness({
    onEvent(name, context) {
      if (name === "conversation") {
        context.state.now =
          (NOW_SECONDS + 3601) * 1000;
      }
    },
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 0);
});

test("attempt uncertain commit performs no automatic retry", async () => {
  const h = attemptHarness({
    failAt: "commit",
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 1);

  assert.equal(
    h.state.events.filter(
      event => event === "commit"
    ).length,
    1
  );
});

test("attempt rejects fabricated transaction return", async () => {
  const h = attemptHarness({
    replaceCommitResult(result) {
      return Object.freeze({
        ...result,
        commitConfirmed: true,
      });
    },
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.mutations.length, 1);
});

test("post-commit cancellation retains durable attempt", async () => {
  const h = attemptHarness({
    abortAt: "commit",
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.committed, true);
  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.row.attemptReservationId, RES_A);
});

test("post-commit expiration retains durable attempt", async () => {
  const h = attemptHarness({
    onEvent(name, context) {
      if (name === "commit") {
        context.state.now =
          (NOW_SECONDS + 3601) * 1000;
      }
    },
  });

  await assert.rejects(() => h.runAttempt());

  assert.equal(h.state.committed, true);
  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.row.attemptReservationId, RES_A);
});

test("attempt receipt excludes credentials and correspondence", async () => {
  const h = attemptHarness();

  const result = await h.runAttempt();

  assertRecorded(result);

  const serialized = JSON.stringify(result);

  for (const value of [
    "isolated-client",
    "isolated-secret",
    "isolated-scope",
    MAILBOX,
    "member@example.test",
    "outbound101",
  ]) {
    assert.ok(!serialized.includes(value));
  }
});

const PROGRESS_MESSAGE = "incoming110";

const PROGRESS_ID =
  progressOwnership.deriveSkipperCampaignIncomingId(
    MAILBOX_KEY,
    PROGRESS_MESSAGE
  );

function recordedAttempt(previous = fresh(), overrides = {}) {
  const continuation =
    policy.deriveSkipperCampaignIncomingScanContinuation(
      previous,
      RUN
    );

  assert.ok(continuation);

  const reservationId =
    previous.continuationReservationId || RES_A;

  const providerThreadId =
    previous.continuationThreadId || "thread101";

  const checkpoint =
    policy.normalizeSkipperCampaignIncomingScanCheckpoint({
      ...previous,

      checkpointVersion:
        previous.checkpointVersion + 1,

      attemptReservationId:
        reservationId,

      attemptThreadId:
        providerThreadId,

      updatedAtUs: NOW_US,
    });

  assert.ok(checkpoint);

  return Object.freeze({
    status: "attempt_recorded",
    campaignRunId: RUN,
    checkpoint,
    reservationId,
    providerThreadId,

    conversationCursor:
      continuation.conversationCursor,

    candidateCursor:
      continuation.candidateCursor,

    attemptRecorded: true,
    commitConfirmed: true,

    ...Object.fromEntries(
      DENIED.map(field => [field, false])
    ),

    ...overrides,
  });
}

function progressCursor(overrides = {}) {
  return Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,

    reservationId: RES_A,
    providerThreadId: "thread101",

    afterProviderMessageId: PROGRESS_MESSAGE,
    afterInternalDateMs: NOW_MS - 1000,

    ...overrides,
  });
}

function progressResult(overrides = {}) {
  return Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    reservationId: RES_A,

    status: "complete",

    discovered: 0,
    examined: 0,
    excluded: 0,
    contentNotConfirmed: 0,
    persisted: 0,
    remaining: 0,

    persistedRecordId: null,
    nextCursor: null,

    discoveryConfirmed: true,
    persistenceCommitConfirmed: false,

    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    automaticRetryAllowed: false,

    ...overrides,
  });
}

function progressBounded(overrides = {}) {
  return progressResult({
    status: "bounded",
    discovered: 6,
    examined: 5,
    excluded: 5,
    remaining: 1,
    nextCursor: progressCursor(),
    ...overrides,
  });
}

function progressPersisted(overrides = {}) {
  return progressResult({
    discovered: 1,
    examined: 1,
    persisted: 1,
    persistedRecordId: PROGRESS_ID,
    persistenceCommitConfirmed: true,
    ...overrides,
  });
}

function storedProgressRecord(receipt, selected, overrides = {}) {
  const first = selected.page.threads[0];

  return {
    id: PROGRESS_ID,

    mailboxKey: MAILBOX_KEY,
    agentId: AGENT,

    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    incomingRunId: RUN,

    outboundReservationId: receipt.reservationId,
    registrationAttemptId: first.registrationAttemptId,

    authorizedBy: 7,
    memberId: first.memberId,

    providerMessageId: PROGRESS_MESSAGE,
    providerThreadId: receipt.providerThreadId,

    originalProviderMessageId:
      first.providerMessageId,

    receivedAtMs: NOW_MS - 1000,

    providerAcceptedAtMs:
      first.providerAcceptedAtMs,

    encryptionBindingVersion: 1,
    contentVersion: 1,
    senderAddressMatched: 1,
    cryptographicAuthenticationVerified: 0,
    untrustedContent: 1,
    encryptedContentPresent: 1,

    createdAtUs: NOW_US + 2000,
    observedAtUs: NOW_US + 3000,

    ...overrides,
  };
}

function storedProgressOwner(overrides = {}) {
  return {
    mailboxKey: MAILBOX_KEY,
    agentId: AGENT,

    providerMessageId: PROGRESS_MESSAGE,
    providerThreadId: "thread101",

    ownerKind: "campaign",
    ownerRecordId: PROGRESS_ID,
    campaignRequestId: REQUEST,
    ownershipVersion: 1,

    acquiredAtUs: NOW_US + 1000,
    observedAtUs: NOW_US + 4000,

    ...overrides,
  };
}

function progressHarness(options = {}) {
  const defaultReceipt = recordedAttempt();

  const receipt = own(options, "attempt")
    ? options.attempt
    : defaultReceipt;

  const usableReceipt = receipt || defaultReceipt;

  const selection = own(options, "selection")
    ? options.selection
    : attemptSelection([
        attemptThread({
          reservationId:
            usableReceipt.reservationId,

          providerThreadId:
            usableReceipt.providerThreadId,
        }),
      ]);

  const result = own(options, "processing")
    ? options.processing
    : progressResult();

  const previous = own(options, "previous")
    ? options.previous
    : usableReceipt.checkpoint;

  const evidenceRows = own(options, "evidenceRows")
    ? options.evidenceRows
    : result?.persisted === 1
      ? [storedProgressRecord(usableReceipt, selection)]
      : [];

  const evidenceOwners = own(options, "evidenceOwners")
    ? options.evidenceOwners
    : [storedProgressOwner()];

  const h = harness({
    ...options,

    previous,

    freshPage: own(options, "freshPage")
      ? options.freshPage
      : selection?.page,

    evidenceRows,
    evidenceOwners,
  });

  return {
    ...h,
    receipt,
    selection,
    processing: result,

    runProgress() {
      return h.record(
        receipt,
        selection,
        result
      );
    },
  };
}

function assertProgress(result, status) {
  assert.equal(result.status, status);
  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.progressRecorded, true);
  assert.equal(result.persistedEvidenceVerified, true);
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.scanCompleted, false);

  assertDenied(result);

  assert.ok(Object.isFrozen(result.checkpoint));

  assert.equal(
    result.checkpoint.scanState,
    status
  );

  assert.equal(
    policy.deriveSkipperCampaignIncomingScanContinuation(
      result.checkpoint,
      RUN
    ),
    null
  );
}

test("complete conversation records durable ready progress", async () => {
  const h = progressHarness();

  const result = await h.runProgress();

  assertProgress(result, "ready");

  assert.equal(result.checkpoint.checkpointVersion, 3);
  assert.equal(result.checkpoint.activeRunId, null);
  assert.equal(result.checkpoint.attemptReservationId, null);
  assert.equal(result.checkpoint.attemptThreadId, null);
  assert.equal(result.checkpoint.completedThreadCount, 1);

  assert.equal(
    result.checkpoint.conversationAfterReservationId,
    RES_A
  );

  assert.deepEqual(h.state.events, [
    "open",
    "begin",
    "fence",
    "scope",
    "holds",
    "read",
    "conversation",
    "evidence",
    "correspondence",
    "progress",
    "readback",
    "commit",
  ]);

  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.mutations[0].kind, "progress");
});

test("transactional progress SQL binds the exact attempt", async () => {
  const h = progressHarness();

  await h.runProgress();

  const mutation = h.state.mutations[0];

  assert.deepEqual(mutation.values, [
    "ready",
    3,
    null,

    RES_A,
    null,
    null,
    null,
    null,

    null,
    null,

    1,
    0,
    0,
    0,
    0,

    "SCAN_THREAD_COMPLETE",

    REQUEST,
    GENERATION,
    NEW_SCAN,
    2,

    RUN,
    RUN,

    MAILBOX_KEY,
    AGENT,
    7,

    RES_A,
    "thread101",
  ]);

  assert.match(
    mutation.text,
    /scanState\s*=\s*'running'/i
  );

  assert.match(
    mutation.text,
    /attemptReservationId\s*=\s*\?/i
  );

  assert.match(
    mutation.text,
    /attemptThreadId\s*=\s*\?/i
  );
});

test("bounded progress preserves partial thread continuation", async () => {
  const h = progressHarness({
    processing: progressBounded(),
  });

  const result = await h.runProgress();

  assertProgress(result, "ready");

  assert.equal(result.checkpoint.examinedCount, 5);
  assert.equal(result.checkpoint.excludedCount, 5);
  assert.equal(result.checkpoint.completedThreadCount, 0);
  assert.equal(result.checkpoint.attemptReservationId, null);

  assert.equal(
    result.checkpoint.continuationReservationId,
    RES_A
  );

  assert.equal(
    result.checkpoint.afterProviderMessageId,
    PROGRESS_MESSAGE
  );
});

test("confirmed persistence requires actual ownership evidence", async () => {
  const h = progressHarness({
    processing: progressPersisted(),
  });

  const result = await h.runProgress();

  assertProgress(result, "ready");

  assert.equal(result.persistedDelta, 1);
  assert.equal(result.checkpoint.persistedCount, 1);

  assert.ok(
    h.state.events.indexOf("correspondence") <
      h.state.events.indexOf("message-ownership")
  );

  assert.ok(
    h.state.events.indexOf("message-ownership") <
      h.state.events.indexOf("progress")
  );
});

test("bounded confirmed persistence records exact cursor", async () => {
  const h = progressHarness({
    processing: progressPersisted({
      status: "bounded",
      discovered: 2,
      remaining: 1,
      nextCursor: progressCursor(),
    }),
  });

  const result = await h.runProgress();

  assertProgress(result, "ready");

  assert.equal(result.persistedDelta, 1);

  assert.equal(
    result.checkpoint.afterProviderMessageId,
    PROGRESS_MESSAGE
  );

  assert.equal(
    result.checkpoint.afterInternalDateMs,
    NOW_MS - 1000
  );
});

test("unconfirmed content records review without clearing attempt", async () => {
  const h = progressHarness({
    processing: progressResult({
      discovered: 1,
      examined: 1,
      contentNotConfirmed: 1,
    }),
  });

  const result = await h.runProgress();

  assertProgress(result, "review");

  assert.equal(result.checkpoint.activeRunId, RUN);
  assert.equal(result.checkpoint.attemptReservationId, RES_A);
  assert.equal(result.checkpoint.attemptThreadId, "thread101");
  assert.equal(result.checkpoint.contentNotConfirmedCount, 1);
  assert.equal(result.checkpoint.completedThreadCount, 0);

  assert.equal(
    result.checkpoint.conversationAfterReservationId,
    null
  );

  assert.equal(h.state.mutations[0].values[0], "review");
  assert.equal(h.state.mutations[0].values[2], RUN);
});

test("review retains verified persistence accounting", async () => {
  const h = progressHarness({
    processing: progressPersisted({
      discovered: 2,
      examined: 2,
      contentNotConfirmed: 1,
    }),
  });

  const result = await h.runProgress();

  assertProgress(result, "review");

  assert.equal(result.persistedDelta, 1);
  assert.equal(result.checkpoint.persistedCount, 1);
  assert.equal(result.checkpoint.contentNotConfirmedCount, 1);
  assert.equal(result.checkpoint.attemptReservationId, RES_A);
});

test("resumed progress preserves and increments original counters", async () => {
  const receipt = recordedAttempt(
    activeContinuation()
  );

  const h = progressHarness({
    attempt: receipt,

    processing: progressResult({
      reservationId: RES_B,
      discovered: 6,
      examined: 1,
      excluded: 1,
    }),
  });

  const result = await h.runProgress();

  assertProgress(result, "ready");

  assert.equal(result.checkpoint.examinedCount, 6);
  assert.equal(result.checkpoint.excludedCount, 5);
  assert.equal(result.checkpoint.persistedCount, 1);
  assert.equal(result.checkpoint.completedThreadCount, 2);

  assert.equal(
    result.checkpoint.conversationAfterReservationId,
    RES_B
  );

  assert.equal(
    result.checkpoint.continuationReservationId,
    null
  );
});

test("resumed review does not advance existing cursor", async () => {
  const receipt = recordedAttempt(
    activeContinuation()
  );

  const h = progressHarness({
    attempt: receipt,

    processing: progressResult({
      reservationId: RES_B,
      discovered: 6,
      examined: 1,
      contentNotConfirmed: 1,
    }),
  });

  const result = await h.runProgress();

  assertProgress(result, "review");

  assert.equal(result.checkpoint.activeRunId, RUN);
  assert.equal(result.checkpoint.attemptReservationId, RES_B);

  assert.equal(
    result.checkpoint.afterProviderMessageId,
    "incoming105"
  );
});

test("actual attempt marker and progress writer interoperate", async () => {
  const acquiring = attemptHarness();

  const receipt = await acquiring.runAttempt();

  const h = progressHarness({
    attempt: receipt,
    selection: acquiring.selection,
  });

  const result = await h.runProgress();

  assertProgress(result, "ready");

  assert.equal(
    result.checkpoint.checkpointVersion,
    receipt.checkpoint.checkpointVersion + 1
  );
});

test("completed progress cannot be recorded twice", async () => {
  const first = progressHarness();

  const result = await first.runProgress();

  const h = progressHarness({
    attempt: first.receipt,
    previous: result.checkpoint,
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
  assert.equal(h.state.row.scanState, "ready");
});

for (const value of [
  null,
  undefined,
  false,
  {},
  [],
]) {
  test("unknown processor outcome cannot clear marker", async () => {
    const h = progressHarness({
      processing: value,
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.events.length, 0);

    assert.equal(
      h.state.row.attemptReservationId,
      RES_A
    );
  });
}

for (const overrides of [
  { checkpointVersion: 3 },
  { activeRunId: OLD_RUN, lastRunId: OLD_RUN },
  { attemptReservationId: RES_B },
  { attemptThreadId: "changed-thread" },
  { authorizedBy: 8 },
  { agentId: "changed-agent" },
  { mailboxKey: "a".repeat(64) },
  { updatedAtUs: NOW_US + 1 },
  { scanState: "review", outcomeCode: "REVIEW_REQUIRED" },
]) {
  test("stale or changed attempt fails before mutation", async () => {
    const receipt = recordedAttempt();

    const h = progressHarness({
      attempt: receipt,

      previous: {
        ...receipt.checkpoint,
        ...overrides,
      },
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.mutations.length, 0);
  });
}

test("missing checkpoint fails closed", async () => {
  const h = progressHarness({
    previous: null,
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
});

for (const [field, value] of [
  ["commitConfirmed", false],
  ["selectionOnly", false],
  ["campaignRunId", OLD_RUN],
  ["mailboxReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test(`progress rejects selection receipt: ${field}`, async () => {
    const h = progressHarness({
      selection: attemptSelection(
        [attemptThread()],
        {},
        { [field]: value }
      ),
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.mutations.length, 0);
  });
}

for (const freshPage of [
  null,
  {},
  attemptSelection([]).page,

  attemptSelection([
    attemptThread({
      reservationId: RES_B,
    }),
  ]).page,

  attemptSelection([
    attemptThread({
      providerThreadId: "changed-thread",
    }),
  ]).page,

  attemptSelection([
    attemptThread({
      providerMessageId: "changed-outbound",
    }),
  ]).page,
]) {
  test("changed locked conversation prevents progress", async () => {
    const h = progressHarness({ freshPage });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.mutations.length, 0);

    assert.equal(
      h.state.row.attemptReservationId,
      RES_A
    );
  });
}

test("other unresolved checkpoint prevents progress", async () => {
  const h = progressHarness({
    holds: [{ blocked: 1 }],
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
});

test("missing persisted record blocks checkpoint progress", async () => {
  const h = progressHarness({
    processing: progressPersisted(),
    evidenceRows: [],
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
  assert.equal(h.state.row.attemptReservationId, RES_A);
});

test("missing message ownership blocks checkpoint progress", async () => {
  const h = progressHarness({
    processing: progressPersisted(),
    evidenceOwners: [],
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
});

test("unexpected persistence blocks zero-count progress", async () => {
  const receipt = recordedAttempt();

  const h = progressHarness({
    attempt: receipt,

    evidenceRows: [
      storedProgressRecord(
        receipt,
        attemptSelection()
      ),
    ],
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
});

test("legacy ownership cannot confirm campaign progress", async () => {
  const h = progressHarness({
    processing: progressPersisted(),

    evidenceOwners: [
      storedProgressOwner({
        ownerKind: "legacy",
      }),
    ],
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
});

for (const [field, value] of [
  ["evidenceCheckedInTransaction", false],
  ["persistedEvidenceVerified", false],
  ["commitConfirmed", true],
  ["mailboxReadAuthorized", true],
  ["persistenceAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["automaticRetryAllowed", true],
  ["campaignRunId", OLD_RUN],
  ["campaignRequestId", OLD_RUN],
  ["authorityGeneration", OLD_RUN],
  ["scanId", OLD_SCAN],
  ["checkpointVersion", 3],
  ["reservationId", RES_B],
  ["providerThreadId", "changed-thread"],
  ["persistedCount", 1],
  ["persistedRecordId", PROGRESS_ID],
  ["providerMessageId", PROGRESS_MESSAGE],
  ["receivedAtMs", NOW_MS - 1000],
]) {
  test(`substituted independent evidence rejected: ${field}`, async () => {
    const h = progressHarness({
      evidenceTransform(evidence) {
        return Object.freeze({
          ...evidence,
          [field]: value,
        });
      },
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.mutations.length, 0);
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
  test(`invalid progress mutation outcome: ${String(affectedRows)}`,
    async () => {
      const h = progressHarness({
        affectedRows,
      });

      await assert.rejects(() => h.runProgress());

      assert.equal(h.state.rolledBack, true);
      assert.equal(h.state.committed, false);

      assert.equal(
        h.state.row.attemptReservationId,
        RES_A
      );

      assert.equal(h.state.row.scanState, "running");
    }
  );
}

for (const [field, value] of [
  ["scanState", "running"],
  ["checkpointVersion", 2],
  ["activeRunId", RUN],
  ["lastRunId", OLD_RUN],
  ["scanId", OLD_SCAN],
  ["campaignRequestId", OLD_RUN],
  ["authorityGeneration", OLD_RUN],
  ["mailboxKey", "a".repeat(64)],
  ["agentId", "changed-agent"],
  ["authorizedBy", 8],
  ["attemptReservationId", RES_A],
  ["attemptThreadId", "thread101"],
  ["completedThreadCount", 0],
  ["examinedCount", 1],
  ["excludedCount", 1],
  ["persistedCount", 1],
  ["contentNotConfirmedCount", 1],
  ["conversationAfterReservationId", RES_B],
  ["outcomeCode", "UNEXPECTED"],
  ["scanCompletedAtUs", NOW_US],
  ["scanStartedAtUs", NOW_US - 1],
]) {
  test(`reject progress readback substitution: ${field}`, async () => {
    const h = progressHarness({
      readback(rows) {
        return [{
          ...rows[0],
          [field]: value,
        }];
      },
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.committed, false);
    assert.equal(h.state.rolledBack, true);
    assert.equal(h.state.row.attemptReservationId, RES_A);
  });
}

test("review readback cannot conceal unresolved content", async () => {
  const h = progressHarness({
    processing: progressResult({
      discovered: 1,
      examined: 1,
      contentNotConfirmed: 1,
    }),

    readback(rows) {
      return [{
        ...rows[0],
        scanState: "ready",
        activeRunId: null,
        attemptReservationId: null,
        attemptThreadId: null,

        contentNotConfirmedCount: 0,
        examinedCount: 0,
      }];
    },
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.rolledBack, true);
  assert.equal(h.state.row.attemptReservationId, RES_A);
});

test("canonical driver numeric strings confirm progress", async () => {
  const h = progressHarness({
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

  assertProgress(
    await h.runProgress(),
    "ready"
  );
});

test("pre-cancelled progress does not access storage", async () => {
  const h = progressHarness();

  h.controller.abort();

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.events.length, 0);
});

for (const boundary of [
  "fence",
  "scope",
  "holds",
  "read",
  "conversation",
  "evidence",
  "correspondence",
  "message-ownership",
  "progress",
  "readback",
]) {
  test(`progress cancellation at ${boundary}`, async () => {
    const h = progressHarness({
      processing: progressPersisted(),
      abortAt: boundary,
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.committed, false);

    assert.equal(
      h.state.row.attemptReservationId,
      RES_A
    );
  });

  test(`progress storage failure at ${boundary}`, async () => {
    const h = progressHarness({
      processing: progressPersisted(),
      failAt: boundary,
    });

    await assert.rejects(() => h.runProgress());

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

for (const flag of FLAGS) {
  test(`disabled progress interlock: ${flag}`, async () => {
    const h = progressHarness({
      env: { [flag]: "false" },
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.events.length, 0);
  });
}

for (const boundary of [
  "evidence",
  "progress",
  "readback",
]) {
  test(`progress flag drift at ${boundary}`, async () => {
    const h = progressHarness({
      onEvent(name, context) {
        if (name === boundary) {
          context.env[
            "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED"
          ] = "false";
        }
      },
    });

    await assert.rejects(() => h.runProgress());

    assert.equal(h.state.committed, false);
  });
}

test("mailbox configuration drift blocks progress", async () => {
  const h = progressHarness({
    onEvent(name, context) {
      if (name === "evidence") {
        context.config.mailbox = "changed@example.test";
      }
    },
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
});

test("authority expiration before mutation retains attempt", async () => {
  const h = progressHarness({
    onEvent(name, context) {
      if (name === "evidence") {
        context.state.now =
          (NOW_SECONDS + 3601) * 1000;
      }
    },
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 0);
  assert.equal(h.state.row.attemptReservationId, RES_A);
});

test("uncertain progress commit is not retried", async () => {
  const h = progressHarness({
    failAt: "commit",
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 1);

  assert.equal(
    h.state.events.filter(
      name => name === "commit"
    ).length,
    1
  );
});

test("substituted progress transaction return is rejected", async () => {
  const h = progressHarness({
    replaceCommitResult(result) {
      return Object.freeze({
        ...result,
        commitConfirmed: true,
      });
    },
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 1);
});

test("cancellation during progress commit yields no receipt", async () => {
  const h = progressHarness({
    abortAt: "commit",
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.committed, true);
});

test("post-commit expiration yields no authorized receipt", async () => {
  const h = progressHarness({
    onEvent(name, context) {
      if (name === "commit") {
        context.state.now =
          (NOW_SECONDS + 3601) * 1000;
      }
    },
  });

  await assert.rejects(() => h.runProgress());

  assert.equal(h.state.mutations.length, 1);
  assert.equal(h.state.committed, true);
});

test("progress writer cannot release scheduler ownership", async () => {
  const h = progressHarness();

  const result = await h.runProgress();

  assertProgress(result, "ready");

  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);

  for (const query of h.state.queries) {
    assert.doesNotMatch(
      query.text,
      /UPDATE\s+skipper_commercial_scheduler/i
    );
  }
});

test("progress receipt excludes correspondence and credentials", async () => {
  const h = progressHarness({
    processing: progressPersisted(),
  });

  const result = await h.runProgress();

  const serialized = JSON.stringify(result);

  for (const value of [
    "isolated-client",
    "isolated-secret",
    "member@example.test",
    "outbound101",
    "contentEncrypted",
  ]) {
    assert.ok(!serialized.includes(value));
  }
});

test("notification-enabled scope cannot acquire checkpoint while notification component is disabled",async()=>{
 const h=harness({env:{SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED:"false"}});
 await assert.rejects(h.run());assert.equal(h.state.mutations.length,0);
});
test("explicit notification-disabled scope can acquire checkpoint without notification component",async()=>{
 const h=harness({scope:scope({notificationsEnabled:false}),env:{SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED:"false"}});
 assertClaimed(await h.run());assert.equal(h.state.mutations.length,1);
});


test("opt-out atomically closes bounded conversation after verified incoming record", async () => {
  const h = progressHarness({
    suppressed: true,
    processing: progressPersisted({status:"bounded",discovered:2,remaining:1,nextCursor:progressCursor()}),
  });
  const result = await h.runProgress();
  assertProgress(result, "ready");
  assert.equal(result.suppressionScreened, true);
  assert.equal(result.suppressionPersisted, true);
  assert.equal(result.checkpoint.continuationReservationId, null);
  assert.equal(result.checkpoint.conversationAfterReservationId, RES_A);
  assert.equal(result.checkpoint.completedThreadCount, 1);
  assert.equal(result.checkpoint.persistedCount, 1);
  assert.ok(h.state.events.indexOf("message-ownership") < h.state.events.indexOf("suppression"));
  assert.ok(h.state.events.indexOf("suppression") < h.state.events.indexOf("progress"));
  assert.ok(h.state.events.indexOf("progress") < h.state.events.indexOf("commit"));
});

test("unconfirmed suppression cannot advance or release the durable scan attempt", async () => {
  const h = progressHarness({failAt:"suppression",processing:progressPersisted()});
  await assert.rejects(h.runProgress());
  assert.equal(h.state.events.includes("progress"), false);
  assert.equal(h.state.committed, false);
});

test("no active scope cannot bypass historical screening coverage", async () => {
  const h = harness({scope:Object.freeze({status:"none"}),failAt:"coverage"});
  await assert.rejects(h.run());
  assert.equal(h.state.committed, false);
  assert.equal(h.state.mutations.length, 0);
});
