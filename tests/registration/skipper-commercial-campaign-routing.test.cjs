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
      if (name === "./skipper-campaign-database-binding")
        return require("./skipper-campaign-database-binding-fixture.cjs")(env);

      if (name === "server-only") return {};

      if (!Object.hasOwn(dependencies, name)) {
        throw new Error("Unexpected dependency: " + name);
      }

      return dependencies[name];
    }
  });

  return exportsObject;
}

function incomingReceipt(overrides = {}) {
  return Object.freeze({
    status: "none",
    campaignRunId: runId,
    processed: 0,
    nextPageToken: null,
    scanCompleted: false,
    commitConfirmed: true,
    mailboxReadAuthorized: false,
    persistenceAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    automaticRetryAllowed: false,
    ...overrides,
  });
}

function replyReceipt(overrides={}) {
  return Object.freeze({campaignRunId:runId,status:"completed",outcomeCode:"CAMPAIGN_REPLY_SENT",sent:1,review:0,errors:0,
    replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,ownershipReleaseAllowed:false,automaticRetryAllowed:false,...overrides});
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
    if (options.replyGateChangeAt === name) env.SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED = "false";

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
    "./skipper-campaign-reply-stage": {
      campaignReplyStageConfigured:()=>options.replyConfigured!==false,
      async runSkipperCampaignReplyStage(id,signal) {
        assert.equal(id,runId);assert.ok(signal);
        record("campaign-replies");
        if(options.replyFailure) throw Error("synthetic provider outcome unavailable");
        return Object.hasOwn(options,"replyResult") ? options.replyResult : replyReceipt();
      }
    },

    "./skipper-campaign-incoming-scan-stage": {
      async runSkipperCampaignIncomingScanStage(
        id,
        signal
      ) {
        assert.equal(id, runId);
        assert.ok(signal instanceof AbortSignal);

        record("campaign-incoming");

        if (options.incomingFailure) {
          throw new Error(
            "Incoming scan outcome unconfirmed"
          );
        }

        options.afterIncoming?.();

        return Object.hasOwn(
          options,
          "incomingResult"
        )
          ? options.incomingResult
          : incomingReceipt();
      }
    },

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

const incomingPending =
  "CAMPAIGN_INCOMING_SCAN_PENDING";

test("campaign incoming stage precedes registration", async () => {
  const f = fixture({
    incomingResult: incomingReceipt({
      status: "complete",
      scanCompleted: true,
    }),
  });

  const result = await f.run();

  assert.equal(result.status, "deferred");
  assert.equal(result.registrationSentCount, 1);
  assert.equal(result.replySentCount, 0);

  assert.equal(
    result.outcomeCode,
    "CAMPAIGN_CORRESPONDENCE_INTEGRATION_PENDING"
  );

  assert.ok(
    f.calls.indexOf("stage:incoming_sync") <
      f.calls.indexOf("campaign-incoming")
  );

  assert.ok(
    f.calls.indexOf("campaign-incoming") <
      f.calls.indexOf("stage:registration_outreach")
  );

  assert.equal(
    f.calls.filter(
      name => name === "campaign-incoming"
    ).length,
    1
  );

  assertNoPilot(f);
});

for (const processed of [0, 1]) {
  test("ready scan defers with confirmed count " + processed, async () => {
    const f = fixture({
      incomingResult: incomingReceipt({
        status: "ready",
        processed,
        nextPageToken: incomingPending,
      }),
    });

    const result = await f.run();

    assert.equal(result.status, "deferred");
    assert.equal(result.stage, "incoming_sync");

    assert.equal(
      result.outcomeCode,
      "INCOMING_SYNC_INCOMPLETE"
    );

    assert.equal(
      result.synchronizedCount,
      processed
    );

    assert.equal(result.registrationSentCount, 0);
    assert.equal(result.replySentCount, 0);

    assert.ok(
      !f.calls.includes("stage:registration_outreach")
    );

    assert.ok(
      !f.calls.includes("campaign-registration")
    );

    assert.equal(f.finalized.length, 1);
    assert.equal(f.finalized[0].status, "deferred");

    assertNoPilot(f);
  });
}

test("disabled incoming workflow safely defers campaign cycle", async () => {
  const f = fixture({
    incomingResult: incomingReceipt({
      status: "disabled",
      commitConfirmed: false,
      nextPageToken: incomingPending,
    }),
  });

  const result = await f.run();

  assert.equal(result.status, "deferred");
  assert.equal(result.stage, "incoming_sync");

  assert.equal(
    result.outcomeCode,
    "INCOMING_SYNC_INCOMPLETE"
  );

  assert.equal(result.synchronizedCount, 0);

  assert.ok(
    !f.calls.includes("campaign-registration")
  );

  assertNoPilot(f);
});

test("confirmed absence of scope preserves independent registration checks", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.registrationSentCount, 1);

  assert.ok(
    f.calls.indexOf("campaign-incoming") <
      f.calls.indexOf("campaign-registration")
  );

  assertNoPilot(f);
});

