import test from "node:test";
import assert from "node:assert/strict";

import {
  collectWorkforceCreationEvidence,
} from "./workforce-creation-sequence";

import {
  WORKFORCE_AGENT_INSERT_SQL,
  WORKFORCE_GOVERNANCE_INSERT_SQL,
} from "./workforce-creation-statements";

const context = {
  agentId: "5a1f2026-0000-4000-8000-000000000001",
  adminUserId: 1,
  approvalId: "5a2f0000-0000-4000-8000-000000000001",
};

const payload = {
  design: {
    name: "Validation Agent",
    role: "Receptionist",
    purpose: "Assist visitors.",
    duties: ["Provide approved information."],
    runtimeType: "receptionist",
  },
};

function fixture(options: {
  results?: unknown[];
  failStatement?: number;
  failCommit?: boolean;
  failRollback?: boolean;
  failEnd?: boolean;
} = {}) {

  const events: string[] = [];

  const statements: {
    sql: string;
    parameters: readonly (string | number)[];
  }[] = [];

  const port = {

    async beginTransaction() {
      events.push("begin");
    },

    async execute(
      sql: string,
      parameters: readonly (string | number)[]
    ): Promise<readonly [unknown, unknown]> {

      const index = statements.length;

      statements.push({ sql, parameters });

      events.push(`execute-${index + 1}`);

      if (options.failStatement === index + 1) {
        throw new Error("Sensitive driver error");
      }

      const result = options.results
        ? options.results[index]
        : { affectedRows: 1 };

      return [result, []];
    },

    async commit() {
      events.push("commit");

      if (options.failCommit) {
        throw new Error("Commit failed");
      }
    },

    async rollback() {
      events.push("rollback");

      if (options.failRollback) {
        throw new Error("Rollback failed");
      }
    },

    async end() {
      events.push("end");

      if (options.failEnd) {
        throw new Error("Close failed");
      }
    },

    destroy() {
      events.push("destroy");
    },
  };

  return {
    port,
    events,
    statements,

    run() {
      return collectWorkforceCreationEvidence(
        port,
        context,
        payload
      );
    },
  };
}

test("both insertions precede commitment", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.outcome.status, "committed");

  assert.deepEqual(f.events, [
    "begin",
    "execute-1",
    "execute-2",
    "commit",
    "end",
  ]);
});

test("only fixed creation SQL is dispatched", async () => {
  const f = fixture();

  await f.run();

  assert.deepEqual(
    f.statements.map(s => s.sql),
    [
      WORKFORCE_AGENT_INSERT_SQL,
      WORKFORCE_GOVERNANCE_INSERT_SQL,
    ]
  );
});

test("both records use the same validated identity", async () => {
  const f = fixture();

  await f.run();

  assert.equal(
    f.statements[0].parameters[0],
    context.agentId
  );

  assert.equal(
    f.statements[1].parameters[0],
    context.agentId
  );

  assert.equal(
    f.statements[1].parameters[2],
    context.approvalId
  );
});

test("parameters are immutable", async () => {
  const f = fixture();

  await f.run();

  for (const statement of f.statements) {
    assert.ok(
      Object.isFrozen(statement.parameters)
    );
  }
});

test("first insertion conflict prevents second insertion", async () => {
  const f = fixture({
    results: [{ affectedRows: 0 }],
  });

  const result = await f.run();

  assert.equal(result.outcome.status, "rejected");

  assert.deepEqual(f.events, [
    "begin",
    "execute-1",
    "rollback",
    "end",
  ]);
});

test("second insertion conflict prevents commitment", async () => {
  const f = fixture({
    results: [
      { affectedRows: 1 },
      { affectedRows: 0 },
    ],
  });

  const result = await f.run();

  assert.equal(result.outcome.status, "rejected");

  assert.deepEqual(f.events, [
    "begin",
    "execute-1",
    "execute-2",
    "rollback",
    "end",
  ]);
});

test("unexpected affected-row counts are rejected", async () => {
  for (const affectedRows of [
    2, -1, 1.5, "1", true, null, NaN,
  ]) {
    const f = fixture({
      results: [{ affectedRows }],
    });

    const result = await f.run();

    assert.equal(result.outcome.status, "rejected");
    assert.equal(f.events.includes("commit"), false);
    assert.equal(f.statements.length, 1);
  }
});

test("malformed SQL results are rejected", async () => {
  for (const value of [
    null,
    undefined,
    [],
    {},
    1,
    "success",
    Object.create({ affectedRows: 1 }),
  ]) {
    const f = fixture({
      results: [value],
    });

    const result = await f.run();

    assert.equal(result.outcome.status, "rejected");
    assert.equal(f.events.includes("commit"), false);
  }
});

