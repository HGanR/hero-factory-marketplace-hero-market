import test from "node:test";
import assert from "node:assert/strict";

import {
  establishWorkforceConnection,
  WORKFORCE_CONNECTION_TIMEOUT_MS,
} from "./workforce-connection-establishment";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;

  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });

  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  await new Promise<void>(resolve => {
    setImmediate(resolve);
  });
}

test("connection deadline is bounded to ten seconds", () => {
  assert.equal(
    WORKFORCE_CONNECTION_TIMEOUT_MS,
    10000
  );
});

test("successful connection is returned without disposal", async () => {
  const connection = {};
  let disposed = 0;

  const result = await establishWorkforceConnection(
    async () => connection,
    () => { disposed++; },
    1000
  );

  assert.equal(result, connection);
  assert.equal(disposed, 0);
});

test("connection rejection is sanitized", async () => {
  await assert.rejects(
    establishWorkforceConnection(
      async () => {
        throw new Error("sensitive driver details");
      },
      () => {},
      1000
    ),
    {
      message:
        "Workforce connection establishment unavailable.",
    }
  );
});

test("synchronous factory failure is sanitized", async () => {
  await assert.rejects(
    establishWorkforceConnection(
      () => {
        throw new Error("sensitive factory details");
      },
      () => {},
      1000
    ),
    {
      message:
        "Workforce connection establishment unavailable.",
    }
  );
});

test("pending establishment expires", async () => {
  const pending = deferred<object>();

  await assert.rejects(
    establishWorkforceConnection(
      () => pending.promise,
      () => {},
      10
    )
  );
});

test("late successful connection is disposed exactly once", async () => {
  const pending = deferred<object>();
  const connection = {};
  const disposed: object[] = [];

  await assert.rejects(
    establishWorkforceConnection(
      () => pending.promise,
      value => disposed.push(value),
      10
    )
  );

  pending.resolve(connection);

  await flush();

  assert.deepEqual(disposed, [connection]);
});

test("late rejection remains contained", async () => {
  const pending = deferred<object>();
  let disposed = 0;

  await assert.rejects(
    establishWorkforceConnection(
      () => pending.promise,
      () => { disposed++; },
      10
    )
  );

  pending.reject(
    new Error("late sensitive driver failure")
  );

  await flush();

  assert.equal(disposed, 0);
});

test("late disposal failure remains contained", async () => {
  const pending = deferred<object>();
  let attempts = 0;

  await assert.rejects(
    establishWorkforceConnection(
      () => pending.promise,
      () => {
        attempts++;
        throw new Error("late cleanup failure");
      },
      10
    )
  );

  pending.resolve({});

  await flush();

  assert.equal(attempts, 1);
});

test("elapsed deadline is enforced even if timer is delayed", async () => {
  const connection = {};
  const disposed: object[] = [];

  await assert.rejects(
    establishWorkforceConnection(
      async () => {
        const end = performance.now() + 30;

        while (performance.now() < end) {
          // Simulate delayed event-loop scheduling.
        }

        return connection;
      },
      value => disposed.push(value),
      5
    )
  );

  assert.deepEqual(disposed, [connection]);
});

test("independent attempts remain isolated", async () => {
  const first = deferred<object>();
  const second = {};

  const disposed: object[] = [];

  const expired = assert.rejects(
    establishWorkforceConnection(
      () => first.promise,
      value => disposed.push(value),
      10
    )
  );

  const accepted = await establishWorkforceConnection(
    async () => second,
    value => disposed.push(value),
    1000
  );

  await expired;

  const late = {};
  first.resolve(late);

  await flush();

  assert.equal(accepted, second);
  assert.deepEqual(disposed, [late]);
});

for (const timeout of [
  0,
  -1,
  10001,
  NaN,
  Infinity,
  1.5,
]) {
  test(`invalid deadline ${timeout} prevents connection`, async () => {
    let attempts = 0;

    await assert.rejects(
      establishWorkforceConnection(
        async () => {
          attempts++;
          return {};
        },
        () => {},
        timeout
      )
    );

    assert.equal(attempts, 0);
  });
}
