const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");

const DIR = path.resolve(
  "src/lib/executive-agent"
);

const REQUEST = "11111111-1111-4111-8111-111111111111";
const GENERATION = "22222222-2222-4222-8222-222222222222";
const SCAN = "33333333-3333-4333-8333-333333333333";
const RUN = "44444444-4444-4444-8444-444444444444";
const OLD_RUN = "55555555-5555-4555-8555-555555555555";

const RES_A = "skipper-" + "a".repeat(64);
const RES_B = "skipper-" + "b".repeat(64);

const NOW_MS = 1800000000000;
const NOW_US = NOW_MS * 1000;
const NOW_SECONDS = NOW_MS / 1000;

const MAILBOX = "skipper@example.test";
const AGENT = "isolated-agent";

const MAILBOX_KEY = crypto
  .createHash("sha256")
  .update(MAILBOX, "utf8")
  .digest("hex");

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

const DENIED = Object.freeze({
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
});

const RESTRICTED = Object.freeze({
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  automaticRetryAllowed: false,
  ...DENIED,
});

function compile(name) {
  const filename = path.join(DIR, name + ".ts");

  return ts.transpileModule(
    fs.readFileSync(filename, "utf8"),
    {
      fileName: filename,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }
  ).outputText;
}

function load(code, dependencies, globals = {}) {
  if (globals.process?.env) {
    dependencies = {
      ...dependencies,
      "./skipper-campaign-database-binding":
        require("./skipper-campaign-database-binding-fixture.cjs")(globals.process.env),
    };
  }

  const module = { exports: {} };

  const execute = new Function(
    "require",
    "module",
    "exports",
    "process",
    "Date",
    code
  );

  execute(
    name => {
      if (name === "server-only") return {};

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies,
          name
        )
      ) return dependencies[name];

      throw new Error("Unexpected import: " + name);
    },
    module,
    module.exports,
    globals.process || process,
    globals.Date || Date
  );

  return module.exports;
}

function unexpected() {
  throw new Error("Unexpected execution capability");
}

const policy = load(
  compile("skipper-campaign-incoming-scan-checkpoint-policy"),
  {}
);

const normalizer = load(
  compile("skipper-correspondence-identity"),
  {}
);

const storeCode = compile(
  "skipper-campaign-incoming-scan-checkpoint-store"
);

function checkpoint(overrides = {}) {
  return Object.freeze({
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    scanId: SCAN,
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
    scanStartedAtUs: NOW_US - 10000000,
    scanCompletedAtUs: null,
    updatedAtUs: NOW_US - 1000000,
    ...overrides,
  });
}

function scope(overrides = {}) {
  return Object.freeze({
    status: "selected",
    campaignRunId: RUN,
    stage: "incoming_sync",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    initialAuthorityGeneration: GENERATION,
    authorizedBy: 7,
    authorizedAfter: NOW_SECONDS - 30,
    expiresAt: NOW_SECONDS + 3570,
    durationHours: 1,
    repliesEnabled: true,
    notificationsEnabled: true,
    scopeVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    commitConfirmed: false,
    ...DENIED,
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
    recoveryAuthorized: false,
    commitConfirmed: false,
    ...DENIED,
    ...overrides,
  });
}

function page(selectedScope, overrides = {}) {
  return Object.freeze({
    status: "selected",
    scope: selectedScope,
    threads: Object.freeze([]),
    nextCursor: null,
    mailboxReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ...overrides,
  });
}

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(
    object, key
  );
}

