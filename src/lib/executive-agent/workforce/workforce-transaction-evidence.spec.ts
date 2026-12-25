import assert from "node:assert/strict";
import { test } from "node:test";

import {
  collectWorkforceTransactionEvidence,
  type WorkforceTransactionPort,
} from "./workforce-transaction-evidence";

type Options = {
  failBegin?: boolean;
  failMutation?: boolean;
  failCommit?: boolean;
  failRollback?: boolean;
  failEnd?: boolean;
  failDestroy?: boolean;
  affectedRows?: unknown;
};

function fixture(options: Options = {}) {
  const events: string[] = [];

  function failure(): never {
    throw new Error(
      "Synthetic sensitive database driver detail."
    );
  }

  const connection: WorkforceTransactionPort = {
    async beginTransaction() {
      events.push("begin");
      if (options.failBegin) failure();
    },

    async commit() {
      events.push("commit");
      if (options.failCommit) failure();
    },

    async rollback() {
      events.push("rollback");
      if (options.failRollback) failure();
    },

    async end() {
      events.push("end");
      if (options.failEnd) failure();
    },

    destroy() {
      events.push("destroy");
      if (options.failDestroy) failure();
    },
  };

  async function mutate() {
    events.push("mutation");

    if (options.failMutation) failure();

    return Object.hasOwn(options, "affectedRows")
      ? options.affectedRows
      : 1;
  }

  return {
    connection,
    mutate,
    events,
    run: () =>
      collectWorkforceTransactionEvidence(
        connection,
        mutate
      ),
  };
}

const scenarios = [
  {
    name: "acknowledged transaction commit",
    options: {},
    status: "committed",
    committed: true,
    events: ["begin", "mutation", "commit", "end"],
  },
  {
    name: "begin failure prevents mutation",
    options: { failBegin: true },
    status: "not-attempted",
    committed: false,
    events: ["begin", "destroy"],
  },
  {
    name: "mutation failure with acknowledged rollback",
    options: { failMutation: true },
    status: "rejected",
    committed: false,
    events: ["begin", "mutation", "rollback", "end"],
  },
  {
    name: "mutation and rollback failure",
    options: {
      failMutation: true,
      failRollback: true,
    },
    status: "indeterminate",
    committed: null,
    events: [
      "begin", "mutation", "rollback", "destroy",
    ],
  },
  {
    name: "commit acknowledgment failure",
    options: { failCommit: true },
    status: "indeterminate",
    committed: null,
    events: [
      "begin", "mutation", "commit", "destroy",
    ],
  },
  {
    name: "acknowledged commit followed by cleanup failure",
    options: { failEnd: true },
    status: "committed-cleanup-failed",
    committed: true,
    events: [
      "begin", "mutation", "commit", "end", "destroy",
    ],
  },
  {
    name: "commit and destruction failure",
    options: {
      failCommit: true,
      failDestroy: true,
    },
    status: "indeterminate",
    committed: null,
    events: [
      "begin", "mutation", "commit", "destroy",
    ],
  },
  {
    name: "commit preserved despite destruction failure",
    options: {
      failEnd: true,
      failDestroy: true,
    },
    status: "committed-cleanup-failed",
    committed: true,
    events: [
      "begin", "mutation", "commit", "end", "destroy",
    ],
  },
  {
    name: "acknowledged rollback followed by cleanup failure",
    options: {
      failMutation: true,
      failEnd: true,
    },
    status: "rejected",
    committed: false,
    events: [
      "begin", "mutation", "rollback", "end", "destroy",
    ],
  },
  {
    name: "begin and destruction failure",
    options: {
      failBegin: true,
      failDestroy: true,
    },
    status: "not-attempted",
    committed: false,
    events: ["begin", "destroy"],
  },
] as const;

for (const scenario of scenarios) {
  test(scenario.name, async () => {
    const f = fixture(scenario.options);
    const result = await f.run();

    assert.equal(result.status, scenario.status);
    assert.equal(result.committed, scenario.committed);
    assert.deepEqual(f.events, scenario.events);

    assert.equal(result.automaticRetryAllowed, false);
    assert.equal(
      result.credentialIssuanceAuthorized,
      false
    );
    assert.equal(result.operationalAuthority, false);
    assert.equal(Object.isFrozen(result), true);

    assert.equal(
      f.events.filter(e => e === "mutation").length,
      scenario.options &&
      "failBegin" in scenario.options
        ? 0
        : 1
    );
  });
}

for (const affectedRows of [
  0,
  2,
  -1,
  1.5,
  NaN,
  Infinity,
  "1",
  true,
  null,
  undefined,
  {},
  [1],
]) {
  test(
    `invalid affected-row result: ${String(affectedRows)}`,
    async () => {
      const f = fixture({ affectedRows });
      const result = await f.run();

      assert.equal(result.status, "rejected");
      assert.equal(result.committed, false);

      assert.deepEqual(f.events, [
        "begin",
        "mutation",
        "rollback",
        "end",
      ]);

      assert.equal(result.automaticRetryAllowed, false);
      assert.equal(
        result.credentialIssuanceAuthorized,
        false
      );
    }
  );
}
