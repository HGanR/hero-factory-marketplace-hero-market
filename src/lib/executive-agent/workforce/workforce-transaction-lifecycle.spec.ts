import test from "node:test";
import assert from "node:assert/strict";

import {
  createWorkforceTransactionLifecycle,
} from "./workforce-transaction-lifecycle";

import {
  createWorkforceTransactionHandoff,
} from "./workforce-transaction-handoff";

import {
  collectWorkforceTransactionEvidence,
} from "./workforce-transaction-evidence";

type Operation =
  | "begin"
  | "commit"
  | "rollback"
  | "end";

function fixture(options: {
  fail?: Operation;
  failRetirement?: boolean;
} = {}) {

  const events: string[] = [];

  async function operation(
    name: Operation
  ): Promise<void> {
    events.push(name);

    if (options.fail === name) {
      throw new Error("sensitive driver error");
    }
  }

  const driver = {
    beginTransaction: () => operation("begin"),
    commit: () => operation("commit"),
    rollback: () => operation("rollback"),
    end: () => operation("end"),

    destroy() {
      events.push("driver-destroy");
    },
  };

  const handoff =
    createWorkforceTransactionHandoff(() => {
      events.push("transport-retire");

      if (options.failRetirement) {
        throw new Error("sensitive transport error");
      }
    });

  const owner = handoff.handoff();

  assert.ok(owner);

  const lifecycle =
    createWorkforceTransactionLifecycle(
      driver,
      owner
    );

  return {
    driver,
    owner,
    lifecycle,
    events,
    handoff,
  };
}

test("successful lifecycle retires owned transport", async () => {
  const f = fixture();

  await f.lifecycle.beginTransaction();
  await f.lifecycle.commit();
  await f.lifecycle.end();

  assert.deepEqual(f.events, [
    "begin",
    "commit",
    "end",
    "transport-retire",
  ]);
});

test("rollback lifecycle retires owned transport", async () => {
  const f = fixture();

  await f.lifecycle.beginTransaction();
  await f.lifecycle.rollback();
  await f.lifecycle.end();

  assert.deepEqual(f.events, [
    "begin",
    "rollback",
    "end",
    "transport-retire",
  ]);
});

test("commit before begin is rejected", async () => {
  const f = fixture();

  await assert.rejects(f.lifecycle.commit());

  assert.deepEqual(f.events, []);

  f.lifecycle.destroy();
});

test("rollback before begin is rejected", async () => {
  const f = fixture();

  await assert.rejects(f.lifecycle.rollback());

  assert.deepEqual(f.events, []);

  f.lifecycle.destroy();
});

test("premature graceful close is rejected", async () => {
  const f = fixture();

  await assert.rejects(f.lifecycle.end());

  assert.deepEqual(f.events, []);

  f.lifecycle.destroy();
});

test("duplicate begin is rejected", async () => {
  const f = fixture();

  await f.lifecycle.beginTransaction();

  await assert.rejects(
    f.lifecycle.beginTransaction()
  );

  f.lifecycle.destroy();

  assert.deepEqual(f.events, [
    "begin",
    "transport-retire",
  ]);
});

test("duplicate commit is rejected", async () => {
  const f = fixture();

  await f.lifecycle.beginTransaction();
  await f.lifecycle.commit();

  await assert.rejects(f.lifecycle.commit());

  await f.lifecycle.end();

  assert.equal(
    f.events.filter(e => e === "commit").length,
    1
  );
});

test("rollback after commit is rejected", async () => {
  const f = fixture();

  await f.lifecycle.beginTransaction();
  await f.lifecycle.commit();

  await assert.rejects(f.lifecycle.rollback());

  await f.lifecycle.end();

  assert.equal(
    f.events.includes("rollback"),
    false
  );
});

test("commit after rollback is rejected", async () => {
  const f = fixture();

  await f.lifecycle.beginTransaction();
  await f.lifecycle.rollback();

  await assert.rejects(f.lifecycle.commit());

  await f.lifecycle.end();

  assert.equal(
    f.events.includes("commit"),
    false
  );
});

test("retired lifecycle cannot execute again", async () => {
  const f = fixture();

  f.lifecycle.destroy();

  await assert.rejects(
    f.lifecycle.beginTransaction()
  );

  await assert.rejects(f.lifecycle.commit());
  await assert.rejects(f.lifecycle.rollback());
  await assert.rejects(f.lifecycle.end());

  assert.deepEqual(f.events, [
    "transport-retire",
  ]);
});

test("forced retirement never invokes driver destroy", () => {
  const f = fixture();

  f.lifecycle.destroy();
  f.lifecycle.destroy();

  assert.deepEqual(f.events, [
    "transport-retire",
  ]);
});

test("driver cannot be wrapped twice", () => {
  const f = fixture();
  const other = fixture();

  assert.throws(() =>
    createWorkforceTransactionLifecycle(
      f.driver,
      other.owner
    )
  );

  f.lifecycle.destroy();
  other.lifecycle.destroy();
});

test("ownership cannot be wrapped twice", () => {
  const f = fixture();

  assert.throws(() =>
    createWorkforceTransactionLifecycle(
      { ...f.driver },
      f.owner
    )
  );

  f.lifecycle.destroy();
});

test("adapter exposes only transaction lifecycle methods", () => {
  const f = fixture();

  assert.ok(Object.isFrozen(f.lifecycle));

  assert.deepEqual(
    Object.keys(f.lifecycle).sort(),
    [
      "beginTransaction",
      "commit",
      "rollback",
      "end",
      "destroy",
    ].sort()
  );

  f.lifecycle.destroy();
});

