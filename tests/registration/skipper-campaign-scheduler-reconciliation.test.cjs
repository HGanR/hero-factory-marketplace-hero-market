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

const running = Object.freeze({
  ownerId: runId,
  runId,
  status: "running",
  stage: "registration_outreach"
});

const completed = Object.freeze({
  status: "completed",
  stage: "finalizing",
  outcomeCode: "CYCLE_COMPLETED",
  synchronizedCount: 7,
  registrationSentCount: 2,
  replySentCount: 1,
  reviewCount: 0
});

const evidence = Object.freeze({
  runId,
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  unresolvedAttemptsPresent: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
  transmissionAuthorized: false
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-commercial-execution-store.ts"
  ),
  "utf8"
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

const incomingScanSource = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-incoming-scan-reconciliation.ts"
  ),
  "utf8"
);

const incomingScanCode = ts.transpileModule(
  incomingScanSource,
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }
).outputText;

const incomingScanModule = { exports: {} };

vm.runInNewContext(incomingScanCode, {
  module: incomingScanModule,
  exports: incomingScanModule.exports,
  require(id) {
    if (id === "server-only") return {};

    if (id === "drizzle-orm") {
      return {
        sql: (strings, ...values) => ({
          text: strings.join("?"),
          values,
        }),
      };
    }

    throw new Error("Unexpected scan dependency: " + id);
  },
});

const actualIncomingScanGuard =
  incomingScanModule.exports
    .inspectLockedSkipperCampaignIncomingScanReconciliation;

const clearScanEvidence = Object.freeze({
  runId,
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  unresolvedScansPresent: false,
  currentRunReadyPresent: false,
  reconciliationEvidenceOnly: true,
  commitConfirmed: false,
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  recoveryAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
});

