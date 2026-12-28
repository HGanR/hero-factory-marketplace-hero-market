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
const OTHER_RUN = "55555555-5555-4555-8555-555555555555";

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
  "SKIPPER_CAMPAIGN_INCOMING_SCAN_EXECUTION_ENABLED",
];

const DENIED = Object.freeze({
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
});

const RESTRICTED = Object.freeze({
  ...DENIED,
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  automaticRetryAllowed: false,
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

const checkpointPolicy = load(
  compile("skipper-campaign-incoming-scan-checkpoint-policy"),
  {}
);

const progressPolicy = load(
  compile("skipper-campaign-incoming-scan-progress-policy"),
  {
    "./skipper-campaign-incoming-scan-checkpoint-policy":
      checkpointPolicy,
  }
);

const normalizer = load(
  compile("skipper-correspondence-identity"),
  {}
);

const stageCode = compile(
  "skipper-campaign-incoming-scan-stage"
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
    updatedAtUs: NOW_US - 2000000,
    scanCompletedAtUs: null,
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

function thread(overrides = {}) {
  return Object.freeze({
    reservationId: RES_A,
    registrationAttemptId: OTHER_RUN,
    registrationClaimId: SCAN,
    outreachRunId: OTHER_RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 7,
    memberId: 9,
    recipientEmail: "member@example.test",
    providerMessageId: "originalMessage",
    providerThreadId: "threadA",
    providerAcceptedAtMs: NOW_MS - 10000,
    ...overrides,
  });
}

function processing(reservationId, overrides = {}) {
  return Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    reservationId,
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
    automaticRetryAllowed: false,
    ...DENIED,
    ...overrides,
  });
}

function transform(options, name, value) {
  return options[name]
    ? options[name](value)
    : value;
}

function harness(options = {}) {
  const previous =
    options.checkpoint || checkpoint();

  const selectedScope =
    options.scope || scope();

  const threads = Object.freeze(
    options.threads || [thread()]
  );

  const continuation =
    checkpointPolicy
      .deriveSkipperCampaignIncomingScanContinuation(
        previous,
        RUN
      );

  const controller =
    new AbortController();

  const state = {
    events: [],
    now: NOW_MS,
    mode: "campaign",
    registrationEnabled: true,
    claimed: false,
    attempted: false,
    recorded: false,
    completed: false,
    checkpoint: previous,
    signal: null,
    env: {
      ADMIN_USERNAME: "isolated-executive",
      SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED: "true",
      ...Object.fromEntries(
        FLAGS.map(flag => [flag, "true"])
      ),
      ...options.env,
    },
    config: {
      clientId: "isolated-client",
      clientSecret: "isolated-secret",
      agentId: AGENT,
      mailbox: MAILBOX,
      redirectUri: "https://example.test/oauth",
      scopes: ["isolated-scope"],
    },
  };

  function event(name, signal) {
    state.events.push(name);

    if (signal) {
      assert.ok(signal instanceof AbortSignal);

      if (state.signal === null) {
        state.signal = signal;
      } else {
        assert.equal(signal, state.signal);
      }
    }

    options.onEvent?.(
      name,
      state,
      controller
    );

    if (options.failAt === name) {
      throw new Error(
        "Simulated workflow failure"
      );
    }
  }

  let claim;
  let selection;
  let attempt;
  let processed;

  const api = load(
    stageCode,
    {
      "node:crypto": crypto,

      "./skipper-campaign-registration-claim": {
        campaignRegistrationEnabled() {
          return state.registrationEnabled;
        },
      },

      "./skipper-campaign-registration-stage": {
        readSkipperCommercialExecutionMode() {
          return state.mode;
        },
      },

      "./skipper-google-config": {
        getSkipperGoogleConfig() {
          return state.config;
        },
      },

      "./skipper-correspondence-identity":
        normalizer,

      "./skipper-campaign-incoming-scan-checkpoint-policy":
        checkpointPolicy,

      "./skipper-campaign-conversation-selection": {
        async selectSkipperCampaignConversationPage(
          identity,
          cursor,
          signal
        ) {
          event("selection", signal);

          assert.equal(identity, RUN);

          assert.deepEqual(
            cursor,
            continuation.conversationCursor
          );

          assert.equal(state.claimed, true);

          selection = transform(
            options,
            "selectionTransform",
            Object.freeze({
              campaignRunId: RUN,
              page: Object.freeze({
                status: "selected",
                scope: selectedScope,
                threads,
                nextCursor: null,
                mailboxReadAuthorized: false,
                replyAuthorized: false,
                notificationAuthorized: false,
                transmissionAuthorized: false,
              }),
              commitConfirmed: true,
              selectionOnly: true,
              mailboxReadAuthorized: false,
              ...DENIED,
            })
          );

          return selection;
        },
      },

      "./skipper-campaign-incoming-scan-checkpoint-store": {
        async claimSkipperCampaignIncomingScan(
          identity,
          signal
        ) {
          event("claim", signal);

          assert.equal(identity, RUN);

          if (options.noScope) {
            return transform(
              options,
              "claimTransform",
              Object.freeze({
                status: "none",
                campaignRunId: RUN,
                commitConfirmed: true,
                ...RESTRICTED,
              })
            );
          }

          state.claimed = true;

          claim = transform(
            options,
            "claimTransform",
            Object.freeze({
              status: "claimed",
              campaignRunId: RUN,
              checkpoint: previous,
              continuation,
              commitConfirmed: true,
              ...RESTRICTED,
            })
          );

          return claim;
        },

        async markSkipperCampaignIncomingScanAttempt(
          reviewedClaim,
          reviewedSelection,
          signal
        ) {
          event("attempt", signal);

          assert.equal(reviewedClaim, claim);
          assert.equal(reviewedSelection, selection);

          const first = threads[0];

          state.checkpoint = Object.freeze({
            ...previous,
            checkpointVersion:
              previous.checkpointVersion + 1,
            attemptReservationId:
              first.reservationId,
            attemptThreadId:
              first.providerThreadId,
            updatedAtUs: NOW_US - 1000000,
          });

          state.attempted = true;

          attempt = transform(
            options,
            "attemptTransform",
            Object.freeze({
              status: "attempt_recorded",
              campaignRunId: RUN,
              checkpoint: state.checkpoint,
              reservationId: first.reservationId,
              providerThreadId: first.providerThreadId,
              conversationCursor:
                continuation.conversationCursor,
              candidateCursor:
                continuation.candidateCursor,
              attemptRecorded: true,
              commitConfirmed: true,
              ...RESTRICTED,
            })
          );

          return attempt;
        },

        async recordSkipperCampaignIncomingScanProgress(
          reviewedAttempt,
          reviewedSelection,
          reviewedProcessing,
          signal
        ) {
          event("progress", signal);

          assert.equal(
            reviewedAttempt,
            attempt
          );

          assert.equal(
            reviewedSelection,
            selection
          );

          assert.equal(
            reviewedProcessing,
            processed
          );

          const plan =
            progressPolicy
              .planSkipperCampaignIncomingScanProgress(
                reviewedAttempt,
                reviewedProcessing
              );

          assert.ok(
            plan,
            "Actual progress policy rejected fixture"
          );

          const adjusted = progressPolicy.planSkipperCampaignIncomingSuppressionProgress(plan, options.suppressed === true);
          state.checkpoint = Object.freeze({
            ...adjusted,
            updatedAtUs: NOW_US,
          });

          state.recorded = true;

          return transform(
            options,
            "progressTransform",
            Object.freeze({
              status: plan.expected.scanState,
              campaignRunId: RUN,
              checkpoint: state.checkpoint,
              examinedDelta: plan.examinedDelta,
              excludedDelta: plan.excludedDelta,
              contentNotConfirmedDelta:
                plan.contentNotConfirmedDelta,
              persistedDelta: plan.persistedDelta,
              persistedEvidenceVerified: true,
              suppressionScreened: plan.persistedDelta === 1,
              suppressionPersisted: options.suppressed === true,
              progressRecorded: true,
              scanCompleted: false,
              commitConfirmed: true,
              ...RESTRICTED,
            })
          );
        },

        async completeSkipperCampaignIncomingScan(
          reviewedClaim,
          reviewedSelection,
          signal
        ) {
          event("complete", signal);

          assert.equal(
            reviewedClaim,
            claim
          );

          assert.equal(
            reviewedSelection,
            selection
          );

          assert.equal(threads.length, 0);
          assert.equal(state.attempted, false);

          state.checkpoint = Object.freeze({
            ...previous,
            scanState: "complete",
            checkpointVersion:
              previous.checkpointVersion + 1,
            activeRunId: null,
            outcomeCode: "SCAN_COMPLETE",
            scanCompletedAtUs: NOW_US,
            updatedAtUs: NOW_US,
          });

          state.completed = true;

          return transform(
            options,
            "completionTransform",
            Object.freeze({
              status: "complete",
              campaignRunId: RUN,
              checkpoint: state.checkpoint,
              scanCompleted: true,
              commitConfirmed: true,
              ...RESTRICTED,
            })
          );
        },
      },

      "./skipper-campaign-incoming-thread-processing": {
        async processSkipperCampaignIncomingThread(
          reviewedSelection,
          reservationId,
          conversationCursor,
          candidateCursor,
          signal
        ) {
          event("processing", signal);

          assert.equal(
            reviewedSelection,
            selection
          );

          assert.equal(
            reservationId,
            threads[0].reservationId
          );

          assert.deepEqual(
            conversationCursor,
            continuation.conversationCursor
          );

          assert.deepEqual(
            candidateCursor,
            continuation.candidateCursor
          );

          assert.equal(state.attempted, true);
          assert.equal(attempt.commitConfirmed, true);

          processed = transform(
            options,
            "processingTransform",
            processing(
              reservationId,
              options.processing || {}
            )
          );

          return processed;
        },
      },

      "./skipper-campaign-incoming-scan-progress-policy": {
        planSkipperCampaignIncomingSuppressionProgress: progressPolicy.planSkipperCampaignIncomingSuppressionProgress,
        planSkipperCampaignIncomingScanProgress(
          reviewedAttempt,
          reviewedProcessing
        ) {
          event("plan");

          assert.equal(reviewedAttempt, attempt);
          assert.equal(reviewedProcessing, processed);

          return transform(
            options,
            "planTransform",
            progressPolicy
              .planSkipperCampaignIncomingScanProgress(
                reviewedAttempt,
                reviewedProcessing
              )
          );
        },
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
    controller,

    run(runId = RUN) {
      return api.runSkipperCampaignIncomingScanStage(
        runId,
        controller.signal
      );
    },
  };
}

function assertRestricted(result) {
  assert.ok(Object.isFrozen(result));

  for (const key of Object.keys(RESTRICTED)) {
    assert.equal(result[key], false, key);
  }

  assert.equal(
    Object.hasOwn(result, "checkpoint"),
    false
  );
}

test("disabled workflow defers without acquiring a checkpoint", async () => {
  const h = harness({
    env: {
      SKIPPER_CAMPAIGN_INCOMING_SCAN_EXECUTION_ENABLED:
        "false",
    },
  });

  const result = await h.run();

  assert.equal(result.status, "disabled");
  assert.equal(result.processed, 0);
  assert.equal(result.commitConfirmed, false);
  assert.equal(result.scanCompleted, false);

  assert.equal(
    result.nextPageToken,
    "CAMPAIGN_INCOMING_SCAN_PENDING"
  );

  assert.deepEqual(h.state.events, []);

  assertRestricted(result);
});

for (const flag of FLAGS) {
  test("disabled dependency prevents workflow: " + flag, async () => {
    const h = harness({
      env: { [flag]: "false" },
    });

    const result = await h.run();

    assert.equal(result.status, "disabled");
    assert.deepEqual(h.state.events, []);

    assertRestricted(result);
  });
}

for (const mode of ["pilot", "blocked"]) {
  test("mode isolation: " + mode, async () => {
    const h = harness();

    h.state.mode = mode;

    const result = await h.run();

    assert.equal(result.status, "disabled");
    assert.deepEqual(h.state.events, []);
  });
}

test("disabled registration prevents scan acquisition", async () => {
  const h = harness();

  h.state.registrationEnabled = false;

  const result = await h.run();

  assert.equal(result.status, "disabled");
  assert.deepEqual(h.state.events, []);
});

test("confirmed absence of campaign scope returns none", async () => {
  const h = harness({
    noScope: true,
  });

  const result = await h.run();

  assert.equal(result.status, "none");
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.scanCompleted, false);
  assert.equal(result.nextPageToken, null);

  assert.deepEqual(
    h.state.events,
    ["claim"]
  );

  assertRestricted(result);
});

test("empty selected page independently completes scan", async () => {
  const h = harness({
    threads: [],
  });

  const result = await h.run();

  assert.equal(result.status, "complete");
  assert.equal(result.scanCompleted, true);
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.nextPageToken, null);
  assert.equal(result.processed, 0);

  assert.deepEqual(h.state.events, [
    "claim",
    "selection",
    "complete",
  ]);

  assertRestricted(result);
});

test("processed conversation records ready, not scan completion", async () => {
  const h = harness();

  const result = await h.run();

  assert.equal(result.status, "ready");
  assert.equal(result.scanCompleted, false);
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.processed, 0);

  assert.equal(
    result.nextPageToken,
    "CAMPAIGN_INCOMING_SCAN_PENDING"
  );

  assert.deepEqual(h.state.events, [
    "claim",
    "selection",
    "attempt",
    "processing",
    "plan",
    "progress",
  ]);

  assert.equal(
    h.state.checkpoint.scanState,
    "ready"
  );

  assertRestricted(result);
});

