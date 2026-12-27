import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const root = join(
  process.cwd(),
  "src/lib/executive-agent"
);

const flags = [
  "SKIPPER_COMMERCIAL_SCHEDULER_ENABLED",
  "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
  "SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_OUTREACH_SEND_ENABLED",
  "SKIPPER_LIVE_REPLY_DRAFT_ENABLED",
  "SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED",
  "SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED",
];

const runId = "11111111-1111-4111-8111-111111111111";

const pilotScope = {
  recipientEmail: "pilot@example.invalid",
  authorizedAfter: 1700000000,
  checkpointKey: "a".repeat(64),
};

function fixture(options: {
  disabled?: boolean;
  providerUnavailable?: boolean;
  busy?: boolean;
  ownershipLost?: boolean;
  scopeDenied?: boolean;
  incomplete?: boolean;
  checkpointFailure?: boolean;
  registrationReview?: boolean;
  replyError?: boolean;
  cancelDuringSync?: boolean;
  finalizationFailure?: boolean;
} = {}) {
  const events: string[] = [];
  const controller = new AbortController();

  const env = Object.fromEntries(
    flags.map(flag => [flag, "true"])
  );

  if (options.disabled) {
    env.SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED = "false";
  }

  let checkpoint = {
    nextPageToken: null as string | null,
    pagesProcessed: 0,
    messagesProcessed: 0,
  };

  let finalized: any = null;
  let executionSignal: AbortSignal | undefined;

  const dependencies: Record<string, any> = {
    "server-only": {},

    "./skipper-commercial-ai-provider": {
      isSkipperCommercialProviderConfigured:
        () => !options.providerUnavailable,
    },

    "./skipper-commercial-pilot-scope": {
      async loadSkipperCommercialPilotScope(
        signal: AbortSignal
      ) {
        assert.equal(signal, executionSignal);
        events.push("pilot");

        if (options.scopeDenied) {
          throw new Error("Synthetic authorization denial");
        }

        return pilotScope;
      },
    },

    "./skipper-campaign-registration-stage": {
      readSkipperCommercialExecutionMode() {
        return "pilot";
      },

      async runSkipperCampaignRegistrationStage() {
        throw new Error(
          "Unexpected campaign registration in pilot test"
        );
      },
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled() {
        return false;
      },
    },

    "./skipper-campaign-incoming-scan-stage": {
      async runSkipperCampaignIncomingScanStage() {
        throw new Error(
          "Unexpected campaign incoming scan in pilot test"
        );
      },
    },

    "./skipper-commercial-execution-store": {
      async acquireSkipperCommercialExecution(
        signal: AbortSignal
      ) {
        signal.throwIfAborted();
        executionSignal = signal;
        events.push("acquire");

        return options.busy ? null : runId;
      },

      async assertSkipperCommercialExecution(
        id: string,
        signal: AbortSignal
      ) {
        assert.equal(id, runId);
        assert.equal(signal, executionSignal);

        signal.throwIfAborted();

        if (options.ownershipLost) {
          throw new Error("Synthetic ownership loss");
        }
      },

      async recordSkipperCommercialStage(
        id: string,
        stage: string,
        signal: AbortSignal
      ) {
        assert.equal(id, runId);
        assert.equal(signal, executionSignal);
        signal.throwIfAborted();

        events.push("stage:" + stage);
      },

      async finalizeSkipperCommercialExecution(
        id: string,
        result: any,
        ...extra: unknown[]
      ) {
        assert.equal(id, runId);
        assert.equal(extra.length, 0);

        events.push("finalize");

        if (options.finalizationFailure) {
          throw new Error("Synthetic finalization failure");
        }

        finalized = result;
      },
    },

    "./skipper-commercial-pagination-store": {
      async loadSkipperPaginationCheckpoint(
        id: string,
        key: string,
        signal: AbortSignal
      ) {
        assert.equal(id, runId);
        assert.equal(key, pilotScope.checkpointKey);
        assert.equal(signal, executionSignal);

        events.push("load");
        return { ...checkpoint };
      },

      async persistSkipperPaginationCheckpoint(
        id: string,
        next: typeof checkpoint,
        key: string,
        signal: AbortSignal
      ) {
        assert.equal(id, runId);
        assert.equal(key, pilotScope.checkpointKey);
        assert.equal(signal, executionSignal);
        signal.throwIfAborted();

        events.push("persist");

        if (options.checkpointFailure) {
          throw new Error("Synthetic checkpoint failure");
        }

        checkpoint = { ...next };
      },
    },

    "./skipper-correspondence-store": {
      async syncSkipperCorrespondencePage(
        token: string | undefined,
        signal: AbortSignal,
        scope: typeof pilotScope
      ) {
        assert.equal(
          token,
          checkpoint.nextPageToken ?? undefined
        );

        assert.equal(signal, executionSignal);
        assert.equal(scope, pilotScope);

        events.push("sync");

        if (options.cancelDuringSync) {
          controller.abort();
        }

        return {
          processed: 2,
          nextPageToken:
            options.incomplete ? "synthetic-page-2" : null,
        };
      },
    },

    "./skipper-registration-outreach-delivery": {
      async deliverAutomaticSkipperRegistrationOutreach(
        signal: AbortSignal
      ) {
        assert.equal(signal, executionSignal);
        signal.throwIfAborted();

        events.push("registration");

        return {
          sent: options.registrationReview ? 0 : 1,
          review: options.registrationReview ? 1 : 0,
        };
      },
    },

    "./skipper-incoming-reply-worker": {
      async runSkipperIncomingReplyWorker(
        signal: AbortSignal
      ) {
        assert.equal(signal, executionSignal);
        signal.throwIfAborted();

        events.push("replies");

        return {
          sent: options.replyError ? 0 : 1,
          review: 0,
          errors: options.replyError ? 1 : 0,
        };
      },
    },
  };

  function loadActual(filename: string) {
    const source = readFileSync(
      join(root, filename),
      "utf8"
    );

    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    });

    assert.equal(
      compiled.diagnostics?.filter(
        d => d.category === ts.DiagnosticCategory.Error
      ).length ?? 0,
      0
    );

    const module = { exports: {} as any };

    runInNewContext(compiled.outputText, {
      module,
      exports: module.exports,
      AbortSignal,
      AbortController,
      process: { env },

      require(name: string) {
        if (
          !Object.prototype.hasOwnProperty.call(
            dependencies, name
          )
        ) {
          throw new Error(
            "TEST GUARD: Unexpected dependency " + name
          );
        }

        return dependencies[name];
      },

      fetch() {
        throw new Error("TEST GUARD: Network prohibited");
      },
    }, { filename });

    return module.exports;
  }

  dependencies["./skipper-commercial-orchestrator"] =
    loadActual("skipper-commercial-orchestrator.ts");

  dependencies["./skipper-commercial-pagination"] =
    loadActual("skipper-commercial-pagination.ts");

  const adapter = loadActual(
    "skipper-commercial-execution.ts"
  );

  return {
    events,
    controller,
    execute: () =>
      adapter.runSkipperCommercialExecution(
        controller.signal
      ),
    finalized: () => finalized,
    checkpoint: () => checkpoint,
  };
}