function fixture(options = {}) {
  const events = [];
  const queries = [];
  const guardCalls = [];
  const scanGuardCalls = [];

  const state = {
    ownerId: null,
    runId: null,
    status: null,
    stage: null,
    ...options.initial
  };

  const deps = {
    "server-only": {},

    "node:crypto": {
      randomUUID: () => runId
    },

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
    },

    "./skipper-campaign-attempt-reconciliation": {
      async inspectLockedSkipperCampaignAttemptReconciliation(
        transaction,
        identity,
        signal
      ) {
        events.push("guard");

        guardCalls.push({
          transaction,
          identity,
          signal,
          ownerId: transaction.currentOwner()
        });

        if (options.guardError) {
          throw options.guardError;
        }

        options.afterGuard?.();

        return Object.hasOwn(options, "evidence")
          ? options.evidence
          : evidence;
      }
    },

    "./skipper-campaign-incoming-scan-reconciliation": {
      async inspectLockedSkipperCampaignIncomingScanReconciliation(
        transaction,
        identity,
        signal
      ) {
        scanGuardCalls.push({
          transaction,
          identity,
          signal,
          ownerId: transaction.currentOwner(),
        });

        if (options.scanGuardError) {
          throw options.scanGuardError;
        }

        const result = options.actualScanGuard
          ? await actualIncomingScanGuard(
              transaction,
              identity,
              signal
            )
          : Object.hasOwn(options, "scanEvidence")
            ? options.scanEvidence
            : clearScanEvidence;

        options.afterScanGuard?.();

        return result;
      }
    },

    "./skipper-commercial-db": {
      async withSkipperCommercialDb(callback) {
        return callback({
          async transaction(operation) {
            events.push("begin");

            // Simulated transactional state.
            const working = { ...state };

            const transaction = {
              currentOwner() {
                return working.ownerId;
              },

              async execute(query) {
                queries.push(query);

                const text = query.text.trim();
                const values = query.values;

                let name;

                if (
                  /^INSERT INTO skipper_commercial_scheduler_lock/.test(text)
                ) {
                  name = "lock-init";
                } else if (
                  text.includes("SET ownerId = NULL")
                ) {
                  name = "release";
                } else if (
                  text.includes("SET ownerId = ?")
                ) {
                  name = "claim";
                } else if (
                  /^SELECT\s+lockId,\s+ownerId/.test(text)
                ) {
                  name = "scan-owner";
                } else if (
                  text.includes(
                    "FROM skipper_campaign_incoming_scan_checkpoints"
                  )
                ) {
                  name = text.includes(
                    "BINARY lastRunId"
                  )
                    ? "scan-ready"
                    : "scan-unresolved";
                } else if (
                  /^SELECT 1 AS blocked\s+FROM skipper_campaign_reply_queue/.test(text) &&
                  !text.includes("UNION ALL")
                ) {
                  name = "reply-queue-inspection";
                } else if (
                  /^SELECT 1 AS blocked/.test(text)
                ) {
                  name = "legacy-inspection";
                } else if (
                  /^INSERT INTO skipper_commercial_scheduler_runs/.test(text)
                ) {
                  name = "journal";
                } else if (
                  /^SELECT ownerId/.test(text)
                ) {
                  name = "owner";
                } else if (
                  text.includes("SET stage = ?")
                ) {
                  name = "stage";
                } else if (
                  text.includes("SET status = ?")
                ) {
                  name = "finalize";
                } else {
                  throw new Error(
                    "Unexpected scheduler SQL: " + text
                  );
                }

                events.push(name);

                if (options.errorAt === name) {
                  throw new Error("Storage failure: " + name);
                }

                if (name === "scan-owner") {
                  return Object.hasOwn(options, "scanOwnerResult")
                    ? options.scanOwnerResult
                    : [
                        working.ownerId === values[0]
                          ? [{
                              lockId: "skipper-commercial",
                              ownerId: working.ownerId,
                            }]
                          : []
                      ];
                }

                if (name === "scan-unresolved") {
                  return Object.hasOwn(options, "scanUnresolvedResult")
                    ? options.scanUnresolvedResult
                    : [[]];
                }

                if (name === "scan-ready") {
                  return Object.hasOwn(options, "scanReadyResult")
                    ? options.scanReadyResult
                    : [[]];
                }

                if (name === "reply-queue-inspection") {
                  return [Object.hasOwn(options,"replyHolds") ? options.replyHolds : []];
                }

                if (name === "legacy-inspection") {
                  return [
                    Object.hasOwn(options, "legacyUnresolved")
                      ? options.legacyUnresolved
                      : []
                  ];
                }

                if (name === "owner") {
                  return [
                    working.ownerId === values[1]
                      ? [{ ownerId: working.ownerId }]
                      : []
                  ];
                }

                let affectedRows = 1;

                if (
                  name === "claim" &&
                  working.ownerId !== null
                ) {
                  affectedRows = 0;
                }

                if (
                  Object.hasOwn(
                    options.affected || {},
                    name
                  )
                ) {
                  affectedRows =
                    options.affected[name];
                }

                if (affectedRows === 1) {
                  switch (name) {
                    case "claim":
                      working.ownerId = values[0];
                      break;

                    case "journal":
                      working.runId = values[0];
                      working.status = "running";
                      working.stage = "initializing";
                      break;

                    case "stage":
                      working.stage = values[0];
                      break;

                    case "finalize":
                      working.status = values[0];
                      working.stage = values[1];
                      working.synchronizedCount = values[2];
                      working.registrationSentCount = values[3];
                      working.replySentCount = values[4];
                      working.reviewCount = values[5];
                      working.outcomeCode = values[6];
                      break;

                    case "release":
                      working.ownerId = null;
                      break;
                  }
                }

                return [{ affectedRows }];
              }
            };

            try {
              const result =
                await operation(transaction);

              Object.assign(state, working);

              events.push("commit");

              return result;
            } catch (error) {
              events.push("rollback");

              throw error;
            }
          }
        });
      }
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

  return {
    api: module.exports,
    state,
    events,
    queries,
    guardCalls,
    scanGuardCalls
  };
}

test("acquisition verifies attempts after scheduler claim and before run journal", async () => {
  const f = fixture();

  const result =
    await f.api.acquireSkipperCommercialExecution();

  assert.equal(result, runId);
  assert.equal(f.state.ownerId, runId);
  assert.equal(f.state.status, "running");

  assert.deepEqual(f.events, [
    "begin",
    "lock-init",
    "claim",
    "legacy-inspection",
    "guard",
    "journal",
    "commit"
  ]);

  assert.equal(f.guardCalls[0].ownerId, runId);
  assert.equal(f.guardCalls[0].identity, runId);
});

test("busy scheduler does not inspect or acquire another execution", async () => {
  const f = fixture({
    initial: { ownerId: otherId }
  });

  assert.equal(
    await f.api.acquireSkipperCommercialExecution(),
    null
  );

  assert.equal(f.state.ownerId, otherId);
  assert.equal(f.guardCalls.length, 0);
  assert.ok(!f.events.includes("journal"));
});

test("existing legacy unresolved evidence still prevents acquisition", async () => {
  const f = fixture({
    legacyUnresolved: [{ blocked: 1 }]
  });

  await assert.rejects(
    () => f.api.acquireSkipperCommercialExecution(),
    /Commercial reconciliation required/
  );

  assert.equal(f.state.ownerId, null);
  assert.equal(f.guardCalls.length, 0);
  assert.ok(f.events.includes("rollback"));
});

test("unresolved transmission attempt rolls back acquisition", async () => {
  const f = fixture({
    evidence: {
      ...evidence,
      unresolvedAttemptsPresent: true
    }
  });

  await assert.rejects(
    () => f.api.acquireSkipperCommercialExecution(),
    /CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.state.ownerId, null);
  assert.equal(f.state.runId, null);
  assert.ok(!f.events.includes("journal"));
  assert.ok(f.events.includes("rollback"));
});

test("unavailable attempt journal prevents acquisition", async () => {
  const f = fixture({
    guardError: new Error("Attempt journal unavailable")
  });

  await assert.rejects(
    () => f.api.acquireSkipperCommercialExecution(),
    /Attempt journal unavailable/
  );

  assert.equal(f.state.ownerId, null);
  assert.ok(!f.events.includes("journal"));
});

test("failed run journal creation rolls back acquisition", async () => {
  const f = fixture({
    affected: { journal: 0 }
  });

  await assert.rejects(
    () => f.api.acquireSkipperCommercialExecution(),
    /Execution journal creation failed/
  );

  assert.equal(f.state.ownerId, null);
  assert.ok(f.events.includes("rollback"));
});

for (const stage of [
  "incoming_sync",
  "registration_outreach",
  "incoming_replies",
  "finalizing"
]) {
  test("clear attempt evidence permits stage: " + stage, async () => {
    const f = fixture({ initial: running });

    await f.api.recordSkipperCommercialStage(
      runId,
      stage
    );

    assert.equal(f.state.stage, stage);

    assert.deepEqual(f.events, [
      "begin",
      "owner",
      "guard",
      "stage",
      "commit"
    ]);
  });

  test("unresolved attempt blocks stage: " + stage, async () => {
    const f = fixture({
      initial: running,

      evidence: {
        ...evidence,
        unresolvedAttemptsPresent: true
      }
    });

    await assert.rejects(
      () => f.api.recordSkipperCommercialStage(
        runId,
        stage
      ),
      /CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED/
    );

    assert.equal(f.state.stage, running.stage);
    assert.equal(f.state.ownerId, runId);
    assert.ok(!f.events.includes("stage"));
    assert.ok(f.events.includes("rollback"));
  });
}

test("unavailable reconciliation blocks stage progression", async () => {
  const f = fixture({
    initial: running,
    guardError: new Error("Journal unavailable")
  });

  await assert.rejects(
    () => f.api.recordSkipperCommercialStage(
      runId,
      "incoming_replies"
    ),
    /Journal unavailable/
  );

  assert.equal(f.state.stage, running.stage);
  assert.equal(f.state.ownerId, runId);
});

test("lost ownership prevents stage reconciliation", async () => {
  const f = fixture({
    initial: {
      ...running,
      ownerId: otherId
    }
  });

  await assert.rejects(
    () => f.api.recordSkipperCommercialStage(
      runId,
      "finalizing"
    ),
    /Scheduler ownership lost/
  );

  assert.equal(f.guardCalls.length, 0);
  assert.equal(f.state.ownerId, otherId);
});

for (const status of ["completed", "deferred"]) {
  test("clear evidence permits normal finalization: " + status, async () => {
    const f = fixture({ initial: running });

    await f.api.finalizeSkipperCommercialExecution(
      runId,
      {
        ...completed,
        status
      }
    );

    assert.equal(f.state.status, status);
    assert.equal(f.state.ownerId, null);

    assert.deepEqual(f.events, [
      "begin",
      "owner",
      "guard",
      "reply-queue-inspection",
      "finalize",
      "release",
      "commit"
    ]);
  });

  test("unresolved attempt forces committed review: " + status, async () => {
    const f = fixture({
      initial: running,

      evidence: {
        ...evidence,
        unresolvedAttemptsPresent: true
      }
    });

    await assert.rejects(
      () => f.api.finalizeSkipperCommercialExecution(
        runId,
        {
          ...completed,
          status
        }
      ),
      /CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED/
    );

    assert.equal(f.state.status, "review");
    assert.equal(f.state.ownerId, runId);

    assert.equal(
      f.state.outcomeCode,
      "CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED"
    );

    assert.equal(
      f.state.registrationSentCount,
      completed.registrationSentCount
    );

    assert.deepEqual(f.events, [
      "begin",
      "owner",
      "guard",
      "finalize",
      "commit"
    ]);

    assert.ok(!f.events.includes("release"));
    assert.ok(!f.events.includes("rollback"));
  });
}

test("explicit review retains ownership without requiring release inspection", async () => {
  const f = fixture({
    initial: running,

    guardError: new Error(
      "Journal unavailable"
    )
  });

  await f.api.finalizeSkipperCommercialExecution(
    runId,
    {
      ...completed,
      status: "review",
      outcomeCode: "EXECUTION_INTERRUPTED"
    }
  );

  assert.equal(f.state.status, "review");
  assert.equal(f.state.ownerId, runId);
  assert.equal(f.guardCalls.length, 0);
  assert.ok(!f.events.includes("release"));
});

test("reconciliation storage failure cannot release ownership", async () => {
  const f = fixture({
    initial: running,
    guardError: new Error("Journal unavailable")
  });

  await assert.rejects(
    () => f.api.finalizeSkipperCommercialExecution(
      runId,
      completed
    ),
    /Journal unavailable/
  );

  assert.equal(f.state.ownerId, runId);
  assert.equal(f.state.status, "running");
  assert.ok(!f.events.includes("release"));
  assert.ok(f.events.includes("rollback"));
});

test("failed finalization mutation retains ownership", async () => {
  const f = fixture({
    initial: running,
    affected: { finalize: 0 }
  });

  await assert.rejects(
    () => f.api.finalizeSkipperCommercialExecution(
      runId,
      completed
    ),
    /Execution finalization failed/
  );

  assert.equal(f.state.ownerId, runId);
  assert.equal(f.state.status, "running");
  assert.ok(!f.events.includes("release"));
});

test("failed ownership release rolls back finalization", async () => {
  const f = fixture({
    initial: running,
    affected: { release: 0 }
  });

  await assert.rejects(
    () => f.api.finalizeSkipperCommercialExecution(
      runId,
      completed
    ),
    /Scheduler release failed/
  );

  assert.equal(f.state.ownerId, runId);
  assert.equal(f.state.status, "running");
  assert.ok(f.events.includes("rollback"));
});

test("finalization snapshots the validated execution result", async () => {
  const mutable = { ...completed };

  const f = fixture({
    initial: running,

    afterGuard() {
      mutable.status = "review";
      mutable.registrationSentCount = 999;
    }
  });

  await f.api.finalizeSkipperCommercialExecution(
    runId,
    mutable
  );

  assert.equal(f.state.status, "completed");

  assert.equal(
    f.state.registrationSentCount,
    completed.registrationSentCount
  );
});

for (const invalidEvidence of [
  null,
  undefined,
  {},
  { ...evidence, runId: otherId },
  { ...evidence, ownershipVerified: false },
  { ...evidence, schedulerLockedInTransaction: false },
  { ...evidence, unresolvedAttemptsPresent: "false" },
  { ...evidence, ownershipReleaseAllowed: true },
  { ...evidence, automaticRetryAllowed: true },
  { ...evidence, transmissionAuthorized: true }
]) {
  test("invalid attempt evidence blocks acquisition", async () => {
    const f = fixture({
      evidence: invalidEvidence
    });

    await assert.rejects(
      () => f.api.acquireSkipperCommercialExecution(),
      /CAMPAIGN_ATTEMPT_RECONCILIATION_UNAVAILABLE/
    );

    assert.equal(f.state.ownerId, null);
    assert.ok(!f.events.includes("journal"));
  });

  test("invalid attempt evidence blocks ownership release", async () => {
    const f = fixture({
      initial: running,
      evidence: invalidEvidence
    });

    await assert.rejects(
      () => f.api.finalizeSkipperCommercialExecution(
        runId,
        completed
      ),
      /CAMPAIGN_ATTEMPT_RECONCILIATION_UNAVAILABLE/
    );

    assert.equal(f.state.ownerId, runId);
    assert.equal(f.state.status, "running");
    assert.ok(!f.events.includes("release"));
  });
}

test("cancellation after acquisition guard rolls back ownership", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterGuard() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.api.acquireSkipperCommercialExecution(
      controller.signal
    )
  );

  assert.equal(f.state.ownerId, null);
  assert.ok(!f.events.includes("journal"));

  assert.equal(
    f.guardCalls[0].signal,
    controller.signal
  );
});

