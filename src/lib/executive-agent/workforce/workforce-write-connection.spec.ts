import test from "node:test";
import assert from "node:assert/strict";

import {
  verifyWorkforceWriteConnection,
  type WorkforceWriteConnectionPort,
} from "./workforce-write-connection";

import {
  WORKFORCE_DATABASE_HOST,
  WORKFORCE_DATABASE_USER,
  WORKFORCE_DATABASE_PORT,
} from "./workforce-database-config";

import {
  WORKFORCE_DATABASE_ACCOUNT,
} from "./workforce-database-identity";

const environment = {
  VERCEL_ENV: "development",
  SKIPPER_WORKFORCE_DATABASE_URL:
    `mysql://${WORKFORCE_DATABASE_USER}:synthetic-test-password@${WORKFORCE_DATABASE_HOST}:${WORKFORCE_DATABASE_PORT}/skipper_validation`,
};

function fixture(options: {
  database?: string;
  account?: string;
  cipher?: string;
  failQuery?: number;
  failTermination?: boolean;
} = {}) {

  const events: string[] = [];
  let queries = 0;

  const connection: WorkforceWriteConnectionPort = {
    async query(sql) {
      events.push(sql);
      queries++;

      if (queries === options.failQuery) {
        throw new Error("sensitive simulated driver error");
      }

      if (queries === 1) {
        return [[{
          db: options.database ?? "skipper_validation",
          account:
            options.account ?? WORKFORCE_DATABASE_ACCOUNT,
        }], []];
      }

      return [[{
        Variable_name: "Ssl_cipher",
        Value:
          options.cipher ?? "TLS_AES_256_GCM_SHA384",
      }], []];
    },

    async beginTransaction() {
      events.push("begin");
    },

    async commit() {
      events.push("commit");
    },

    async rollback() {
      events.push("rollback");
    },

    async end() {
      events.push("end");
    },

    destroy() {
      events.push("driver-destroy");
    },
  };

  const lease = {
    connection,

    terminate() {
      events.push("terminate");

      if (options.failTermination) {
        throw new Error("sensitive termination error");
      }
    },
  };

  return {
    events,
    connection,
    lease,

    async connect() {
      events.push("connect");
      return lease;
    },
  };
}

test("verified connection exposes no mutation authority", async () => {
  const f = fixture();

  const result = await verifyWorkforceWriteConnection(
    environment,
    f.connect
  );

  assert.equal(result.identity.database, "skipper_validation");
  assert.equal(result.identity.tlsVerified, true);
  assert.equal(result.operationalAuthority, false);
  assert.equal(result.mutationAuthorized, false);
  assert.equal("connection" in result, false);
  assert.equal(Object.isFrozen(result), true);

  result.retire();

  assert.equal(f.events.at(-1), "terminate");
});

test("verification executes exactly two identity queries", async () => {
  const f = fixture();

  const result = await verifyWorkforceWriteConnection(
    environment,
    f.connect
  );

  assert.deepEqual(f.events, [
    "connect",
    "SELECT DATABASE() AS db, CURRENT_USER() AS account",
    "SHOW SESSION STATUS LIKE 'Ssl_cipher'",
  ]);

  result.retire();
});

for (const value of [
  "production",
  "test",
  "",
  undefined,
]) {
  test(`rejects environment ${String(value)}`, async () => {
    const f = fixture();

    await assert.rejects(
      verifyWorkforceWriteConnection(
        {
          ...environment,
          VERCEL_ENV: value,
        },
        f.connect
      ),
      /Workforce write connection unavailable/
    );

    assert.deepEqual(f.events, []);
  });
}

test("explicit preview environment is accepted", async () => {
  const f = fixture();

  const result = await verifyWorkforceWriteConnection(
    {
      ...environment,
      VERCEL_ENV: "preview",
    },
    f.connect
  );

  assert.equal(result.identity.tlsVerified, true);

  result.retire();
});

test("missing dedicated configuration never connects", async () => {
  const f = fixture();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      { VERCEL_ENV: "development" },
      f.connect
    )
  );

  assert.deepEqual(f.events, []);
});

for (const [label, options] of [
  ["wrong database", { database: "hero-market" }],
  ["wrong account", { account: "unexpected@%" }],
  ["missing TLS cipher", { cipher: "" }],
  ["identity query failure", { failQuery: 1 }],
  ["TLS query failure", { failQuery: 2 }],
] as const) {

  test(`${label} retires connection`, async () => {
    const f = fixture(options);

    await assert.rejects(
      verifyWorkforceWriteConnection(
        environment,
        f.connect
      ),
      {
        message: "Workforce write connection unavailable.",
      }
    );

    assert.equal(f.events.at(-1), "terminate");
    assert.equal(f.events.includes("begin"), false);
    assert.equal(f.events.includes("commit"), false);
  });
}

test("retirement is idempotent", async () => {
  const f = fixture();

  const result = await verifyWorkforceWriteConnection(
    environment,
    f.connect
  );

  result.retire();
  result.retire();
  result.retire();

  assert.equal(
    f.events.filter(e => e === "terminate").length,
    1
  );
});

test("connection cannot be claimed twice", async () => {
  const f = fixture();

  const result = await verifyWorkforceWriteConnection(
    environment,
    f.connect
  );

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      f.connect
    )
  );

  assert.equal(f.events.includes("terminate"), false);

  result.retire();
});

