import assert from "node:assert/strict";
import { test } from "node:test";

import {
  withVerifiedWorkforceConnection,
  type WorkforceConnectionPort,
} from "./workforce-database-connection";

import {
  WORKFORCE_DATABASE_ENV,
  WORKFORCE_DATABASE_HOST,
  WORKFORCE_DATABASE_USER,
} from "./workforce-database-config";

import {
  WORKFORCE_DATABASE_ACCOUNT,
} from "./workforce-database-identity";

const env = {
  VERCEL_ENV: "preview",
  [WORKFORCE_DATABASE_ENV]:
    `mysql://${WORKFORCE_DATABASE_USER}:` +
    `test_password@${WORKFORCE_DATABASE_HOST}` +
    ":4000/skipper_validation",
};

function fixture(options: {
  identity?: unknown;
  tls?: unknown;
  failQuery?: number;
  failEnd?: boolean;
  failDestroy?: boolean;
} = {}) {
  const events: string[] = [];
  let queries = 0;

  const connection: WorkforceConnectionPort = {
    async query(sql) {
      queries++;
      events.push(sql);

      if (queries === options.failQuery) {
        throw new Error("private_driver_error");
      }

      if (queries === 1) {
        return [
          options.identity ?? [{
            db: "skipper_validation",
            account: WORKFORCE_DATABASE_ACCOUNT,
          }],
          [],
        ];
      }

      return [
        options.tls ?? [{
          Variable_name: "Ssl_cipher",
          Value: "TLS_AES_256_GCM_SHA384",
        }],
        [],
      ];
    },

    async end() {
      events.push("end");

      if (options.failEnd) {
        throw new Error("private_close_error");
      }
    },

    destroy() {
      events.push("destroy");

      if (options.failDestroy) {
        throw new Error("private_destroy_error");
      }
    },
  };

  return { connection, events };
}

const genericError = {
  message:
    "Workforce validation connection unavailable.",
};

test("verified connection exposed only after identity checks", async () => {
  const { connection, events } = fixture();

  const result =
    await withVerifiedWorkforceConnection(
      env,
      async config => {
        events.push("connect");

        assert.equal(
          config.host,
          WORKFORCE_DATABASE_HOST
        );

        assert.equal(
          config.user,
          WORKFORCE_DATABASE_USER
        );

        assert.equal(
          config.database,
          "skipper_validation"
        );

        assert.equal(
          config.ssl.rejectUnauthorized,
          true
        );

        assert.equal(
          config.ssl.verifyIdentity,
          true
        );

        assert.equal(
          config.multipleStatements,
          false
        );

        return connection;
      },
      async (received, identity) => {
        events.push("run");

        assert.equal(received, connection);
        assert.equal(identity.tlsVerified, true);

        return "verified";
      }
    );

  assert.equal(result, "verified");

  assert.deepEqual(events, [
    "connect",
    "SELECT DATABASE() AS db, CURRENT_USER() AS account",
    "SHOW SESSION STATUS LIKE 'Ssl_cipher'",
    "run",
    "end",
  ]);
});

test("production rejected before connection attempt", async () => {
  let attempts = 0;

  await assert.rejects(
    withVerifiedWorkforceConnection(
      { ...env, VERCEL_ENV: "production" },
      async () => {
        attempts++;
        return fixture().connection;
      },
      async () => assert.fail("Unexpected execution")
    ),
    genericError
  );

  assert.equal(attempts, 0);
});

test("missing dedicated credentials never use platform fallback", async () => {
  let attempts = 0;

  await assert.rejects(
    withVerifiedWorkforceConnection(
      {
        DATABASE_URL:
          "mysql://platform:secret@example.org/hero-market",
      },
      async () => {
        attempts++;
        return fixture().connection;
      },
      async () => assert.fail("Unexpected execution")
    ),
    genericError
  );

  assert.equal(attempts, 0);
});

test("connection failure is sanitized", async () => {
  await assert.rejects(
    withVerifiedWorkforceConnection(
      env,
      async () => {
        throw new Error("private_password_marker");
      },
      async () => assert.fail("Unexpected execution")
    ),
    genericError
  );
});

for (const [label, options] of [
  [
    "wrong database",
    {
      identity: [{
        db: "hero-market",
        account: WORKFORCE_DATABASE_ACCOUNT,
      }],
    },
  ],
  [
    "wrong account",
    {
      identity: [{
        db: "skipper_validation",
        account: "root@%",
      }],
    },
  ],
  [
    "missing TLS cipher",
    {
      tls: [{
        Variable_name: "Ssl_cipher",
        Value: "",
      }],
    },
  ],
  [
    "malformed identity",
    { identity: [] },
  ],
  [
    "identity query failure",
    { failQuery: 1 },
  ],
  [
    "TLS query failure",
    { failQuery: 2 },
  ],
] as const) {
  test(`${label} prevents execution and destroys connection`, async () => {
    const { connection, events } =
      fixture(options);

    let executed = false;

    await assert.rejects(
      withVerifiedWorkforceConnection(
        env,
        async () => connection,
        async () => {
          executed = true;
        }
      ),
      genericError
    );

    assert.equal(executed, false);
    assert.equal(events.at(-1), "destroy");
    assert.equal(events.includes("end"), false);
  });
}

test("callback failure destroys connection", async () => {
  const { connection, events } = fixture();

  await assert.rejects(
    withVerifiedWorkforceConnection(
      env,
      async () => connection,
      async () => {
        throw new Error("private_callback_error");
      }
    ),
    genericError
  );

  assert.equal(events.at(-1), "destroy");
});

test("connection close failure triggers destruction", async () => {
  const { connection, events } =
    fixture({ failEnd: true });

  await assert.rejects(
    withVerifiedWorkforceConnection(
      env,
      async () => connection,
      async () => "result"
    ),
    genericError
  );

  assert.deepEqual(
    events.slice(-2),
    ["end", "destroy"]
  );
});

test("destruction failure remains sanitized", async () => {
  const { connection } = fixture({
    failQuery: 1,
    failDestroy: true,
  });

  await assert.rejects(
    withVerifiedWorkforceConnection(
      env,
      async () => connection,
      async () => assert.fail("Unexpected execution")
    ),
    genericError
  );
});

test("separate requests receive separate connections", async () => {
  const first = fixture();
  const second = fixture();

  const a = await withVerifiedWorkforceConnection(
    env,
    async () => first.connection,
    async connection => connection === first.connection
  );

  const b = await withVerifiedWorkforceConnection(
    env,
    async () => second.connection,
    async connection => connection === second.connection
  );

  assert.equal(a, true);
  assert.equal(b, true);

  assert.notEqual(
    first.connection,
    second.connection
  );

  assert.equal(first.events.at(-1), "end");
  assert.equal(second.events.at(-1), "end");
});

for (const stalledQuery of [1, 2]) {
  test(
    `stalled verification query ${stalledQuery} destroys connection`,
    async () => {
      const { connection, events } = fixture();

      const originalQuery =
        connection.query.bind(connection);

      let queryCount = 0;
      let executed = false;

      connection.query = async sql => {
        queryCount++;

        if (queryCount === stalledQuery) {
          events.push("stalled-query");

          return new Promise<never>(() => {});
        }

        return originalQuery(sql);
      };

      await assert.rejects(
        withVerifiedWorkforceConnection(
          env,
          async () => connection,
          async () => {
            executed = true;
          }
        ),
        genericError
      );

      assert.equal(executed, false);
      assert.equal(events.at(-1), "destroy");
      assert.equal(events.includes("end"), false);
    }
  );
}