function harness(options = {}) {
  const previous =
    options.checkpoint || checkpoint();

  const selectedScope =
    options.selectedScope || scope();

  const continuation =
    policy.deriveSkipperCampaignIncomingScanContinuation(
      previous, RUN
    );

  const claim = Object.freeze({
    status: "claimed",
    campaignRunId: RUN,
    checkpoint: previous,
    continuation,
    commitConfirmed: true,
    ...RESTRICTED,
  });

  const selection = Object.freeze({
    campaignRunId: RUN,
    page: page(selectedScope),
    commitConfirmed: true,
    selectionOnly: true,
    mailboxReadAuthorized: false,
    ...DENIED,
  });

  const controller = new AbortController();

  const state = {
    row: previous,
    events: [],
    queries: [],
    mutations: 0,
    commits: 0,
    rollbacks: 0,
    now: NOW_MS,
    registrationEnabled: true,
    env: {
      ADMIN_USERNAME: "isolated-executive",
      ...Object.fromEntries(
        FLAGS.map(flag => [flag, "true"])
      ),
      ...options.env,
    },
    config: {
      clientId: "isolated-client",
      clientSecret: "isolated-secret",
      mailbox: MAILBOX,
      agentId: AGENT,
      redirectUri: "https://example.test/oauth",
      scopes: ["isolated-scope"],
    },
  };

  function event(name) {
    state.events.push(name);

    if (options.onEvent) {
      options.onEvent(
        name, state, controller
      );
    }

    if (options.failAt === name) {
      throw new Error(
        "Simulated dependency failure"
      );
    }
  }

  const transaction = {
    async execute(query) {
      state.queries.push(query);

      const text = query.text;

      if (
        /UPDATE\s+skipper_campaign_incoming_scan_checkpoints/i
          .test(text)
      ) {
        event("mutation");

        state.mutations++;

        assert.deepEqual(query.values, [
          previous.checkpointVersion + 1,
          previous.campaignRequestId,
          previous.authorityGeneration,
          previous.scanId,
          previous.checkpointVersion,
          RUN,
          RUN,
          previous.mailboxKey,
          previous.agentId,
          previous.authorizedBy,
          previous.conversationAfterReservationId,
        ]);

        state.row = {
          ...state.row,
          scanState: "complete",
          checkpointVersion:
            previous.checkpointVersion + 1,
          activeRunId: null,
          outcomeCode: "SCAN_COMPLETE",
          scanCompletedAtUs: NOW_US,
          updatedAtUs: NOW_US,
        };

        return has(options, "mutationResult")
          ? options.mutationResult
          : [{ affectedRows: 1 }];
      }

      if (
        /FROM\s+skipper_campaign_incoming_correspondence/i
          .test(text)
      ) {
        event("persistence");

        assert.deepEqual(query.values, [RUN]);

        assert.match(
          text,
          /LIMIT\s+1\s+FOR UPDATE/i
        );

        return has(options, "persistenceResult")
          ? options.persistenceResult
          : [[]];
      }

      if (
        /scanState IN \('running', 'review'\)/i
          .test(text)
      ) {
        event("holds");

        assert.deepEqual(query.values, [
          REQUEST,
          GENERATION,
        ]);

        return has(options, "holdsResult")
          ? options.holdsResult
          : [[]];
      }

      if (
        /FROM\s+skipper_campaign_incoming_scan_checkpoints/i
          .test(text)
      ) {
        const readingBack =
          state.mutations > 0;

        event(
          readingBack
            ? "readback"
            : "checkpoint"
        );

        assert.deepEqual(query.values, [
          REQUEST,
          GENERATION,
        ]);

        assert.match(
          text,
          /LIMIT\s+2\s+FOR UPDATE/i
        );

        if (
          !readingBack &&
          has(options, "checkpointResult")
        ) return options.checkpointResult;

        if (
          readingBack &&
          has(options, "readbackResult")
        ) return options.readbackResult;

        if (
          readingBack &&
          options.readbackTransform
        ) return [[
          options.readbackTransform(state.row)
        ]];

        let row = state.row;

        if (options.numericStrings) {
          row = Object.fromEntries(
            Object.entries(row).map(
              ([key, value]) => [
                key,
                typeof value === "number"
                  ? String(value)
                  : value,
              ]
            )
          );
        }

        return [[row]];
      }

      return unexpected();
    },
  };

  const db = {
    async transaction(callback) {
      event("begin");

      const before = state.row;

      let result;

      try {
        result = await callback(transaction);
      } catch (error) {
        state.row = before;
        state.rollbacks++;
        state.events.push("rollback");
        throw error;
      }

      state.commits++;

      assert.equal(
        result.scanCompletedInTransaction,
        true
      );

      assert.equal(
        result.commitConfirmed,
        false
      );

      event("commit");

      return options.commitTransform
        ? options.commitTransform(result)
        : result;
    },
  };

  const store = load(
    storeCode,
    {
      "node:crypto": crypto,

      "drizzle-orm": {
        sql(strings, ...values) {
          return {
            text: strings.join("?"),
            values,
          };
        },
      },

      "./skipper-commercial-db": {
        async withSkipperCommercialDb(
          callback,
          signal
        ) {
          event("connection");

          assert.ok(signal instanceof AbortSignal);

          return callback(db);
        },
      },

      "./skipper-campaign-registration-claim": {
        campaignRegistrationEnabled() {
          return state.registrationEnabled;
        },
      },

      "./skipper-google-config": {
        getSkipperGoogleConfig() {
          return state.config;
        },
      },

      "./skipper-correspondence-identity":
        normalizer,

      "./skipper-campaign-incoming-execution-fence": {
        async inspectLockedSkipperCampaignIncomingExecutionFence(
          tx, run, stage, signal
        ) {
          event("fence");

          assert.equal(tx, transaction);
          assert.equal(run, RUN);
          assert.equal(stage, "incoming_sync");
          assert.ok(signal instanceof AbortSignal);

          return has(options, "fence")
            ? options.fence
            : fence();
        },
      },

      "./skipper-campaign-incoming-scope": {
        async inspectLockedSkipperCampaignIncomingScope(
          tx, run, stage, signal
        ) {
          event("scope");

          assert.equal(tx, transaction);
          assert.equal(run, RUN);
          assert.equal(stage, "incoming_sync");
          assert.ok(signal instanceof AbortSignal);

          return has(options, "lockedScope")
            ? options.lockedScope
            : Object.freeze({
                ...selectedScope
              });
        },
      },

      "./skipper-campaign-conversation-threads": {
        async inspectLockedSkipperCampaignConversationThreads(
          tx, run, cursor, signal
        ) {
          event("selection");

          assert.equal(tx, transaction);
          assert.equal(run, RUN);
          assert.ok(signal instanceof AbortSignal);

          assert.deepEqual(
            cursor,
            continuation.conversationCursor
          );

          return has(options, "freshPage")
            ? options.freshPage
            : page(Object.freeze({
                ...selectedScope
              }));
        },
      },

      "./skipper-campaign-incoming-scan-checkpoint-policy":
        policy,

      "./skipper-campaign-incoming-scan-progress-policy": {
        planSkipperCampaignIncomingScanProgress:
          unexpected,
      },

      "./skipper-campaign-incoming-suppression": {
        screenLockedSkipperCampaignIncomingSuppression:
          unexpected,

        async assertLockedSkipperCampaignIncomingSuppressionCoverage(
          tx, runId, reviewedScope, signal
        ) {
          assert.equal(tx, transaction);
          assert.equal(runId, RUN);
          assert.ok(signal instanceof AbortSignal);
          signal.throwIfAborted();

          assert.equal(reviewedScope.status, "selected");
          assert.equal(
            reviewedScope.campaignRequestId,
            selectedScope.campaignRequestId
          );

          if (
            state.env.SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED !== "true"
          ) {
            throw new Error("Suppression coverage disabled");
          }

          if (options.coverageFailure === true) {
            throw new Error("Suppression coverage unavailable");
          }

          if (has(options, "coverageResult")) {
            return options.coverageResult;
          }

          return Object.freeze({
            campaignRunId: runId,
            campaignRequestId:
              reviewedScope.campaignRequestId,
            suppressionCoverageVerified: true,
            commitConfirmed: false,
            automaticRetryAllowed: false,
            ...DENIED,
          });
        },
      },

      "./skipper-campaign-incoming-scan-persistence-evidence": {
        inspectLockedSkipperCampaignIncomingScanPersistenceEvidence:
          unexpected,
      },
    },
    {
      process: { env: state.env },

      Date: class extends Date {
        static now() {
          return state.now;
        }
      },
    }
  );

  return {
    state,
    claim,
    selection,
    controller,

    run(
      reviewedClaim = claim,
      reviewedSelection = selection
    ) {
      return store.completeSkipperCampaignIncomingScan(
        reviewedClaim,
        reviewedSelection,
        controller.signal
      );
    },
  };
}