test("retired connection cannot be reused", async () => {
  const f = fixture();

  const result = await verifyWorkforceWriteConnection(
    environment,
    f.connect
  );

  result.retire();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      f.connect
    )
  );

  assert.equal(
    f.events.filter(e => e === "terminate").length,
    1
  );
});

test("concurrent claims allow only one owner", async () => {
  const f = fixture();

  const results = await Promise.allSettled([
    verifyWorkforceWriteConnection(
      environment,
      f.connect
    ),
    verifyWorkforceWriteConnection(
      environment,
      f.connect
    ),
  ]);

  assert.equal(
    results.filter(r => r.status === "fulfilled").length,
    1
  );

  assert.equal(
    results.filter(r => r.status === "rejected").length,
    1
  );

  assert.equal(f.events.includes("terminate"), false);

  for (const result of results) {
    if (result.status === "fulfilled") {
      result.value.retire();
    }
  }
});

test("termination errors do not expose driver details", async () => {
  const f = fixture({
    failQuery: 1,
    failTermination: true,
  });

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      f.connect
    ),
    {
      message: "Workforce write connection unavailable.",
    }
  );
});

test("connection factory errors are sanitized", async () => {
  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      async () => {
        throw new Error("sensitive connection details");
      }
    ),
    {
      message: "Workforce write connection unavailable.",
    }
  );
});

function deferredLease() {
  type Lease = ReturnType<typeof fixture>["lease"];

  let resolve!: (lease: Lease) => void;
  let reject!: (reason: unknown) => void;

  const promise = new Promise<Lease>((yes, no) => {
    resolve = yes;
    reject = no;
  });

  return { promise, resolve, reject };
}

async function flushLateConnection(): Promise<void> {
  await new Promise<void>(resolve => {
    setImmediate(resolve);
  });
}

test("integrated establishment timeout denies verification", async () => {
  const pending = deferredLease();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      () => pending.promise,
      10
    ),
    {
      message: "Workforce write connection unavailable.",
    }
  );
});

test("late unclaimed connection is retired without queries", async () => {
  const f = fixture();
  const pending = deferredLease();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      () => pending.promise,
      10
    )
  );

  pending.resolve(f.lease);

  await flushLateConnection();

  assert.deepEqual(f.events, ["terminate"]);
});

test("late retired connection cannot be verified again", async () => {
  const f = fixture();
  const pending = deferredLease();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      () => pending.promise,
      10
    )
  );

  pending.resolve(f.lease);

  await flushLateConnection();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      f.connect
    )
  );

  assert.deepEqual(f.events, [
    "terminate",
    "connect",
  ]);
});

test("late response cannot retire an existing owner", async () => {
  const f = fixture();

  const owner = await verifyWorkforceWriteConnection(
    environment,
    f.connect
  );

  const pending = deferredLease();

  try {
    await assert.rejects(
      verifyWorkforceWriteConnection(
        environment,
        () => pending.promise,
        10
      )
    );

    pending.resolve(f.lease);

    await flushLateConnection();

    assert.equal(
      f.events.includes("terminate"),
      false
    );
  } finally {
    owner.retire();
  }

  assert.equal(
    f.events.filter(e => e === "terminate").length,
    1
  );
});

test("late response preserves owner acquired during pending attempt", async () => {
  const f = fixture();
  const pending = deferredLease();

  const expired = assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      () => pending.promise,
      10
    )
  );

  await expired;

  const owner = await verifyWorkforceWriteConnection(
    environment,
    f.connect
  );

  try {
    pending.resolve(f.lease);

    await flushLateConnection();

    assert.equal(
      f.events.includes("terminate"),
      false
    );
  } finally {
    owner.retire();
  }
});

test("two late responses retire shared connection only once", async () => {
  const f = fixture();

  const first = deferredLease();
  const second = deferredLease();

  await Promise.all([
    assert.rejects(
      verifyWorkforceWriteConnection(
        environment,
        () => first.promise,
        10
      )
    ),
    assert.rejects(
      verifyWorkforceWriteConnection(
        environment,
        () => second.promise,
        10
      )
    ),
  ]);

  first.resolve(f.lease);
  second.resolve(f.lease);

  await flushLateConnection();

  assert.deepEqual(f.events, ["terminate"]);
});

test("late factory rejection remains contained", async () => {
  const pending = deferredLease();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      () => pending.promise,
      10
    )
  );

  pending.reject(
    new Error("sensitive late connection error")
  );

  await flushLateConnection();
});

test("failed late termination still prevents reuse", async () => {
  const f = fixture({
    failTermination: true,
  });

  const pending = deferredLease();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      () => pending.promise,
      10
    )
  );

  pending.resolve(f.lease);

  await flushLateConnection();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      f.connect
    )
  );

  assert.deepEqual(f.events, [
    "terminate",
    "connect",
  ]);
});

test("invalid establishment deadline prevents connection", async () => {
  const f = fixture();

  await assert.rejects(
    verifyWorkforceWriteConnection(
      environment,
      f.connect,
      10001
    )
  );

  assert.deepEqual(f.events, []);
});

test("timely connection retains explicit retirement responsibility", async () => {
  const f = fixture();

  const owner = await verifyWorkforceWriteConnection(
    environment,
    f.connect,
    1000
  );

  assert.equal(owner.mutationAuthorized, false);
  assert.equal(owner.operationalAuthority, false);
  assert.equal(f.events.includes("terminate"), false);

  owner.retire();

  assert.equal(f.events.at(-1), "terminate");
});
