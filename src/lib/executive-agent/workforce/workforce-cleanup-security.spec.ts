import assert from "node:assert/strict";
import { test } from "node:test";

import {
  withVerifiedWorkforceConnection,
  type WorkforceConnectionPort,
} from "./workforce-database-connection";

import {
  WORKFORCE_DATABASE_HOST,
  WORKFORCE_DATABASE_PORT,
  WORKFORCE_DATABASE_USER,
} from "./workforce-database-config";

const env = Object.freeze({
  VERCEL_ENV: "development",
  SKIPPER_WORKFORCE_DATABASE_URL:
    `mysql://${WORKFORCE_DATABASE_USER}:synthetic-test-password@` +
    `${WORKFORCE_DATABASE_HOST}:${WORKFORCE_DATABASE_PORT}/` +
    "skipper_validation",
});

const sanitizedError = {
  message: "Workforce validation connection unavailable.",
};

function fixture(options: {
  close: () => Promise<void>;
  destroyThrows?: boolean;
}) {
  const events: string[] = [];
  let callbackCount = 0;

  const connection: WorkforceConnectionPort = {
    async query(sql) {
      events.push(sql);

      if (
        sql ===
        "SELECT DATABASE() AS db, CURRENT_USER() AS account"
      ) {
        return [[{
          db: "skipper_validation",
          account: `${WORKFORCE_DATABASE_USER}@%`,
        }], []];
      }

      if (
        sql ===
        "SHOW SESSION STATUS LIKE 'Ssl_cipher'"
      ) {
        return [[{
          Variable_name: "Ssl_cipher",
          Value: "TLS_AES_256_GCM_SHA384",
        }], []];
      }

      throw new Error("Unexpected verification query.");
    },

    async end() {
      events.push("end");
      await options.close();
    },

    destroy() {
      events.push("destroy");

      if (options.destroyThrows) {
        throw new Error("Synthetic sensitive driver detail.");
      }
    },
  };

  function run() {
    return withVerifiedWorkforceConnection(
      env,
      async () => {
        events.push("connect");
        return connection;
      },
      async () => {
        events.push("callback");
        callbackCount++;
        return Object.freeze({
          verified: true,
          operationalAuthority: false,
        });
      }
    );
  }

  return {
    run,
    events,
    callbackCount: () => callbackCount,
  };
}

test("normal cleanup returns verified result exactly once", async () => {
  const f = fixture({
    close: async () => {},
  });

  const result = await f.run();

  assert.deepEqual(result, {
    verified: true,
    operationalAuthority: false,
  });

  assert.equal(f.callbackCount(), 1);
  assert.equal(f.events.at(-1), "end");
  assert.equal(f.events.includes("destroy"), false);
});

test("stalled cleanup reaches deadline and destroys connection", {
  timeout: 15000,
}, async () => {
  const f = fixture({
    close: () => new Promise<void>(() => {}),
  });

  await assert.rejects(f.run(), sanitizedError);

  assert.deepEqual(
    f.events.slice(-3),
    ["callback", "end", "destroy"]
  );

  assert.equal(f.callbackCount(), 1);
});

test("cleanup rejection destroys connection without retry", async () => {
  const f = fixture({
    close: async () => {
      throw new Error("Synthetic sensitive cleanup detail.");
    },
  });

  await assert.rejects(f.run(), sanitizedError);

  assert.deepEqual(
    f.events.slice(-3),
    ["callback", "end", "destroy"]
  );

  assert.equal(f.callbackCount(), 1);
});

test("destruction failure preserves sanitized rejection", async () => {
  const f = fixture({
    close: async () => {
      throw new Error("Synthetic cleanup failure.");
    },
    destroyThrows: true,
  });

  await assert.rejects(f.run(), sanitizedError);

  assert.equal(f.events.at(-1), "destroy");
  assert.equal(f.callbackCount(), 1);
});

test("late cleanup completion cannot release discarded result", {
  timeout: 15000,
}, async () => {
  let finish!: () => void;

  const pendingClose = new Promise<void>(resolve => {
    finish = resolve;
  });

  const f = fixture({
    close: () => pendingClose,
  });

  const request = f.run();

  await assert.rejects(request, sanitizedError);

  assert.equal(f.events.at(-1), "destroy");

  finish();

  await pendingClose;

  await assert.rejects(request, sanitizedError);

  assert.equal(f.callbackCount(), 1);
  assert.equal(
    f.events.filter(event => event === "destroy").length,
    1
  );
});

test("late cleanup rejection cannot replace sanitized failure", {
  timeout: 15000,
}, async () => {
  let rejectClose!: (reason: Error) => void;

  const pendingClose = new Promise<void>((_, reject) => {
    rejectClose = reject;
  });

  const f = fixture({
    close: () => pendingClose,
  });

  const request = f.run();

  await assert.rejects(request, sanitizedError);

  rejectClose(
    new Error("Synthetic late driver rejection.")
  );

  await assert.rejects(request, sanitizedError);

  assert.equal(f.callbackCount(), 1);
  assert.equal(f.events.at(-1), "destroy");
});
