import assert from "node:assert/strict";
import { test } from "node:test";

import {
  collectWorkforceTransactionEvidence,
  type WorkforceTransactionPort,
} from "./workforce-transaction-evidence";

import {
  withWorkforceVerificationDeadline,
  WorkforceVerificationTimeoutError,
} from "./workforce-database-deadline";

type Stage =
  | "begin"
  | "mutation"
  | "commit"
  | "rollback"
  | "end";

function fixture(
  stalledStage: Stage,
  lateReject = false
) {
  const events: string[] = [];

  let release!: () => void;
  let reject!: (error: Error) => void;

  const pending = new Promise<void>(
    (resolve, rejectPromise) => {
      release = resolve;
      reject = rejectPromise;
    }
  );

  async function stage(name: Stage) {
    events.push(name);

    if (name === stalledStage) {
      await pending;
    }
  }

  const connection: WorkforceTransactionPort = {
    beginTransaction: () => stage("begin"),
    commit: () => stage("commit"),
    rollback: () => stage("rollback"),
    end: () => stage("end"),

    destroy() {
      events.push("destroy");
    },
  };

  async function mutate() {
    await stage("mutation");

    if (stalledStage === "rollback") {
      throw new Error(
        "Synthetic mutation rejection."
      );
    }

    return 1;
  }

  return {
    events,

    run: () =>
      collectWorkforceTransactionEvidence(
        connection,
        mutate
      ),

    finish() {
      if (lateReject) {
        reject(
          new Error("Synthetic late rejection.")
        );
      } else {
        release();
      }
    },
  };
}

const scenarios = [
  {
    stage: "begin",
    status: "not-attempted",
    committed: false,
    events: ["begin", "destroy"],
  },
  {
    stage: "mutation",
    status: "indeterminate",
    committed: null,
    events: ["begin", "mutation", "destroy"],
  },
  {
    stage: "commit",
    status: "indeterminate",
    committed: null,
    events: [
      "begin", "mutation", "commit", "destroy",
    ],
  },
  {
    stage: "rollback",
    status: "indeterminate",
    committed: null,
    events: [
      "begin", "mutation", "rollback", "destroy",
    ],
  },
  {
    stage: "end",
    status: "committed-cleanup-failed",
    committed: true,
    events: [
      "begin", "mutation", "commit", "end", "destroy",
    ],
  },
] as const;

test(
  "deadline expiration has a distinct error type",
  async () => {
    await assert.rejects(
      withWorkforceVerificationDeadline(
        () => new Promise<void>(() => {}),
        10
      ),
      error => {
        assert.ok(
          error instanceof
            WorkforceVerificationTimeoutError
        );

        assert.equal(
          error.message,
          "Workforce database verification timed out."
        );

        return true;
      }
    );
  }
);

for (const scenario of scenarios) {
  for (const lateReject of [false, true]) {
    test(
      `${scenario.stage} timeout with late ` +
      `${lateReject ? "rejection" : "completion"}`,
      {
        timeout: 15000,
        concurrency: true,
      },
      async () => {
        const f = fixture(
          scenario.stage,
          lateReject
        );

        const result = await f.run();

        assert.equal(
          result.status,
          scenario.status
        );

        assert.equal(
          result.committed,
          scenario.committed
        );

        assert.deepEqual(
          f.events,
          scenario.events
        );

        assert.equal(
          result.automaticRetryAllowed,
          false
        );

        assert.equal(
          result.credentialIssuanceAuthorized,
          false
        );

        assert.equal(
          result.operationalAuthority,
          false
        );

        f.finish();

        await new Promise<void>(resolve =>
          setImmediate(resolve)
        );

        assert.deepEqual(
          f.events,
          scenario.events
        );

        assert.equal(
          f.events.filter(
            event => event === "destroy"
          ).length,
          1
        );

        assert.equal(
          result.status,
          scenario.status
        );

        assert.equal(
          Object.isFrozen(result),
          true
        );
      }
    );
  }
}