test("cancellation after stage guard prevents progression", async () => {
  const controller = new AbortController();

  const f = fixture({
    initial: running,

    afterGuard() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.api.recordSkipperCommercialStage(
      runId,
      "incoming_replies",
      controller.signal
    )
  );

  assert.equal(f.state.stage, running.stage);
  assert.equal(f.state.ownerId, runId);
  assert.ok(!f.events.includes("stage"));
});

test("reconciliation cannot be bypassed by campaign feature flags", () => {
  assert.equal(
    (
      source.match(
        /await inspectCampaignAttemptHold\(/g
      ) || []
    ).length,
    3
  );

  assert.doesNotMatch(
    source,
    /SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED/
  );
});

const incomingDeferred = Object.freeze({
  ...completed,
  status: "deferred",
  stage: "incoming_sync",
  outcomeCode: "INCOMING_SYNC_INCOMPLETE",
});

const incomingRunning = Object.freeze({
  ...running,
  stage: "incoming_sync",
});

const scanHoldError =
  /CAMPAIGN_INCOMING_SCAN_RECONCILIATION_REQUIRED/;

const scanUnavailableError =
  /CAMPAIGN_INCOMING_SCAN_RECONCILIATION_UNAVAILABLE/;

function incomingFixture(options = {}) {
  return fixture({
    actualScanGuard: true,
    ...options,
  });
}

test("actual incoming guard permits clear scheduler acquisition", async () => {
  const h = incomingFixture();

  const claimed =
    await h.api.acquireSkipperCommercialExecution();

  assert.equal(claimed, runId);
  assert.equal(h.state.ownerId, runId);

  assert.equal(h.scanGuardCalls.length, 1);

  assert.equal(
    h.scanGuardCalls[0].ownerId,
    runId
  );

  assert.ok(
    h.events.indexOf("scan-unresolved") <
      h.events.indexOf("journal")
  );

  assert.ok(
    h.events.indexOf("scan-ready") <
      h.events.indexOf("journal")
  );
});

test("actual unresolved scan rolls back scheduler acquisition", async () => {
  const h = incomingFixture({
    scanUnresolvedResult: [[{ blocked: 1 }]],
  });

  await assert.rejects(
    () => h.api.acquireSkipperCommercialExecution(),
    scanHoldError
  );

  assert.equal(h.state.ownerId, null);
  assert.ok(h.events.includes("rollback"));
  assert.ok(!h.events.includes("journal"));
});

test("unexpected current-run ready checkpoint rejects acquisition", async () => {
  const h = incomingFixture({
    scanReadyResult: [[{ blocked: 1 }]],
  });

  await assert.rejects(
    () => h.api.acquireSkipperCommercialExecution(),
    scanHoldError
  );

  assert.equal(h.state.ownerId, null);
  assert.ok(!h.events.includes("journal"));
});

for (const stage of [
  "incoming_sync",
  "registration_outreach",
  "incoming_replies",
  "finalizing",
]) {
  test("clear incoming evidence permits stage " + stage, async () => {
    const h = incomingFixture({
      initial: incomingRunning,
    });

    await h.api.recordSkipperCommercialStage(
      runId,
      stage
    );

    assert.equal(h.state.stage, stage);

    assert.ok(
      h.events.indexOf("scan-ready") <
        h.events.indexOf("stage")
    );
  });

  test("unresolved scan blocks stage " + stage, async () => {
    const h = incomingFixture({
      initial: incomingRunning,
      scanUnresolvedResult: [[{ blocked: 1 }]],
    });

    await assert.rejects(
      () => h.api.recordSkipperCommercialStage(
        runId,
        stage
      ),
      scanHoldError
    );

    assert.equal(h.state.ownerId, runId);
    assert.equal(h.state.stage, "incoming_sync");

    assert.ok(
      !h.events.includes("stage")
    );
  });

  test("ready scan blocks same-run advancement to " + stage, async () => {
    const h = incomingFixture({
      initial: incomingRunning,
      scanReadyResult: [[{ blocked: 1 }]],
    });

    await assert.rejects(
      () => h.api.recordSkipperCommercialStage(
        runId,
        stage
      ),
      scanHoldError
    );

    assert.equal(h.state.ownerId, runId);
    assert.ok(!h.events.includes("stage"));
  });
}

test("clear incoming evidence permits ordinary finalization", async () => {
  const h = incomingFixture({
    initial: running,
  });

  await h.api.finalizeSkipperCommercialExecution(
    runId,
    completed
  );

  assert.equal(h.state.status, "completed");
  assert.equal(h.state.ownerId, null);

  assert.ok(
    h.events.indexOf("scan-ready") <
      h.events.indexOf("release")
  );
});

for (const result of [
  completed,
  incomingDeferred,
]) {
  test("unresolved incoming scan forces review: " + result.status, async () => {
    const h = incomingFixture({
      initial: incomingRunning,
      scanUnresolvedResult: [[{ blocked: 1 }]],
    });

    await assert.rejects(
      () => h.api.finalizeSkipperCommercialExecution(
        runId,
        result
      ),
      scanHoldError
    );

    assert.equal(h.state.status, "review");
    assert.equal(h.state.ownerId, runId);

    assert.equal(
      h.state.outcomeCode,
      "CAMPAIGN_INCOMING_SCAN_RECONCILIATION_REQUIRED"
    );

    assert.ok(h.events.includes("commit"));
    assert.ok(!h.events.includes("release"));
  });
}

test("ready checkpoint permits exact incoming deferral", async () => {
  const h = incomingFixture({
    initial: incomingRunning,
    scanReadyResult: [[{ blocked: 1 }]],
  });

  await h.api.finalizeSkipperCommercialExecution(
    runId,
    incomingDeferred
  );

  assert.equal(h.state.status, "deferred");
  assert.equal(h.state.ownerId, null);

  assert.equal(
    h.state.outcomeCode,
    "INCOMING_SYNC_INCOMPLETE"
  );
});

for (const [label, result] of [
  ["completed", completed],
  ["incorrect deferral outcome", {
    ...incomingDeferred,
    outcomeCode: "OTHER_DEFERRED",
  }],
  ["incorrect deferral stage", {
    ...incomingDeferred,
    stage: "finalizing",
  }],
]) {
  test("ready checkpoint rejects " + label, async () => {
    const h = incomingFixture({
      initial: incomingRunning,
      scanReadyResult: [[{ blocked: 1 }]],
    });

    await assert.rejects(
      () => h.api.finalizeSkipperCommercialExecution(
        runId,
        result
      ),
      scanHoldError
    );

    assert.equal(h.state.status, "review");
    assert.equal(h.state.ownerId, runId);

    assert.ok(!h.events.includes("release"));
  });
}

test("unresolved hold overrides otherwise valid deferral", async () => {
  const h = incomingFixture({
    initial: incomingRunning,
    scanUnresolvedResult: [[{ blocked: 1 }]],
    scanReadyResult: [[{ blocked: 1 }]],
  });

  await assert.rejects(
    () => h.api.finalizeSkipperCommercialExecution(
      runId,
      incomingDeferred
    ),
    scanHoldError
  );

  assert.equal(h.state.status, "review");
  assert.equal(h.state.ownerId, runId);
});

test("explicit review retains ownership without requiring release evidence", async () => {
  const h = incomingFixture({
    initial: incomingRunning,
    errorAt: "scan-unresolved",
  });

  await h.api.finalizeSkipperCommercialExecution(
    runId,
    {
      ...incomingDeferred,
      status: "review",
      outcomeCode: "EXECUTION_INTERRUPTED",
    }
  );

  assert.equal(h.state.status, "review");
  assert.equal(h.state.ownerId, runId);

  assert.equal(h.scanGuardCalls.length, 0);
  assert.ok(!h.events.includes("release"));
});

test("existing transmission hold retains its outcome priority", async () => {
  const h = incomingFixture({
    initial: running,
    evidence: Object.freeze({
      ...evidence,
      unresolvedAttemptsPresent: true,
    }),
  });

  await assert.rejects(
    () => h.api.finalizeSkipperCommercialExecution(
      runId,
      completed
    ),
    /CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED/
  );

  assert.equal(h.state.status, "review");
  assert.equal(h.state.ownerId, runId);
  assert.equal(h.scanGuardCalls.length, 0);
});

for (const operation of [
  "scan-owner",
  "scan-unresolved",
  "scan-ready",
]) {
  test("unavailable scan evidence rolls back acquisition: " + operation, async () => {
    const h = incomingFixture({
      errorAt: operation,
    });

    await assert.rejects(
      () => h.api.acquireSkipperCommercialExecution()
    );

    assert.equal(h.state.ownerId, null);
    assert.ok(!h.events.includes("journal"));
  });

  test("unavailable scan evidence blocks final release: " + operation, async () => {
    const h = incomingFixture({
      initial: incomingRunning,
      errorAt: operation,
    });

    await assert.rejects(
      () => h.api.finalizeSkipperCommercialExecution(
        runId,
        incomingDeferred
      )
    );

    assert.equal(h.state.ownerId, runId);
    assert.equal(h.state.status, "running");

    assert.ok(!h.events.includes("release"));
  });
}

for (const [key, value] of [
  ["runId", otherId],
  ["ownershipVerified", false],
  ["schedulerLockedInTransaction", false],
  ["unresolvedScansPresent", "false"],
  ["currentRunReadyPresent", 0],
  ["reconciliationEvidenceOnly", false],
  ["commitConfirmed", true],
  ["mailboxReadAuthorized", true],
  ["persistenceAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["recoveryAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["automaticRetryAllowed", true],
]) {
  test("invalid incoming reconciliation receipt: " + key, async () => {
    const h = fixture({
      initial: running,

      scanEvidence: Object.freeze({
        ...clearScanEvidence,
        [key]: value,
      }),
    });

    await assert.rejects(
      () => h.api.finalizeSkipperCommercialExecution(
        runId,
        completed
      ),
      scanUnavailableError
    );

    assert.equal(h.state.ownerId, runId);
    assert.equal(h.state.status, "running");
    assert.ok(!h.events.includes("release"));
  });
}

test("mutable reconciliation receipt cannot authorize release", async () => {
  const h = fixture({
    initial: running,

    scanEvidence: {
      ...clearScanEvidence,
    },
  });

  await assert.rejects(
    () => h.api.finalizeSkipperCommercialExecution(
      runId,
      completed
    ),
    scanUnavailableError
  );

  assert.equal(h.state.ownerId, runId);
  assert.ok(!h.events.includes("release"));
});

test("cancellation after incoming inspection rolls back acquisition", async () => {
  const controller =
    new AbortController();

  const h = incomingFixture({
    afterScanGuard() {
      controller.abort();
    },
  });

  await assert.rejects(
    () => h.api.acquireSkipperCommercialExecution(
      controller.signal
    )
  );

  assert.equal(h.state.ownerId, null);
  assert.ok(!h.events.includes("journal"));
});


test("new reply queue inspection prevents release of uncertain pre-provider claim",async()=>{
 const f=fixture({initial:running,replyHolds:[{blocked:1}]});
 await assert.rejects(f.api.finalizeSkipperCommercialExecution(runId,completed),/CAMPAIGN_REPLY_QUEUE_RECONCILIATION_REQUIRED/);
 assert.equal(f.state.status,"review");assert.equal(f.state.ownerId,runId);assert.ok(!f.events.includes("release"));
 assert.ok(f.events.includes("reply-queue-inspection"));assert.ok(f.events.includes("commit"));
});