test("first statement exception prevents second insertion", async () => {
  const f = fixture({
    failStatement: 1,
  });

  const result = await f.run();

  assert.equal(result.outcome.status, "rejected");
  assert.equal(f.statements.length, 1);
  assert.equal(f.events.includes("commit"), false);
});

test("second statement exception triggers rollback", async () => {
  const f = fixture({
    failStatement: 2,
  });

  const result = await f.run();

  assert.equal(result.outcome.status, "rejected");
  assert.ok(f.events.includes("rollback"));
  assert.equal(f.events.includes("commit"), false);
});

test("rollback failure preserves uncertainty", async () => {
  const f = fixture({
    failStatement: 2,
    failRollback: true,
  });

  const result = await f.run();

  assert.equal(
    result.outcome.status,
    "indeterminate"
  );

  assert.equal(result.outcome.committed, null);
  assert.ok(f.events.includes("destroy"));
});

test("commit failure never triggers automatic retry", async () => {
  const f = fixture({
    failCommit: true,
  });

  const result = await f.run();

  assert.equal(
    result.outcome.status,
    "indeterminate"
  );

  assert.equal(
    result.outcome.automaticRetryAllowed,
    false
  );

  assert.equal(
    f.events.filter(e => e === "commit").length,
    1
  );

  assert.equal(f.events.includes("rollback"), false);
});

test("cleanup failure preserves acknowledged commit", async () => {
  const f = fixture({
    failEnd: true,
  });

  const result = await f.run();

  assert.equal(
    result.outcome.status,
    "committed-cleanup-failed"
  );

  assert.equal(result.outcome.committed, true);
  assert.ok(f.events.includes("destroy"));
});

test("invalid creation context dispatches nothing", async () => {
  const f = fixture();

  await assert.rejects(
    collectWorkforceCreationEvidence(
      f.port,
      { ...context, adminUserId: 0 },
      payload
    )
  );

  assert.deepEqual(f.events, []);
});

test("invalid creation payload dispatches nothing", async () => {
  const f = fixture();

  await assert.rejects(
    collectWorkforceCreationEvidence(
      f.port,
      context,
      {
        design: {
          ...payload.design,
          status: "active",
        },
      }
    )
  );

  assert.deepEqual(f.events, []);
});

test("a consumed execution port cannot be reused", async () => {
  const f = fixture();

  await f.run();

  await assert.rejects(f.run());

  assert.equal(
    f.events.filter(e => e === "begin").length,
    1
  );
});

test("concurrent requests cannot reuse the same port", async () => {
  const f = fixture();

  const results = await Promise.allSettled(
    Array.from(
      { length: 20 },
      () => f.run()
    )
  );

  assert.equal(
    results.filter(
      r => r.status === "fulfilled"
    ).length,
    1
  );

  assert.equal(f.statements.length, 2);
});

test("successful persistence evidence grants no authority", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(Object.isFrozen(result));
  assert.equal(result.operationalAuthority, false);
  assert.equal(result.credentialIssuanceAuthorized, false);
  assert.equal(result.activationRequiresSeparateApproval, true);
  assert.equal(result.outcome.automaticRetryAllowed, false);
});

test("caller mutation cannot change prepared parameters", async () => {
  const f = fixture();

  const mutablePayload = {
    design: {
      ...payload.design,
      duties: [...payload.design.duties],
    },
  };

  const pending =
    collectWorkforceCreationEvidence(
      f.port,
      context,
      mutablePayload
    );

  mutablePayload.design.name = "Changed name";
  mutablePayload.design.duties.push("Unreviewed duty");

  await pending;

  assert.equal(
    f.statements[0].parameters[2],
    payload.design.name
  );

  assert.equal(
    String(f.statements[0].parameters[4])
      .includes("Unreviewed duty"),
    false
  );
});

test("independent execution ports remain independent", async () => {
  const first = fixture();
  const second = fixture();

  const results = await Promise.all([
    first.run(),
    second.run(),
  ]);

  assert.equal(
    results[0].outcome.status,
    "committed"
  );

  assert.equal(
    results[1].outcome.status,
    "committed"
  );

  assert.equal(first.statements.length, 2);
  assert.equal(second.statements.length, 2);
});

function deferredResult() {
  let resolve!: (
    value: readonly [unknown, unknown]
  ) => void;

  let reject!: (reason: unknown) => void;

  const promise = new Promise<
    readonly [unknown, unknown]
  >((yes, no) => {
    resolve = yes;
    reject = no;
  });

  return { promise, resolve, reject };
}

function nextTurn(): Promise<void> {
  return new Promise(resolve => {
    setImmediate(resolve);
  });
}