test("single confirmed persistence is counted once", async () => {
  const h = harness({
    processing: {
      discovered: 1,
      examined: 1,
      persisted: 1,
      persistedRecordId: "d".repeat(64),
      persistenceCommitConfirmed: true,
    },
  });

  const result = await h.run();

  assert.equal(result.processed, 1);
  assert.equal(result.status, "ready");
  assert.equal(h.state.checkpoint.persistedCount, 1);

  assertRestricted(result);
});

test("exclusions do not inflate processed count", async () => {
  const h = harness({
    processing: {
      discovered: 3,
      examined: 3,
      excluded: 3,
    },
  });

  const result = await h.run();

  assert.equal(result.processed, 0);
  assert.equal(h.state.checkpoint.excludedCount, 3);
  assert.equal(h.state.checkpoint.examinedCount, 3);
});

test("only the first eligible conversation is processed", async () => {
  const h = harness({
    threads: [
      thread(),
      thread({
        reservationId: RES_B,
        providerThreadId: "threadB",
        memberId: 10,
      }),
    ],
  });

  await h.run();

  assert.equal(
    h.state.events.filter(
      name => name === "processing"
    ).length,
    1
  );

  assert.equal(
    h.state.checkpoint.conversationAfterReservationId,
    RES_A
  );
});

