const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");

const root = "src/lib/executive-agent/";

const runId =
  "11111111-1111-4111-8111-111111111111";

function compile(name, dependencies, env) {
  const source = fs.readFileSync(
    root + name + ".ts",
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS
    }
  }).outputText;

  const exportsObject = {};

  vm.runInNewContext(compiled, {
    exports: exportsObject,
    process: { env },
    AbortSignal,
    require(name) {
      if (name === "server-only") return {};

      if (!Object.hasOwn(dependencies, name)) {
        throw new Error("Unexpected dependency: " + name);
      }

      return dependencies[name];
    }
  });

  return exportsObject;
}

function fixture(options = {}) {
  const calls = [];
  const finalized = [];
  let mode = options.mode ?? "campaign";
  let campaignEnabled = options.campaignEnabled ?? true;

  const env = Object.fromEntries([
    "SKIPPER_COMMERCIAL_SCHEDULER_ENABLED",
    "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
    "SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED",
    "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
    "SKIPPER_OUTREACH_SEND_ENABLED",
    "SKIPPER_LIVE_REPLY_DRAFT_ENABLED",
    "SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED",
    "SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED"
  ].map(name => [name, "true"]));

  Object.assign(env, options.env ?? {});

  function record(name) {
    calls.push(name);

    if (options.changeModeAt === name) {
      mode = options.nextMode ?? "pilot";
    }

    if (options.disableCampaignAt === name) {
      campaignEnabled = false;
    }
  }

  const orchestrator = compile(
    "skipper-commercial-orchestrator",
    {},
    env
  );

  const deps = {
    "./skipper-commercial-orchestrator":
      orchestrator,

    "./skipper-commercial-pilot-scope": {
      async loadSkipperCommercialPilotScope() {
        record("pilot-scope");
        return { checkpointKey: "pilot-test" };
      }
    },

    "./skipper-commercial-execution-store": {
      async acquireSkipperCommercialExecution() {
        record("acquire");
        return options.busy ? null : runId;
      },

      async assertSkipperCommercialExecution(id) {
        assert.equal(id, runId);
        record("ownership");

        if (options.ownershipFailure) {
          throw new Error("Ownership unavailable");
        }
      },

      async recordSkipperCommercialStage(id, stage) {
        assert.equal(id, runId);
        record("stage:" + stage);
      },

      async finalizeSkipperCommercialExecution(id, result) {
        assert.equal(id, runId);
        record("finalize");
        finalized.push({ ...result });

        if (options.finalizationFailure) {
          throw new Error("Finalization unavailable");
        }
      }
    },

    "./skipper-commercial-pagination": {
      async advanceSkipperCommercialPagination(
        checkpoint,
        deps
      ) {
        record("pilot-pagination");
        return deps.synchronize(null, deps.signal);
      }
    },

    "./skipper-commercial-pagination-store": {
      async loadSkipperPaginationCheckpoint() {
        record("pilot-checkpoint");
        return null;
      },

      async persistSkipperPaginationCheckpoint() {
        record("pilot-persist");
      }
    },

    "./skipper-correspondence-store": {
      async syncSkipperCorrespondencePage() {
        record("pilot-sync");

        return {
          processed: 2,
          nextPageToken: options.nextPageToken ?? null
        };
      }
    },

    "./skipper-registration-outreach-delivery": {
      async deliverAutomaticSkipperRegistrationOutreach() {
        record("pilot-registration");
        return { sent: 1, review: 0 };
      }
    },

    "./skipper-incoming-reply-worker": {
      async runSkipperIncomingReplyWorker() {
        record("pilot-replies");
        return { sent: 1, review: 0, errors: 0 };
      }
    },

    "./skipper-commercial-ai-provider": {
      isSkipperCommercialProviderConfigured() {
        return options.providerConfigured ?? true;
      }
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled() {
        return campaignEnabled;
      }
    },

    "./skipper-campaign-registration-stage": {
      readSkipperCommercialExecutionMode() {
        return mode;
      },

      async runSkipperCampaignRegistrationStage(id, signal) {
        assert.equal(id, runId);
        assert.ok(signal);

        record("campaign-registration");

        if (options.workerFailure) {
          throw new Error("Worker outcome unconfirmed");
        }

        return options.campaignResult ?? {
          status: "completed",
          outcomeCode: "CAMPAIGN_REGISTRATION_COMPLETED",
          discovered: 1,
          blocked: 0,
          sent: 1,
          review: 0
        };
      }
    }
  };

  const execution = compile(
    "skipper-commercial-execution",
    deps,
    env
  );

  return {
    calls,
    finalized,
    run: signal =>
      execution.runSkipperCommercialExecution(signal)
  };
}

function assertNoPilot(f) {
  assert.equal(
    f.calls.some(name => name.startsWith("pilot-")),
    false
  );
}

test("campaign routes to existing dedicated registration worker", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.status, "deferred");
  assert.equal(
    result.outcomeCode,
    "CAMPAIGN_CORRESPONDENCE_INTEGRATION_PENDING"
  );

  assert.equal(result.registrationSentCount, 1);
  assert.equal(result.synchronizedCount, 0);
  assert.equal(result.replySentCount, 0);

  assert.equal(
    f.calls.filter(x => x === "campaign-registration").length,
    1
  );

  assertNoPilot(f);

  assert.equal(f.finalized.length, 1);
  assert.equal(f.finalized[0].status, "deferred");

  assert.ok(
    f.calls.indexOf("stage:registration_outreach") <
    f.calls.indexOf("campaign-registration")
  );
});