test("late first insertion cannot dispatch governance", async () => {
  const f = fixture();
  const pending = deferredResult();

  let dispatches = 0;

  f.port.execute = async () => {
    dispatches++;
    f.events.push("stalled-insert");

    return pending.promise;
  };

  const result =
    await collectWorkforceCreationEvidence(
      f.port,
      context,
      payload,
      20
    );

  assert.equal(result.outcome.status, "indeterminate");
  assert.equal(result.outcome.committed, null);
  assert.equal(dispatches, 1);

  assert.deepEqual(f.events, [
    "begin",
    "stalled-insert",
    "destroy",
  ]);

  pending.resolve([{ affectedRows: 1 }, []]);

  await nextTurn();

  assert.equal(dispatches, 1);
  assert.equal(f.events.includes("commit"), false);
  assert.equal(f.events.includes("rollback"), false);
});

test("late first insertion rejection remains contained", async () => {
  const f = fixture();
  const pending = deferredResult();

  let dispatches = 0;

  f.port.execute = async () => {
    dispatches++;
    return pending.promise;
  };

  const result =
    await collectWorkforceCreationEvidence(
      f.port,
      context,
      payload,
      20
    );

  assert.equal(result.outcome.status, "indeterminate");

  pending.reject(new Error("Late driver failure"));

  await nextTurn();

  assert.equal(dispatches, 1);
  assert.equal(f.events.includes("commit"), false);
});

test("late governance insertion cannot trigger commitment", async () => {
  const f = fixture();
  const pending = deferredResult();

  let dispatches = 0;

  f.port.execute = async () => {
    dispatches++;

    f.events.push(`insert-${dispatches}`);

    if (dispatches === 1) {
      return [{ affectedRows: 1 }, []];
    }

    return pending.promise;
  };

  const result =
    await collectWorkforceCreationEvidence(
      f.port,
      context,
      payload,
      20
    );

  assert.equal(result.outcome.status, "indeterminate");

  pending.resolve([{ affectedRows: 1 }, []]);

  await nextTurn();

  assert.equal(dispatches, 2);

  assert.deepEqual(f.events, [
    "begin",
    "insert-1",
    "insert-2",
    "destroy",
  ]);
});

test("late governance rejection cannot trigger rollback", async () => {
  const f = fixture();
  const pending = deferredResult();

  let dispatches = 0;

  f.port.execute = async () => {
    dispatches++;

    if (dispatches === 1) {
      return [{ affectedRows: 1 }, []];
    }

    return pending.promise;
  };

  const result =
    await collectWorkforceCreationEvidence(
      f.port,
      context,
      payload,
      20
    );

  assert.equal(result.outcome.status, "indeterminate");

  pending.reject(new Error("Late governance failure"));

  await nextTurn();

  assert.equal(dispatches, 2);
  assert.equal(f.events.includes("rollback"), false);
  assert.equal(f.events.includes("commit"), false);
});

test("timed out execution port cannot be reused", async () => {
  const f = fixture();
  const pending = deferredResult();

  f.port.execute = async () => pending.promise;

  await collectWorkforceCreationEvidence(
    f.port,
    context,
    payload,
    20
  );

  await assert.rejects(f.run());

  pending.resolve([{ affectedRows: 1 }, []]);

  await nextTurn();

  assert.equal(
    f.events.filter(e => e === "begin").length,
    1
  );
});

test("timeout evidence never authorizes credentials or retries", async () => {
  const f = fixture();
  const pending = deferredResult();

  f.port.execute = async () => pending.promise;

  const result =
    await collectWorkforceCreationEvidence(
      f.port,
      context,
      payload,
      20
    );

  assert.equal(result.outcome.automaticRetryAllowed, false);
  assert.equal(result.outcome.reconciliationRequired, true);
  assert.equal(result.credentialIssuanceAuthorized, false);
  assert.equal(result.operationalAuthority, false);

  pending.resolve([{ affectedRows: 1 }, []]);

  await nextTurn();
});

test("invalid statement deadlines dispatch nothing", async () => {
  for (const timeout of [
    0, -1, 1.5, 5001, NaN, Infinity,
  ]) {
    const f = fixture();

    await assert.rejects(
      collectWorkforceCreationEvidence(
        f.port,
        context,
        payload,
        timeout
      )
    );

    assert.deepEqual(f.events, []);
  }
});

test("ordinary SQL failure still permits confirmed rollback", async () => {
  const f = fixture({
    failStatement: 2,
  });

  const result =
    await collectWorkforceCreationEvidence(
      f.port,
      context,
      payload,
      1000
    );

  assert.equal(result.outcome.status, "rejected");

  assert.deepEqual(f.events, [
    "begin",
    "execute-1",
    "execute-2",
    "rollback",
    "end",
  ]);
});