test("resumed candidate uses durable run-bound cursor", async () => {
  const h = harness({
    checkpoint: checkpoint({
      checkpointVersion: 4,
      conversationAfterReservationId: RES_A,
      continuationReservationId: RES_B,
      continuationThreadId: "threadB",
      afterProviderMessageId: "earlierMessage",
      afterInternalDateMs: NOW_MS - 1000,
      completedThreadCount: 1,
      examinedCount: 1,
      excludedCount: 1,
    }),

    threads: [
      thread({
        reservationId: RES_B,
        providerThreadId: "threadB",
      }),
    ],

    processing: {
      discovered: 2,
      examined: 1,
      excluded: 1,
    },
  });

  const result = await h.run();

  assert.equal(result.status, "ready");

  assert.equal(
    h.state.checkpoint.conversationAfterReservationId,
    RES_B
  );

  assert.equal(
    h.state.checkpoint.continuationReservationId,
    null
  );

  assert.equal(h.state.checkpoint.excludedCount, 2);
});

test("missing resumed conversation cannot complete scan", async () => {
  const h = harness({
    checkpoint: checkpoint({
      continuationReservationId: RES_A,
      continuationThreadId: "threadA",
      afterProviderMessageId: "earlierMessage",
      afterInternalDateMs: NOW_MS - 1000,
    }),

    threads: [],
  });

  await assert.rejects(() => h.run());

  assert.deepEqual(h.state.events, [
    "claim",
    "selection",
  ]);

  assert.equal(h.state.completed, false);
});