test("concurrent begin requests dispatch exactly once", async () => {
  const f = fixture();

  const results = await Promise.allSettled(
    Array.from(
      { length: 25 },
      () => f.lifecycle.beginTransaction()
    )
  );

  assert.equal(
    results.filter(
      result => result.status === "fulfilled"
    ).length,
    1
  );

  assert.equal(
    f.events.filter(e => e === "begin").length,
    1
  );

  f.lifecycle.destroy();
});

test("competing commit and rollback cannot both execute", async () => {
  const f = fixture();

  await f.lifecycle.beginTransaction();

  const results = await Promise.allSettled([
    f.lifecycle.commit(),
    f.lifecycle.rollback(),
  ]);

  assert.equal(
    results.filter(
      result => result.status === "fulfilled"
    ).length,
    1
  );

  assert.equal(
    f.events.includes("rollback"),
    false
  );

  await f.lifecycle.end();
});

test("late begin completion cannot restore retired lifecycle", async () => {
  let resolveBegin!: () => void;

  const pending = new Promise<void>(
    resolve => {
      resolveBegin = resolve;
    }
  );

  let retirements = 0;

  const handoff =
    createWorkforceTransactionHandoff(() => {
      retirements++;
    });

  const owner = handoff.handoff();

  assert.ok(owner);

  const lifecycle =
    createWorkforceTransactionLifecycle({
      beginTransaction: () => pending,
      async commit() {},
      async rollback() {},
      async end() {},
    }, owner);

  const begin = lifecycle.beginTransaction();

  lifecycle.destroy();

  resolveBegin();

  await assert.rejects(begin);
  await assert.rejects(lifecycle.commit());

  assert.equal(retirements, 1);
});

test("retirement failure remains terminal", async () => {
  const f = fixture({
    failRetirement: true,
  });

  assert.throws(
    () => f.lifecycle.destroy(),
    {
      message:
        "Workforce transaction lifecycle unavailable.",
    }
  );

  f.lifecycle.destroy();

  await assert.rejects(
    f.lifecycle.beginTransaction()
  );

  assert.deepEqual(f.events, [
    "transport-retire",
  ]);
});

test("collector integrates with simulated successful mutation", async () => {
  const f = fixture();

  const result =
    await collectWorkforceTransactionEvidence(
      f.lifecycle,
      async () => {
        f.events.push("simulated-mutation");
        return 1;
      }
    );

  assert.equal(result.status, "committed");
  assert.equal(result.committed, true);
  assert.equal(result.credentialIssuanceAuthorized, false);
  assert.equal(result.operationalAuthority, false);

  assert.deepEqual(f.events, [
    "begin",
    "simulated-mutation",
    "commit",
    "end",
    "transport-retire",
  ]);
});

test("collector rolls back unexpected simulated mutation count", async () => {
  const f = fixture();

  const result =
    await collectWorkforceTransactionEvidence(
      f.lifecycle,
      async () => 0
    );

  assert.equal(result.status, "rejected");

  assert.deepEqual(f.events, [
    "begin",
    "rollback",
    "end",
    "transport-retire",
  ]);
});

test("collector preserves uncertainty after commit failure", async () => {
  const f = fixture({
    fail: "commit",
  });

  const result =
    await collectWorkforceTransactionEvidence(
      f.lifecycle,
      async () => 1
    );

  assert.equal(result.status, "indeterminate");
  assert.equal(result.committed, null);
  assert.equal(result.automaticRetryAllowed, false);

  assert.deepEqual(f.events, [
    "begin",
    "commit",
    "transport-retire",
  ]);
});

test("collector preserves acknowledged commit after close failure", async () => {
  const f = fixture({
    fail: "end",
  });

  const result =
    await collectWorkforceTransactionEvidence(
      f.lifecycle,
      async () => 1
    );

  assert.equal(
    result.status,
    "committed-cleanup-failed"
  );

  assert.equal(result.committed, true);
  assert.equal(result.reconciliationRequired, true);

  assert.deepEqual(f.events, [
    "begin",
    "commit",
    "end",
    "transport-retire",
  ]);
});

test("collector preserves commit evidence after retirement failure", async () => {
  const f = fixture({
    failRetirement: true,
  });

  const result =
    await collectWorkforceTransactionEvidence(
      f.lifecycle,
      async () => 1
    );

  assert.equal(
    result.status,
    "committed-cleanup-failed"
  );

  assert.equal(result.committed, true);
  assert.equal(result.credentialIssuanceAuthorized, false);

  assert.equal(
    f.events.filter(
      e => e === "transport-retire"
    ).length,
    1
  );
});

test("collector handles begin failure without dispatching mutation", async () => {
  const f = fixture({
    fail: "begin",
  });

  let mutations = 0;

  const result =
    await collectWorkforceTransactionEvidence(
      f.lifecycle,
      async () => {
        mutations++;
        return 1;
      }
    );

  assert.equal(result.status, "not-attempted");
  assert.equal(mutations, 0);

  assert.deepEqual(f.events, [
    "begin",
    "transport-retire",
  ]);
});

test("collector handles rollback failure conservatively", async () => {
  const f = fixture({
    fail: "rollback",
  });

  const result =
    await collectWorkforceTransactionEvidence(
      f.lifecycle,
      async () => 0
    );

  assert.equal(result.status, "indeterminate");

  assert.deepEqual(f.events, [
    "begin",
    "rollback",
    "transport-retire",
  ]);
});
