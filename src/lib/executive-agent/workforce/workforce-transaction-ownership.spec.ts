import assert from "node:assert/strict";
import { test } from "node:test";

import {
  collectWorkforceTransactionEvidence,
  type WorkforceTransactionPort,
} from "./workforce-transaction-evidence";

function fixture(
  failure?: "begin" | "commit" | "rollback" | "end"
) {
  const events: string[] = [];

  async function stage(name: string) {
    events.push(name);

    if (failure === name) {
      throw new Error(
        "Synthetic sensitive driver detail."
      );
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
    events.push("mutation");

    if (failure === "rollback") {
      throw new Error(
        "Synthetic mutation failure."
      );
    }

    return 1;
  }

  return {
    connection,
    events,
    mutate,

    run: () =>
      collectWorkforceTransactionEvidence(
        connection,
        mutate
      ),
  };
}

function assertDenied(result: unknown) {
  assert.deepEqual(result, {
    status: "not-attempted",
    committed: false,
    reconciliationRequired: false,
    automaticRetryAllowed: false,
    credentialIssuanceAuthorized: false,
    operationalAuthority: false,
  });
}

test(
  "concurrent requests cannot share a transaction connection",
  async () => {
    const f = fixture();

    let release!: () => void;
    let entered!: () => void;

    const pending = new Promise<void>(resolve => {
      release = resolve;
    });

    const started = new Promise<void>(resolve => {
      entered = resolve;
    });

    const first =
      collectWorkforceTransactionEvidence(
        f.connection,
        async () => {
          f.events.push("mutation");
          entered();
          await pending;
          return 1;
        }
      );

    await started;

    try {
      const second = await f.run();

      assertDenied(second);

      assert.deepEqual(f.events, [
        "begin",
        "mutation",
      ]);

    } finally {
      release();
    }

    const result = await first;

    assert.equal(result.status, "committed");

    assert.deepEqual(f.events, [
      "begin",
      "mutation",
      "commit",
      "end",
    ]);
  }
);

test(
  "recursive transaction requests are denied",
  async () => {
    const f = fixture();

    const result =
      await collectWorkforceTransactionEvidence(
        f.connection,
        async () => {
          f.events.push("mutation");

          const nested = await f.run();

          assertDenied(nested);

          return 1;
        }
      );

    assert.equal(result.status, "committed");

    assert.deepEqual(f.events, [
      "begin",
      "mutation",
      "commit",
      "end",
    ]);
  }
);

test(
  "connection cannot be reused after commit",
  async () => {
    const f = fixture();

    assert.equal(
      (await f.run()).status,
      "committed"
    );

    const original = [...f.events];

    assertDenied(await f.run());

    assert.deepEqual(f.events, original);
  }
);

test(
  "connection cannot be reused after acknowledged rollback",
  async () => {
    const f = fixture();

    const first =
      await collectWorkforceTransactionEvidence(
        f.connection,
        async () => {
          f.events.push("mutation");
          return 0;
        }
      );

    assert.equal(first.status, "rejected");

    const original = [...f.events];

    assertDenied(await f.run());

    assert.deepEqual(f.events, original);
  }
);

for (const failure of [
  "begin",
  "commit",
  "rollback",
  "end",
] as const) {
  test(
    `connection cannot be reused after ${failure} failure`,
    async () => {
      const f = fixture(failure);

      await f.run();

      assert.ok(f.events.includes("destroy"));

      const original = [...f.events];

      assertDenied(await f.run());

      assert.deepEqual(f.events, original);
    }
  );
}

test(
  "independent connections execute independently",
  async () => {
    const first = fixture();
    const second = fixture();

    const results = await Promise.all([
      first.run(),
      second.run(),
    ]);

    for (const result of results) {
      assert.equal(result.status, "committed");
      assert.equal(
        result.credentialIssuanceAuthorized,
        false
      );
    }

    for (const f of [first, second]) {
      assert.deepEqual(f.events, [
        "begin",
        "mutation",
        "commit",
        "end",
      ]);
    }
  }
);

test(
  "multiple concurrent claims execute only one mutation",
  async () => {
    const f = fixture();

    const results = await Promise.all(
      Array.from(
        { length: 25 },
        () => f.run()
      )
    );

    assert.equal(
      results.filter(
        result => result.status === "committed"
      ).length,
      1
    );

    const denied = results.filter(
      result => result.status !== "committed"
    );

    assert.equal(denied.length, 24);

    for (const result of denied) {
      assertDenied(result);
    }

    assert.deepEqual(f.events, [
      "begin",
      "mutation",
      "commit",
      "end",
    ]);
  }
);

test(
  "timed-out connection remains permanently claimed",
  { timeout: 15000 },
  async () => {
    const f = fixture();

    let release!: (value: number) => void;

    const pending = new Promise<number>(
      resolve => {
        release = resolve;
      }
    );

    const result =
      await collectWorkforceTransactionEvidence(
        f.connection,
        () => {
          f.events.push("mutation");
          return pending;
        }
      );

    assert.equal(result.status, "indeterminate");

    assert.deepEqual(f.events, [
      "begin",
      "mutation",
      "destroy",
    ]);

    assertDenied(await f.run());

    release(1);

    await new Promise<void>(resolve =>
      setImmediate(resolve)
    );

    assertDenied(await f.run());

    assert.deepEqual(f.events, [
      "begin",
      "mutation",
      "destroy",
    ]);
  }
);