function assertRestricted(result) {
  for (const key of Object.keys(RESTRICTED)) {
    assert.equal(result[key], false, key);
  }
}

async function rejectWithoutMutation(
  h,
  claim = h.claim,
  selection = h.selection
) {
  await assert.rejects(
    () => h.run(claim, selection)
  );

  assert.equal(h.state.mutations, 0);
  assert.equal(h.state.commits, 0);
  assert.equal(h.state.row.scanState, "running");
}

test("fresh empty scan completes transactionally", async () => {
  const h = harness();
  const receipt = await h.run();

  assert.equal(receipt.status, "complete");
  assert.equal(receipt.campaignRunId, RUN);
  assert.equal(receipt.scanCompleted, true);
  assert.equal(receipt.commitConfirmed, true);
  assert.equal(receipt.checkpoint.scanState, "complete");
  assert.equal(receipt.checkpoint.activeRunId, null);
  assert.equal(receipt.checkpoint.lastRunId, RUN);
  assert.equal(receipt.checkpoint.checkpointVersion, 2);
  assert.equal(receipt.checkpoint.outcomeCode, "SCAN_COMPLETE");

  assert.ok(Object.isFrozen(receipt));
  assert.ok(Object.isFrozen(receipt.checkpoint));

  assertRestricted(receipt);

  assert.deepEqual(h.state.events, [
    "connection",
    "begin",
    "fence",
    "scope",
    "holds",
    "checkpoint",
    "selection",
    "persistence",
    "mutation",
    "readback",
    "commit",
  ]);

  assert.equal(h.state.mutations, 1);
  assert.equal(h.state.commits, 1);
});