test("unconfirmed content commits review then rejects stage", async () => {
  const h = harness({
    processing: {
      discovered: 1,
      examined: 1,
      contentNotConfirmed: 1,
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.recorded, true);
  assert.equal(h.state.checkpoint.scanState, "review");
  assert.equal(h.state.checkpoint.activeRunId, RUN);

  assert.equal(
    h.state.checkpoint.attemptReservationId,
    RES_A
  );

  assert.ok(
    !h.state.events.includes("complete")
  );
});

for (const value of [
  null,
  "",
  "invalid",
  42,
  {},
  RUN + " ",
]) {
  test("invalid run rejected: " + JSON.stringify(value), async () => {
    const h = harness();

    await assert.rejects(
      () => h.run(value)
    );

    assert.deepEqual(h.state.events, []);
  });
}

test("pre-cancellation prevents all workflow operations", async () => {
  const h = harness();

  h.controller.abort();

  await assert.rejects(() => h.run());

  assert.deepEqual(h.state.events, []);
});

for (const [key, value] of [
  ["status", "disabled"],
  ["campaignRunId", OTHER_RUN],
  ["commitConfirmed", false],
  ["ownershipReleaseAllowed", true],
  ["automaticRetryAllowed", true],
  ["transmissionAuthorized", true],
  ["persistenceAuthorized", true],
  ["unexpectedField", true],
]) {
  test("reject altered acquisition receipt: " + key, async () => {
    const h = harness({
      claimTransform(result) {
        return Object.freeze({
          ...result,
          [key]: value,
        });
      },
    });

    await assert.rejects(() => h.run());

    assert.deepEqual(h.state.events, [
      "claim",
    ]);
  });
}

for (const [key, value] of [
  ["campaignRunId", OTHER_RUN],
  ["commitConfirmed", false],
  ["selectionOnly", false],
  ["mailboxReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test("reject altered selection receipt: " + key, async () => {
    const h = harness({
      selectionTransform(result) {
        return Object.freeze({
          ...result,
          [key]: value,
        });
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.attempted, false);
    assert.ok(!h.state.events.includes("processing"));
  });
}

for (const [key, value] of [
  ["campaignRequestId", OTHER_RUN],
  ["authorityGeneration", OTHER_RUN],
  ["authorizedBy", 8],
  ["scopeVerified", false],
  ["schedulerLockedInTransaction", false],
  ["expiresAt", NOW_SECONDS - 1],
  ["authorizedAfter", NOW_SECONDS + 1],
  ["ownershipReleaseAllowed", true],
]) {
  test("reject invalid selected scope: " + key, async () => {
    const h = harness({
      scope: scope({ [key]: value }),
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.attempted, false);
  });
}

for (const [key, value] of [
  ["status", "none"],
  ["campaignRunId", OTHER_RUN],
  ["reservationId", RES_B],
  ["providerThreadId", "otherThread"],
  ["attemptRecorded", false],
  ["commitConfirmed", false],
  ["persistenceAuthorized", true],
  ["transmissionAuthorized", true],
  ["automaticRetryAllowed", true],
  ["ownershipReleaseAllowed", true],
]) {
  test("invalid attempt cannot reach processing: " + key, async () => {
    const h = harness({
      attemptTransform(result) {
        return Object.freeze({
          ...result,
          [key]: value,
        });
      },
    });

    await assert.rejects(() => h.run());

    assert.ok(h.state.events.includes("attempt"));
    assert.ok(!h.state.events.includes("processing"));
  });
}

test("unconfirmed attempt result cannot trigger provider processing", async () => {
  const h = harness({
    attemptTransform() {
      return null;
    },
  });

  await assert.rejects(() => h.run());

  assert.ok(!h.state.events.includes("processing"));
});

test("missing processing receipt retains attempt for review", async () => {
  const h = harness({
    processingTransform() {
      return null;
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.attempted, true);
  assert.equal(h.state.recorded, false);

  assert.ok(!h.state.events.includes("progress"));
});

for (const overrides of [
  { campaignRunId: OTHER_RUN },
  { campaignRequestId: OTHER_RUN },
  { authorityGeneration: OTHER_RUN },
  { reservationId: RES_B },
  { examined: 6 },
  { persisted: 2 },
  { discovered: 251 },
  { discoveryConfirmed: false },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true },
]) {
  test("actual progress policy rejects invalid processing: " + JSON.stringify(overrides), async () => {
    const h = harness({
      processing: overrides,
    });

    await assert.rejects(() => h.run());

    assert.ok(h.state.events.includes("plan"));
    assert.ok(!h.state.events.includes("progress"));
  });
}

for (const [key, value] of [
  ["progressPlanOnly", false],
  ["persistedEvidenceVerified", true],
  ["commitConfirmed", true],
  ["campaignRunId", OTHER_RUN],
]) {
  test("invalid progress plan cannot reach writer: " + key, async () => {
    const h = harness({
      planTransform(plan) {
        return Object.freeze({
          ...plan,
          [key]: value,
        });
      },
    });

    await assert.rejects(() => h.run());

    assert.ok(!h.state.events.includes("progress"));
  });
}

for (const [key, value] of [
  ["status", "complete"],
  ["campaignRunId", OTHER_RUN],
  ["commitConfirmed", false],
  ["progressRecorded", false],
  ["persistedEvidenceVerified", false],
  ["suppressionScreened", true],
  ["suppressionPersisted", true],
  ["suppressionPersisted", "false"],
  ["scanCompleted", true],
  ["persistedDelta", 1],
  ["examinedDelta", 99],
  ["ownershipReleaseAllowed", true],
  ["automaticRetryAllowed", true],
  ["transmissionAuthorized", true],
]) {
  test("invalid committed progress receipt: " + key, async () => {
    const h = harness({
      progressTransform(result) {
        return Object.freeze({
          ...result,
          [key]: value,
        });
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.recorded, true);
    assert.ok(!h.state.events.includes("complete"));
  });
}

for (const [key, value] of [
  ["status", "ready"],
  ["campaignRunId", OTHER_RUN],
  ["scanCompleted", false],
  ["commitConfirmed", false],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test("invalid completion receipt cannot finish scan: " + key, async () => {
    const h = harness({
      threads: [],

      completionTransform(result) {
        return Object.freeze({
          ...result,
          [key]: value,
        });
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.completed, true);

    assert.ok(!h.state.events.includes("processing"));
  });
}

for (const stage of [
  "claim",
  "selection",
  "attempt",
  "processing",
  "plan",
  "progress",
  "complete",
]) {
  const options =
    stage === "complete"
      ? { threads: [] }
      : {};

  test("dependency failure does not retry: " + stage, async () => {
    const h = harness({
      ...options,
      failAt: stage,
    });

    await assert.rejects(() => h.run());

    assert.equal(
      h.state.events.filter(
        name => name === stage
      ).length,
      1
    );

    assert.equal(
      h.state.events.at(-1),
      stage
    );
  });

  test("cancellation prevents further workflow: " + stage, async () => {
    const h = harness({
      ...options,

      onEvent(name, state, controller) {
        if (name === stage) {
          controller.abort();
        }
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(
      h.state.events.at(-1),
      stage
    );
  });

  test("flag revocation stops workflow: " + stage, async () => {
    const h = harness({
      ...options,

      onEvent(name, state) {
        if (name === stage) {
          state.env[FLAGS.at(-1)] = "false";
        }
      },
    });

    await assert.rejects(() => h.run());

    assert.equal(
      h.state.events.at(-1),
      stage
    );
  });
}

test("mode transition prevents further execution", async () => {
  const h = harness({
    onEvent(name, state) {
      if (name === "attempt") {
        state.mode = "pilot";
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.ok(!h.state.events.includes("processing"));
});

test("configuration change prevents provider processing", async () => {
  const h = harness({
    onEvent(name, state) {
      if (name === "attempt") {
        state.config.clientSecret =
          "changed-isolated-secret";
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.ok(!h.state.events.includes("processing"));
});

test("executive identity change prevents further execution", async () => {
  const h = harness({
    onEvent(name, state) {
      if (name === "selection") {
        state.env.ADMIN_USERNAME =
          "different-executive";
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.attempted, false);
});

test("authorization expires after attempt commit", async () => {
  const h = harness({
    onEvent(name, state) {
      if (name === "attempt") {
        state.now += 4000000;
      }
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.attempted, true);
  assert.ok(!h.state.events.includes("processing"));
});

test("bounded workflow has no direct database or provider access", () => {
  const source = fs.readFileSync(
    path.join(
      DIR,
      "skipper-campaign-incoming-scan-stage.ts"
    ),
    "utf8"
  );

  assert.doesNotMatch(
    source,
    /\bfetch\s*\(/
  );

  assert.doesNotMatch(
    source,
    /\bwithSkipperCommercialDb\s*\(/
  );

  assert.doesNotMatch(
    source,
    /\btransaction\.execute\s*\(/
  );
});

function boundedCursor(overrides = {}) {
  return Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    reservationId: RES_A,
    providerThreadId: "threadA",
    afterProviderMessageId: "lastExaminedMessage",
    afterInternalDateMs: NOW_MS - 1000,
    ...overrides,
  });
}

test("five-message boundary preserves partial conversation", async () => {
  const h = harness({
    processing: {
      status: "bounded",
      discovered: 6,
      examined: 5,
      excluded: 5,
      remaining: 1,
      nextCursor: boundedCursor(),
    },
  });

  const result = await h.run();

  assert.equal(result.status, "ready");
  assert.equal(result.processed, 0);
  assert.equal(result.scanCompleted, false);

  assert.equal(h.state.checkpoint.examinedCount, 5);
  assert.equal(h.state.checkpoint.excludedCount, 5);
  assert.equal(h.state.checkpoint.completedThreadCount, 0);

  assert.equal(
    h.state.checkpoint.continuationReservationId,
    RES_A
  );

  assert.equal(
    h.state.checkpoint.afterProviderMessageId,
    "lastExaminedMessage"
  );

  assert.equal(
    h.state.checkpoint.conversationAfterReservationId,
    null
  );

  assertRestricted(result);
});

test("confirmed persistence can safely bound the current conversation", async () => {
  const h = harness({
    processing: {
      status: "bounded",
      discovered: 2,
      examined: 1,
      persisted: 1,
      remaining: 1,
      persistedRecordId: "d".repeat(64),
      persistenceCommitConfirmed: true,
      nextCursor: boundedCursor(),
    },
  });

  const result = await h.run();

  assert.equal(result.status, "ready");
  assert.equal(result.processed, 1);
  assert.equal(result.scanCompleted, false);

  assert.equal(
    h.state.checkpoint.persistedCount,
    1
  );

  assert.equal(
    h.state.checkpoint.continuationReservationId,
    RES_A
  );

  assertRestricted(result);
});

test("bounded unconfirmed content preserves reconciliation hold", async () => {
  const h = harness({
    processing: {
      status: "bounded",
      discovered: 6,
      examined: 5,
      excluded: 4,
      contentNotConfirmed: 1,
      remaining: 1,
      nextCursor: boundedCursor(),
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.recorded, true);
  assert.equal(h.state.checkpoint.scanState, "review");
  assert.equal(h.state.checkpoint.activeRunId, RUN);

  assert.equal(
    h.state.checkpoint.attemptReservationId,
    RES_A
  );
});

test("bounded result without cursor cannot record progress", async () => {
  const h = harness({
    processing: {
      status: "bounded",
      discovered: 6,
      examined: 5,
      excluded: 5,
      remaining: 1,
      nextCursor: null,
    },
  });

  await assert.rejects(() => h.run());

  assert.ok(h.state.events.includes("plan"));
  assert.ok(!h.state.events.includes("progress"));
});

test("altered committed progress accounting rejected", async () => {
  const h = harness({
    progressTransform(result) {
      return Object.freeze({
        ...result,
        checkpoint: Object.freeze({
          ...result.checkpoint,
          completedThreadCount:
            result.checkpoint.completedThreadCount + 1,
        }),
      });
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.recorded, true);
  assert.ok(!h.state.events.includes("complete"));
});

test("completion cannot alter historical conversation accounting", async () => {
  const h = harness({
    threads: [],

    completionTransform(result) {
      return Object.freeze({
        ...result,
        checkpoint: Object.freeze({
          ...result.checkpoint,
          completedThreadCount:
            result.checkpoint.completedThreadCount + 1,
        }),
      });
    },
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.completed, true);
});

test("authorized notification path disabled stops before provider processing",async()=>{
 const h=harness({env:{SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED:"false"}});
 await assert.rejects(h.run());assert.equal(h.state.attempted,false);assert.equal(h.state.recorded,false);
});

test("suppression closes a bounded conversation rather than continuing to read it", async () => {
  const h = harness({suppressed:true,processing:{
    status:"bounded",discovered:2,examined:1,persisted:1,remaining:1,
    persistedRecordId:"d".repeat(64),persistenceCommitConfirmed:true,nextCursor:boundedCursor(),
  }});
  const result = await h.run();
  assert.equal(result.status,"ready");
  assert.equal(h.state.checkpoint.continuationReservationId,null);
  assert.equal(h.state.checkpoint.conversationAfterReservationId,RES_A);
  assert.equal(h.state.checkpoint.completedThreadCount,1);
  assert.equal(h.state.checkpoint.persistedCount,1);
  assertRestricted(result);
});

test("verified persistence without committed screening proof cannot proceed", async () => {
  const h = harness({processing:{
    status:"bounded",discovered:2,examined:1,persisted:1,remaining:1,
    persistedRecordId:"d".repeat(64),persistenceCommitConfirmed:true,nextCursor:boundedCursor(),
  },progressTransform(receipt){return Object.freeze({...receipt,suppressionScreened:false});}});
  await assert.rejects(h.run());
  assert.equal(h.state.recorded,true);
  assert.ok(!h.state.events.includes("complete"));
});