test("pilot mode preserves existing worker routing", async () => {
  const f = fixture({ mode: "pilot" });
  const result = await f.run();

  assert.equal(result.status, "completed");
  assert.equal(result.synchronizedCount, 2);
  assert.equal(result.registrationSentCount, 1);
  assert.equal(result.replySentCount, 1);

  assert.ok(f.calls.includes("pilot-sync"));
  assert.ok(f.calls.includes("pilot-registration"));
  assert.ok(f.calls.includes("pilot-replies"));

  assert.equal(
    f.calls.includes("campaign-registration"),
    false
  );
});

test("blocked execution mode never acquires ownership", async () => {
  const f = fixture({ mode: "blocked" });
  const result = await f.run();

  assert.equal(result.status, "disabled");
  assert.equal(f.calls.length, 0);
});

test("disabled campaign worker never acquires ownership", async () => {
  const f = fixture({ campaignEnabled: false });
  const result = await f.run();

  assert.equal(result.status, "disabled");
  assert.equal(f.calls.length, 0);
});

test("disabled scheduler prevents execution", async () => {
  const f = fixture({
    env: {
      SKIPPER_COMMERCIAL_SCHEDULER_ENABLED: "false"
    }
  });

  const result = await f.run();

  assert.equal(result.status, "disabled");
  assert.equal(f.calls.length, 0);
});

test("unconfigured commercial provider prevents execution", async () => {
  const f = fixture({ providerConfigured: false });
  const result = await f.run();

  assert.equal(result.status, "disabled");
  assert.equal(f.calls.length, 0);
});

test("busy scheduler never invokes workers", async () => {
  const f = fixture({ busy: true });
  const result = await f.run();

  assert.equal(result.status, "busy");
  assert.deepEqual(f.calls, ["acquire"]);
});

test("unverified ownership prevents worker execution", async () => {
  const f = fixture({ ownershipFailure: true });
  const result = await f.run();

  assert.equal(result.status, "review");
  assertNoPilot(f);

  assert.equal(
    f.calls.includes("campaign-registration"),
    false
  );

  assert.equal(f.finalized.length, 1);
});

for (const stage of [
  "acquire",
  "ownership",
  "stage:incoming_sync",
  "stage:registration_outreach"
]) {
  test(`campaign mode change at ${stage} prevents delivery`, async () => {
    const f = fixture({ changeModeAt: stage });
    const result = await f.run();

    assert.equal(result.status, "review");
    assertNoPilot(f);

    assert.equal(
      f.calls.includes("campaign-registration"),
      false
    );

    assert.equal(f.finalized.length, 1);
  });
}

test("pilot cannot transition into campaign during execution", async () => {
  const f = fixture({
    mode: "pilot",
    changeModeAt: "ownership",
    nextMode: "campaign"
  });

  const result = await f.run();

  assert.equal(result.status, "review");
  assertNoPilot(f);

  assert.equal(
    f.calls.includes("campaign-registration"),
    false
  );
});

test("campaign disable before delivery prevents worker execution", async () => {
  const f = fixture({
    disableCampaignAt: "stage:registration_outreach"
  });

  const result = await f.run();

  assert.equal(result.status, "review");
  assertNoPilot(f);

  assert.equal(
    f.calls.includes("campaign-registration"),
    false
  );
});

test("mode change after delivery preserves confirmed sent count", async () => {
  const f = fixture({
    changeModeAt: "campaign-registration"
  });

  const result = await f.run();

  assert.equal(result.status, "review");
  assert.equal(result.registrationSentCount, 1);
  assertNoPilot(f);
  assert.equal(f.finalized.length, 1);
});

test("campaign review stops downstream execution", async () => {
  const f = fixture({
    campaignResult: {
      status: "review",
      outcomeCode: "CAMPAIGN_WORKER_REVIEW_REQUIRED",
      discovered: 1,
      blocked: 0,
      sent: 0,
      review: 1
    }
  });

  const result = await f.run();

  assert.equal(result.status, "review");
  assert.equal(result.reviewCount, 1);
  assert.equal(
    result.outcomeCode,
    "REGISTRATION_REVIEW_REQUIRED"
  );

  assertNoPilot(f);

  assert.equal(
    f.calls.includes("stage:incoming_replies"),
    false
  );
});

test("inactive campaign never falls back to pilot delivery", async () => {
  const f = fixture({
    campaignResult: {
      status: "none",
      outcomeCode: "CAMPAIGN_NOT_ACTIVE",
      discovered: 0,
      blocked: 0,
      sent: 0,
      review: 0
    }
  });

  const result = await f.run();

  assert.equal(result.status, "deferred");
  assert.equal(result.registrationSentCount, 0);
  assertNoPilot(f);
});

test("uncertain worker outcome never retries", async () => {
  const f = fixture({ workerFailure: true });
  const result = await f.run();

  assert.equal(result.status, "review");

  assert.equal(
    f.calls.filter(x => x === "campaign-registration").length,
    1
  );

  assertNoPilot(f);
  assert.equal(f.finalized.length, 1);
});

test("finalization failure never returns successful execution", async () => {
  const f = fixture({ finalizationFailure: true });

  await assert.rejects(
    f.run(),
    /Finalization unavailable/
  );

  assertNoPilot(f);
  assert.equal(f.finalized.length, 1);
});

test("pre-cancelled execution never acquires scheduler", async () => {
  const f = fixture();
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(f.run(controller.signal));

  assert.equal(f.calls.length, 0);
});

test("incomplete pilot synchronization defers downstream workers", async () => {
  const f = fixture({
    mode: "pilot",
    nextPageToken: "next-page"
  });

  const result = await f.run();

  assert.equal(result.status, "deferred");
  assert.equal(
    result.outcomeCode,
    "INCOMING_SYNC_INCOMPLETE"
  );

  assert.equal(
    f.calls.includes("pilot-registration"),
    false
  );

  assert.equal(
    f.calls.includes("pilot-replies"),
    false
  );
});