test("resumed scan preserves completed conversation accounting", async () => {
  const previous = checkpoint({
    checkpointVersion: 9,
    conversationAfterReservationId: RES_A,
    completedThreadCount: 3,
    examinedCount: 5,
    excludedCount: 3,
    persistedCount: 2,
  });

  const h = harness({ checkpoint: previous });
  const result = await h.run();

  assert.equal(result.checkpoint.checkpointVersion, 10);

  for (const key of [
    "scanId",
    "conversationAfterReservationId",
    "completedThreadCount",
    "examinedCount",
    "excludedCount",
    "persistedCount",
    "scanStartedAtUs",
  ]) {
    assert.equal(
      result.checkpoint[key],
      previous[key]
    );
  }

  assertRestricted(result);
});

test("canonical database numeric strings accepted", async () => {
  const result = await harness({
    numericStrings: true,
  }).run();

  assert.equal(result.scanCompleted, true);
});

test("completed checkpoint cannot reconstruct continuation", async () => {
  const result = await harness().run();

  assert.equal(
    policy.deriveSkipperCampaignIncomingScanContinuation(
      result.checkpoint,
      RUN
    ),
    null
  );
});

for (const flag of FLAGS) {
  test("disabled flag blocks completion: " + flag, async () => {
    const h = harness({
      env: { [flag]: "false" },
    });

    await rejectWithoutMutation(h);
    assert.deepEqual(h.state.events, []);
  });
}

test("registration interlock blocks completion", async () => {
  const h = harness();

  h.state.registrationEnabled = false;

  await rejectWithoutMutation(h);

  assert.deepEqual(h.state.events, []);
});

test("missing executive identity blocks completion", async () => {
  const h = harness({
    env: { ADMIN_USERNAME: "" },
  });

  await rejectWithoutMutation(h);
});

test("pre-cancellation performs no database access", async () => {
  const h = harness();

  h.controller.abort();

  await rejectWithoutMutation(h);

  assert.deepEqual(h.state.events, []);
});