test("actual adapter completes ordered lifecycle", async () => {
  const f = fixture();
  const result = await f.execute();

  assert.equal(result.status, "completed");
  assert.equal(result.runId, runId);
  assert.equal(result.synchronizedCount, 2);
  assert.equal(result.registrationSentCount, 1);
  assert.equal(result.replySentCount, 1);

  assert.deepEqual(f.events, [
    "acquire",
    "stage:incoming_sync",
    "pilot",
    "load",
    "sync",
    "persist",
    "stage:registration_outreach",
    "registration",
    "stage:incoming_replies",
    "replies",
    "stage:finalizing",
    "finalize",
  ]);

  assert.equal(f.finalized().status, "completed");
});

test("disabled adapter performs no external work", async () => {
  const f = fixture({ disabled: true });

  assert.equal((await f.execute()).status, "disabled");
  assert.equal(f.events.length, 0);
});

test("missing AI configuration blocks execution", async () => {
  const f = fixture({ providerUnavailable: true });

  assert.equal((await f.execute()).status, "disabled");
  assert.equal(f.events.length, 0);
});

test("busy scheduler does not invoke workers", async () => {
  const f = fixture({ busy: true });

  assert.equal((await f.execute()).status, "busy");
  assert.deepEqual(f.events, ["acquire"]);
});

test("lost ownership prevents synchronization", async () => {
  const f = fixture({ ownershipLost: true });

  assert.equal((await f.execute()).status, "review");
  assert.equal(f.events.includes("sync"), false);
  assert.equal(f.finalized().status, "review");
});

test("denied pilot scope prevents outbound execution", async () => {
  const f = fixture({ scopeDenied: true });

  assert.equal((await f.execute()).status, "review");
  assert.equal(f.events.includes("sync"), false);
  assert.equal(f.events.includes("registration"), false);
  assert.equal(f.events.includes("replies"), false);
});

test("incomplete synchronization defers outbound work", async () => {
  const f = fixture({ incomplete: true });

  assert.equal((await f.execute()).status, "deferred");

  assert.equal(
    f.checkpoint().nextPageToken,
    "synthetic-page-2"
  );

  assert.equal(f.events.includes("registration"), false);
  assert.equal(f.events.includes("replies"), false);
  assert.equal(f.finalized().status, "deferred");
});

test("checkpoint failure blocks outbound workers", async () => {
  const f = fixture({ checkpointFailure: true });

  assert.equal((await f.execute()).status, "review");
  assert.equal(f.events.includes("registration"), false);
  assert.equal(f.events.includes("replies"), false);
});

test("uncertain registration prevents reply execution", async () => {
  const f = fixture({ registrationReview: true });
  const result = await f.execute();

  assert.equal(result.status, "review");

  assert.equal(
    result.outcomeCode,
    "REGISTRATION_REVIEW_REQUIRED"
  );

  assert.equal(f.events.includes("replies"), false);
});

test("reply errors require reconciliation", async () => {
  const f = fixture({ replyError: true });
  const result = await f.execute();

  assert.equal(result.status, "review");

  assert.equal(
    result.outcomeCode,
    "REPLY_REVIEW_REQUIRED"
  );
});

test("cancellation prevents checkpoint persistence", async () => {
  const f = fixture({ cancelDuringSync: true });
  const result = await f.execute();

  assert.equal(result.status, "review");
  assert.equal(result.outcomeCode, "EXECUTION_CANCELLED");
  assert.equal(f.events.includes("persist"), false);
  assert.equal(f.events.includes("registration"), false);
  assert.equal(f.finalized().status, "review");
});

test("pre-cancelled adapter never acquires ownership", async () => {
  const f = fixture();
  f.controller.abort();

  await assert.rejects(f.execute());
  assert.equal(f.events.length, 0);
});

test("failed finalization cannot report success", async () => {
  const f = fixture({ finalizationFailure: true });

  await assert.rejects(
    f.execute(),
    /Synthetic finalization failure/
  );

  assert.equal(f.finalized(), null);
  assert.equal(f.events.at(-1), "finalize");
});