test("incoming failure finalizes review without registration", async () => {
  const f = fixture({
    incomingFailure: true,
  });

  const result = await f.run();

  assert.equal(result.status, "review");
  assert.equal(result.stage, "incoming_sync");

  assert.equal(
    result.outcomeCode,
    "EXECUTION_INTERRUPTED"
  );

  assert.ok(
    !f.calls.includes("campaign-registration")
  );

  assert.equal(f.finalized.length, 1);
  assert.equal(f.finalized[0].status, "review");

  assertNoPilot(f);
});

for (const [label, receipt] of [
  ["null", null],
  ["undefined", undefined],
  ["array", []],
  ["mutable", { ...incomingReceipt() }],
  ["unknown status", incomingReceipt({
    status: "unknown",
  })],
  ["review masquerading as completion", incomingReceipt({
    status: "review",
  })],
  ["different run", incomingReceipt({
    campaignRunId:
      "22222222-2222-4222-8222-222222222222",
  })],
  ["unconfirmed no-scope receipt", incomingReceipt({
    commitConfirmed: false,
  })],
  ["none with fabricated completion", incomingReceipt({
    scanCompleted: true,
  })],
  ["none with nonzero count", incomingReceipt({
    processed: 1,
  })],
  ["completed without scan completion", incomingReceipt({
    status: "complete",
  })],
  ["completion with unconfirmed commit", incomingReceipt({
    status: "complete",
    scanCompleted: true,
    commitConfirmed: false,
  })],
  ["completion with nonzero count", incomingReceipt({
    status: "complete",
    scanCompleted: true,
    processed: 1,
  })],
  ["ready with missing continuation", incomingReceipt({
    status: "ready",
  })],
  ["ready with false completion", incomingReceipt({
    status: "ready",
    nextPageToken: incomingPending,
    scanCompleted: true,
  })],
  ["ready with unconfirmed progress", incomingReceipt({
    status: "ready",
    nextPageToken: incomingPending,
    commitConfirmed: false,
  })],
  ["ready with unexpected provider token", incomingReceipt({
    status: "ready",
    nextPageToken: "arbitrary-token",
  })],
  ["disabled with successful commit", incomingReceipt({
    status: "disabled",
    nextPageToken: incomingPending,
  })],
  ["disabled with missing deferral marker", incomingReceipt({
    status: "disabled",
    commitConfirmed: false,
  })],
  ["negative count", incomingReceipt({
    processed: -1,
  })],
  ["negative zero", incomingReceipt({
    processed: -0,
  })],
  ["multiple persisted messages", incomingReceipt({
    processed: 2,
  })],
  ["numeric string", incomingReceipt({
    processed: "0",
  })],
  ["NaN", incomingReceipt({
    processed: NaN,
  })],
  ["extra field", incomingReceipt({
    additionalAuthority: true,
  })],
]) {
  test("invalid incoming receipt retains review: " + label, async () => {
    const f = fixture({
      incomingResult: receipt,
    });

    const result = await f.run();

    assert.equal(result.status, "review");
    assert.equal(f.finalized[0].status, "review");

    assert.ok(
      !f.calls.includes("campaign-registration")
    );

    assertNoPilot(f);
  });
}

for (const key of [
  "mailboxReadAuthorized",
  "persistenceAuthorized",
  "replyAuthorized",
  "notificationAuthorized",
  "transmissionAuthorized",
  "ownershipReleaseAllowed",
  "automaticRetryAllowed",
]) {
  test("incoming receipt cannot grant " + key, async () => {
    const f = fixture({
      incomingResult: incomingReceipt({
        [key]: true,
      }),
    });

    const result = await f.run();

    assert.equal(result.status, "review");

    assert.ok(
      !f.calls.includes("campaign-registration")
    );

    assertNoPilot(f);
  });
}

test("receipt accessors are not evaluated", async () => {
  let evaluated = false;

  const receipt = { ...incomingReceipt() };

  Object.defineProperty(
    receipt,
    "status",
    {
      enumerable: true,

      get() {
        evaluated = true;
        return "none";
      },
    }
  );

  const f = fixture({
    incomingResult: Object.freeze(receipt),
  });

  const result = await f.run();

  assert.equal(result.status, "review");
  assert.equal(evaluated, false);
});

test("switch to pilot during campaign scan cannot fall back", async () => {
  const f = fixture({
    changeModeAt: "campaign-incoming",
    nextMode: "pilot",
  });

  const result = await f.run();

  assert.equal(result.status, "review");

  assert.ok(
    !f.calls.includes("campaign-registration")
  );

  assertNoPilot(f);
});

test("campaign authority change after scan prevents progression", async () => {
  const f = fixture({
    disableCampaignAt: "campaign-incoming",
  });

  const result = await f.run();

  assert.equal(result.status, "review");

  assert.ok(
    !f.calls.includes("campaign-registration")
  );

  assertNoPilot(f);
});

test("parent cancellation after scan retains review", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterIncoming() {
      controller.abort();
    },
  });

  const result = await f.run(controller.signal);

  assert.equal(result.status, "review");

  assert.equal(
    result.outcomeCode,
    "EXECUTION_CANCELLED"
  );

  assert.equal(f.finalized[0].status, "review");

  assert.ok(
    !f.calls.includes("campaign-registration")
  );

  assertNoPilot(f);
});

