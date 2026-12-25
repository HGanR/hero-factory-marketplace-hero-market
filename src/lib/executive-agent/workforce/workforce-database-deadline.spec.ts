import assert from "node:assert/strict";
import { test } from "node:test";

import {
  withWorkforceVerificationDeadline,
  WORKFORCE_VERIFICATION_TIMEOUT_MS,
} from "./workforce-database-deadline";

test("default verification deadline is five seconds", () => {
  assert.equal(
    WORKFORCE_VERIFICATION_TIMEOUT_MS,
    5000
  );
});

test("successful operation returns its result", async () => {
  assert.equal(
    await withWorkforceVerificationDeadline(
      async () => "verified",
      100
    ),
    "verified"
  );
});

test("unresponsive operation reaches deadline", async () => {
  await assert.rejects(
    withWorkforceVerificationDeadline(
      () => new Promise<never>(() => {}),
      10
    ),
    {
      message:
        "Workforce database verification timed out.",
    }
  );
});

test("operation rejection propagates", async () => {
  await assert.rejects(
    withWorkforceVerificationDeadline(
      async () => {
        throw new Error("query failed");
      },
      100
    ),
    { message: "query failed" }
  );
});

test("synchronous operation failure propagates", async () => {
  await assert.rejects(
    withWorkforceVerificationDeadline(
      () => {
        throw new Error("synchronous failure");
      },
      100
    ),
    { message: "synchronous failure" }
  );
});

for (const timeout of [
  0,
  -1,
  1.5,
  NaN,
  Infinity,
  5001,
]) {
  test(`invalid deadline rejected: ${timeout}`, async () => {
    let executed = false;

    await assert.rejects(
      withWorkforceVerificationDeadline(
        async () => {
          executed = true;
        },
        timeout
      ),
      {
        message:
          "Invalid workforce verification deadline.",
      }
    );

    assert.equal(executed, false);
  });
}

test("late operation rejection remains handled", async () => {
  let rejectLate!: (reason: Error) => void;

  const operation = new Promise<never>((_, reject) => {
    rejectLate = reject;
  });

  await assert.rejects(
    withWorkforceVerificationDeadline(
      () => operation,
      10
    ),
    {
      message:
        "Workforce database verification timed out.",
    }
  );

  rejectLate(new Error("late query rejection"));

  await new Promise<void>(resolve => {
    setImmediate(resolve);
  });
});