for (const [key, value] of [
  ["status", "none"],
  ["status", "disabled"],
  ["commitConfirmed", false],
  ["campaignRunId", OLD_RUN],
  ["mailboxReadAuthorized", true],
  ["persistenceAuthorized", true],
  ["automaticRetryAllowed", true],
  ["ownershipReleaseAllowed", true],
  ["transmissionAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["unexpectedField", true],
]) {
  test("reject altered claim: " + key, async () => {
    const h = harness();

    await rejectWithoutMutation(
      h,
      Object.freeze({
        ...h.claim,
        [key]: value,
      })
    );

    assert.deepEqual(h.state.events, []);
  });
}

for (const [label, overrides] of [
  ["active attempt", {
    attemptReservationId: RES_A,
    attemptThreadId: "threadA",
  }],
  ["partial continuation", {
    continuationReservationId: RES_B,
    continuationThreadId: "threadB",
    afterProviderMessageId: "messageB",
    afterInternalDateMs: NOW_MS - 1000,
  }],
  ["unconfirmed content", {
    examinedCount: 1,
    contentNotConfirmedCount: 1,
  }],
  ["version overflow", {
    checkpointVersion: Number.MAX_SAFE_INTEGER,
  }],
  ["different active run", {
    activeRunId: OLD_RUN,
    lastRunId: OLD_RUN,
  }],
  ["different mailbox", {
    mailboxKey: "b".repeat(64),
  }],
  ["different agent", {
    agentId: "other-agent",
  }],
]) {
  test("reject unresolved checkpoint: " + label, async () => {
    const h = harness({
      checkpoint: checkpoint(overrides),
    });

    await rejectWithoutMutation(h);
  });
}

test("mutable claim rejected", async () => {
  const h = harness();

  await rejectWithoutMutation(
    h, { ...h.claim }
  );
});

test("claim accessor is not evaluated", async () => {
  const h = harness();
  const claim = { ...h.claim };

  let evaluated = false;

  Object.defineProperty(
    claim,
    "campaignRunId",
    {
      enumerable: true,
      get() {
        evaluated = true;
        return RUN;
      },
    }
  );

  await rejectWithoutMutation(
    h, Object.freeze(claim)
  );

  assert.equal(evaluated, false);
});

for (const [key, value] of [
  ["scanId", OLD_RUN],
  ["campaignRunId", OLD_RUN],
  ["checkpointVersion", 99],
  ["commitConfirmed", true],
  ["persistenceAuthorized", true],
  ["automaticRetryAllowed", true],
]) {
  test("reject substituted continuation: " + key, async () => {
    const h = harness();

    await rejectWithoutMutation(
      h,
      Object.freeze({
        ...h.claim,
        continuation: Object.freeze({
          ...h.claim.continuation,
          [key]: value,
        }),
      })
    );
  });
}

for (const [key, value] of [
  ["commitConfirmed", false],
  ["selectionOnly", false],
  ["campaignRunId", OLD_RUN],
  ["mailboxReadAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
]) {
  test("reject substituted selection: " + key, async () => {
    const h = harness();

    await rejectWithoutMutation(
      h,
      h.claim,
      Object.freeze({
        ...h.selection,
        [key]: value,
      })
    );
  });
}

for (const [label, replacement] of [
  ["no active scope", Object.freeze({
    status: "none",
    threads: Object.freeze([]),
    nextCursor: null,
    mailboxReadAuthorized: false,
  })],
  ["disabled scope", Object.freeze({
    status: "disabled",
    threads: Object.freeze([]),
    nextCursor: null,
    mailboxReadAuthorized: false,
  })],
  ["nonempty page", page(scope(), {
    threads: Object.freeze([{}]),
  })],
  ["continuation remains", page(scope(), {
    nextCursor: Object.freeze({
      campaignRequestId: REQUEST,
      authorityGeneration: GENERATION,
      afterReservationId: RES_A,
    }),
  })],
  ["mutable thread array", page(scope(), {
    threads: [],
  })],
]) {
  test("reject initial false exhaustion: " + label, async () => {
    const h = harness();

    await rejectWithoutMutation(
      h,
      h.claim,
      Object.freeze({
        ...h.selection,
        page: replacement,
      })
    );

    assert.deepEqual(h.state.events, []);
  });

  test("reject locked false exhaustion: " + label, async () => {
    const h = harness({
      freshPage: replacement,
    });

    await rejectWithoutMutation(h);

    assert.ok(
      h.state.events.includes("selection")
    );

    assert.ok(
      !h.state.events.includes("persistence")
    );
  });
}

for (const [key, value] of [
  ["runId", OLD_RUN],
  ["stage", "incoming_replies"],
  ["ownershipVerified", false],
  ["schedulerLockedInTransaction", false],
  ["incomingReadAuthorized", true],
  ["recoveryAuthorized", true],
  ["commitConfirmed", true],
  ["ownershipReleaseAllowed", true],
]) {
  test("reject substituted scheduler fence: " + key, async () => {
    const h = harness({
      fence: fence({ [key]: value }),
    });

    await rejectWithoutMutation(h);

    assert.ok(
      !h.state.events.includes("scope")
    );
  });
}

for (const [key, value] of [
  ["campaignRequestId", OLD_RUN],
  ["authorityGeneration", OLD_RUN],
  ["authorizedBy", 8],
  ["expiresAt", NOW_SECONDS + 300],
  ["repliesEnabled", false],
  ["notificationsEnabled", false],
  ["scopeVerified", false],
  ["commitConfirmed", true],
]) {
  test("reject substituted locked scope: " + key, async () => {
    const h = harness({
      lockedScope: scope({ [key]: value }),
    });

    await rejectWithoutMutation(h);

    assert.ok(
      !h.state.events.includes("holds")
    );
  });
}

test("expired authorization rejected", async () => {
  const h = harness({
    selectedScope: scope({
      expiresAt: NOW_SECONDS - 1,
    }),
  });

  await rejectWithoutMutation(h);
});

test("unresolved checkpoint from another campaign blocks completion", async () => {
  const h = harness({
    holdsResult: [[{ blocked: 1 }]],
  });

  await rejectWithoutMutation(h);

  assert.ok(
    !h.state.events.includes("checkpoint")
  );
});

for (const value of [
  undefined, null, {}, [null],
  [[{}]], [[null]],
]) {
  test("reject ambiguous persistence result: " + JSON.stringify(value), async () => {
    const h = harness({
      persistenceResult: value,
    });

    await rejectWithoutMutation(h);

    assert.ok(
      h.state.events.includes("persistence")
    );
  });
}

for (const [key, value] of [
  ["checkpointVersion", 2],
  ["scanId", OLD_RUN],
  ["conversationAfterReservationId", RES_A],
  ["attemptReservationId", RES_A],
  ["updatedAtUs", NOW_US],
  ["activeRunId", OLD_RUN],
]) {
  test("reject stale durable checkpoint: " + key, async () => {
    const h = harness({
      checkpointResult: [[
        checkpoint({ [key]: value }),
      ]],
    });

    await rejectWithoutMutation(h);

    assert.ok(
      !h.state.events.includes("selection")
    );
  });
}

for (const value of [
  undefined,
  null,
  false,
  true,
  0,
  2,
  -1,
  1.5,
  "1",
  NaN,
  Infinity,
]) {
  test("ambiguous mutation rolls back: " + String(value), async () => {
    const h = harness({
      mutationResult: [
        { affectedRows: value }
      ],
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.mutations, 1);
    assert.equal(h.state.commits, 0);
    assert.equal(h.state.rollbacks, 1);
    assert.equal(
      h.state.row.scanState,
      "running"
    );
  });
}

for (const [key, value] of [
  ["checkpointVersion", 99],
  ["scanId", OLD_RUN],
  ["scanState", "ready"],
  ["activeRunId", RUN],
  ["outcomeCode", "SCAN_BOUNDED"],
  ["scanStartedAtUs", NOW_US - 20000000],
  ["scanCompletedAtUs", null],
  ["scanCompletedAtUs", NOW_US - 2000000],
  ["updatedAtUs", NOW_US - 2000000],
  ["conversationAfterReservationId", RES_A],
  ["completedThreadCount", 1],
]) {
  test("reject altered completion readback: " + key, async () => {
    const h = harness({
      readbackTransform(row) {
        return { ...row, [key]: value };
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.mutations, 1);
    assert.equal(h.state.commits, 0);
    assert.equal(h.state.rollbacks, 1);
  });
}

for (const stage of [
  "fence",
  "scope",
  "holds",
  "checkpoint",
  "selection",
  "persistence",
  "mutation",
  "readback",
]) {
  test("dependency failure at " + stage, async () => {
    const h = harness({
      failAt: stage,
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.commits, 0);
    assert.equal(h.state.rollbacks, 1);
    assert.equal(
      h.state.row.scanState,
      "running"
    );
  });

  test("cancellation at " + stage, async () => {
    const h = harness({
      onEvent(name, state, controller) {
        if (name === stage) {
          controller.abort();
        }
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.commits, 0);
    assert.equal(h.state.rollbacks, 1);
    assert.equal(
      h.state.row.scanState,
      "running"
    );
  });

  test("execution flag change at " + stage, async () => {
    const h = harness({
      onEvent(name, state) {
        if (name === stage) {
          state.env[FLAGS[0]] = "false";
        }
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.commits, 0);
    assert.equal(h.state.rollbacks, 1);
  });
}

test("mailbox configuration change prevents completion", async () => {
  const h = harness({
    onEvent(name, state) {
      if (name === "selection") {
        state.config.mailbox =
          "other@example.test";
      }
    },
  });

  await rejectWithoutMutation(h);
});

test("authorization expiration during selection prevents completion", async () => {
  const h = harness({
    onEvent(name, state) {
      if (name === "selection") {
        state.now += 4000000;
      }
    },
  });

  await rejectWithoutMutation(h);
});

test("substituted commit result cannot confirm completion", async () => {
  const h = harness({
    commitTransform(result) {
      return Object.freeze({ ...result });
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.commits, 1);
  assert.equal(h.state.mutations, 1);
  assert.equal(h.state.row.scanState, "complete");
});

test("commit acknowledgement failure never retries", async () => {
  const h = harness({
    failAt: "commit",
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.commits, 1);
  assert.equal(h.state.mutations, 1);

  assert.equal(
    h.state.events.filter(
      name => name === "connection"
    ).length,
    1
  );
});

test("cancellation after commit cannot return confirmation", async () => {
  const h = harness({
    onEvent(name, state, controller) {
      if (name === "commit") {
        controller.abort();
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.commits, 1);
  assert.equal(h.state.mutations, 1);
});

test("committed scan cannot be completed again using stale claim", async () => {
  const h = harness();

  await h.run();

  await assert.rejects(() => h.run());

  assert.equal(h.state.commits, 1);
  assert.equal(h.state.mutations, 1);
});


test("missing suppression coverage blocks completion", async () => {
  await rejectWithoutMutation(
    harness({ coverageResult: null })
  );
});

test("unavailable suppression coverage blocks completion", async () => {
  await rejectWithoutMutation(
    harness({ coverageFailure: true })
  );
});

for (const [name, overrides] of [
  ["unverified coverage", {
    suppressionCoverageVerified: false
  }],
  ["incorrect campaign request", {
    campaignRequestId: OLD_RUN
  }],
  ["incorrect campaign run", {
    campaignRunId: OLD_RUN
  }],
  ["premature commit confirmation", {
    commitConfirmed: true
  }],
  ["automatic retry authorization", {
    automaticRetryAllowed: true
  }],
  ["reply authorization", {
    replyAuthorized: true
  }],
  ["notification authorization", {
    notificationAuthorized: true
  }],
  ["transmission authorization", {
    transmissionAuthorized: true
  }],
  ["ownership release authorization", {
    ownershipReleaseAllowed: true
  }]
]) {
  test(`suppression coverage rejects ${name}`, async () => {
    const coverage = Object.freeze({
      campaignRunId: RUN,
      campaignRequestId: REQUEST,
      suppressionCoverageVerified: true,
      commitConfirmed: false,
      automaticRetryAllowed: false,
      ...DENIED,
      ...overrides,
    });

    await rejectWithoutMutation(
      harness({ coverageResult: coverage })
    );
  });
}

test("mutable suppression evidence blocks completion", async () => {
  await rejectWithoutMutation(
    harness({
      coverageResult: {
        campaignRunId: RUN,
        campaignRequestId: REQUEST,
        suppressionCoverageVerified: true,
        commitConfirmed: false,
        automaticRetryAllowed: false,
        ...DENIED,
      }
    })
  );
});