test("pilot mode never invokes campaign incoming stage", async () => {
  const f = fixture({
    mode: "pilot",
    incomingFailure: true,
  });

  const result = await f.run();

  assert.equal(result.status, "completed");

  assert.ok(f.calls.includes("pilot-sync"));

  assert.ok(
    !f.calls.includes("campaign-incoming")
  );
});


const replyEnabled={SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED:"true"};
test("enabled campaign routes precisely once through bounded reply stage and finalizes completed",async()=>{
 const f=fixture({env:replyEnabled});const r=await f.run();
 assert.equal(r.status,"completed");assert.equal(r.replySentCount,1);
 assert.equal(f.calls.filter(x=>x==="campaign-replies").length,1);
 assert.ok(f.calls.indexOf("campaign-registration")<f.calls.indexOf("campaign-replies"));
 assert.ok(f.calls.indexOf("campaign-replies")<f.calls.indexOf("finalize"));assertNoPilot(f);
});
for(const code of ["CAMPAIGN_NOT_ACTIVE","CAMPAIGN_REPLIES_NOT_AUTHORIZED","CAMPAIGN_NO_ELIGIBLE_REPLY"])test("verified none "+code,async()=>{
 const f=fixture({env:replyEnabled,replyResult:replyReceipt({status:"none",outcomeCode:code,sent:0})});const r=await f.run();
 assert.equal(r.status,"completed");assert.equal(r.replySentCount,0);assertNoPilot(f);
});
test("verified suppression completes without transmission count",async()=>{
 const f=fixture({env:replyEnabled,replyResult:replyReceipt({outcomeCode:"CAMPAIGN_REPLY_SUPPRESSED",sent:0})});
 assert.equal((await f.run()).status,"completed");assert.equal(f.finalized[0].replySentCount,0);
});
for(const opts of [{status:"review",outcomeCode:"CAMPAIGN_REPLY_REVIEW_REQUIRED",sent:0,review:1},{status:"review",outcomeCode:"CAMPAIGN_REPLY_STAGE_UNCONFIRMED",sent:1,review:1,errors:1}])test("review receipt retains review "+JSON.stringify(opts),async()=>{
 const f=fixture({env:replyEnabled,replyResult:replyReceipt(opts)});const r=await f.run();
 assert.equal(r.status,"review");assert.equal(r.replySentCount,opts.sent);assert.equal(r.reviewCount,1);assertNoPilot(f);
});
for(const receipt of [null,{},replyReceipt({sent:2}),replyReceipt({sent:-0}),replyReceipt({status:"disabled"}),replyReceipt({campaignRunId:"other"}),replyReceipt({transmissionAuthorized:true}),replyReceipt({unexpected:"PII"}),replyReceipt({outcomeCode:"CAMPAIGN_NO_ELIGIBLE_REPLY"}),replyReceipt({review:1}),replyReceipt({errors:1})])test("invalid enabled reply receipt stops completion "+JSON.stringify(receipt),async()=>{
 const f=fixture({env:replyEnabled,replyResult:receipt});const r=await f.run();
 assert.equal(r.status,"review");assert.equal(f.calls.filter(x=>x==="campaign-replies").length,1);assertNoPilot(f);
});
test("unconfirmed dispatch never retries or substitutes pilot",async()=>{
 const f=fixture({env:replyEnabled,replyFailure:true});assert.equal((await f.run()).status,"review");
 assert.equal(f.calls.filter(x=>x==="campaign-replies").length,1);assertNoPilot(f);
});
for(const gate of ["TRUE","","0","partial"])test("malformed reply integration gate blocks campaign before acquiring "+JSON.stringify(gate),async()=>{
 const f=fixture({env:{SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED:gate}});assert.equal((await f.run()).status,"disabled");assert.ok(!f.calls.includes("acquire"));
});
for(const change of ["campaign-incoming","campaign-registration","campaign-replies"])test("integration gate drift prevents completion at "+change,async()=>{
 const f=fixture({env:replyEnabled,replyGateChangeAt:change});assert.equal((await f.run()).status,"review");assertNoPilot(f);
 if(change!=="campaign-replies")assert.ok(!f.calls.includes("campaign-replies"));else assert.equal(f.finalized[0].replySentCount,1);
});
test("enabled reply integration cannot fall back to pilot mode",async()=>{
 const f=fixture({mode:"pilot",env:replyEnabled});assert.equal((await f.run()).status,"disabled");assert.equal(f.calls.length,0);
});
test("partial reply stage configuration cannot acquire or send registration",async()=>{
 const f=fixture({env:replyEnabled,replyConfigured:false});assert.equal((await f.run()).status,"disabled");assert.equal(f.calls.length,0);
});
test("incomplete incoming scan never calls enabled reply stage",async()=>{
 const f=fixture({env:replyEnabled,incomingResult:incomingReceipt({status:"ready",nextPageToken:"CAMPAIGN_INCOMING_SCAN_PENDING"})});
 assert.equal((await f.run()).status,"deferred");assert.ok(!f.calls.includes("campaign-replies"));
});
