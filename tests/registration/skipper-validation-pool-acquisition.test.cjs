const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "../..");

const HOST =
  "gateway01.us-east-1.prod.aws.tidbcloud.com";

const USER =
  "3NgLFcqZxAxMK2Q.skipper_app";

const TEST_DATABASE_URL =
  `mysql://${USER}:synthetic-password@${HOST}:4000/skipper_validation`;

const BASE = Object.freeze({
  VERCEL_ENV: "preview",
  SKIPPER_CAMPAIGN_VALIDATION_MODE: "true",
  DATABASE_URL: TEST_DATABASE_URL
});

const IDENTITY_SQL =
  "SELECT DATABASE() AS db, CURRENT_USER() AS account";

const TLS_SQL =
  "SHOW SESSION STATUS LIKE 'Ssl_cipher'";

const unavailable =
  /^Error: General validation connection unavailable\.$/;

function load(file, env, dependencies = {}, timers = {}) {
  const result = ts.transpileModule(
    fs.readFileSync(path.join(ROOT, file), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true
      }
    }
  );

  const module = { exports: {} };

  new Function(
    "require",
    "module",
    "exports",
    "process",
    "URL",
    "setTimeout",
    "clearTimeout",
    result.outputText
  )(
    name => {
      if (name === "server-only") return {};

      if (Object.hasOwn(dependencies, name)) {
        return dependencies[name];
      }

      throw new Error(`Unexpected dependency: ${name}`);
    },
    module,
    module.exports,
    { env },
    globalThis.URL,
    timers.setTimeout || setTimeout,
    timers.clearTimeout || clearTimeout
  );

  return module.exports;
}

function modules(env, timers = {}) {
  const config = load(
    "src/lib/executive-agent/skipper-general-validation-config.ts",
    env
  );

  const identity = load(
    "src/lib/executive-agent/skipper-general-validation-identity.ts",
    env
  );

  const dependencies = {
    "../executive-agent/skipper-general-validation-config":
      config,
    "../executive-agent/skipper-general-validation-identity":
      identity
  };

  const poolConfig = load(
    "src/lib/db/skipper-validation-pool-config.ts",
    env,
    dependencies
  );

  const guard = load(
    "src/lib/db/skipper-validation-connection-guard.ts",
    env,
    dependencies
  );

  const acquisition = load(
    "src/lib/db/skipper-validation-pool-acquisition.ts",
    env,
    {
      "./skipper-validation-pool-config": poolConfig,
      "./skipper-validation-connection-guard": guard
    },
    timers
  );

  return {
    create: acquisition.createValidationPoolAcquirer,
    poolConfig
  };
}

function fixture(options = {}) {
  const events = [];

  const connection = {
    async query(sql) {
      events.push(sql);

      if (options.onQuery) {
        await options.onQuery(sql);
      }

      if (sql === IDENTITY_SQL) {
        return [
          options.identity ?? [{
            db: "skipper_validation",
            account: `${USER}@%`
          }],
          []
        ];
      }

      if (sql === TLS_SQL) {
        return [
          options.tls ?? [{
            Variable_name: "Ssl_cipher",
            Value: "TLS_AES_128_GCM_SHA256"
          }],
          []
        ];
      }

      throw new Error("Unexpected SQL.");
    },

    destroy() {
      events.push("destroy");

      if (options.destroyFailure) {
        throw new Error("Synthetic cleanup failure.");
      }
    },

    release() {
      events.push("release");
    }
  };

  const pool = {
    async getConnection() {
      events.push("acquire");

      if (options.onAcquire) {
        await options.onAcquire();
      }

      return connection;
    }
  };

  return { connection, pool, events };
}

test("authorized acquisition verifies identity before return", async () => {
  const env = { ...BASE };
  const f = fixture();

  const acquire = modules(env).create(f.pool, env);

  assert.equal(await acquire(), f.connection);

  assert.deepEqual(f.events, [
    "acquire",
    IDENTITY_SQL,
    TLS_SQL
  ]);
});

test("reacquired pooled session is verified again", async () => {
  const env = { ...BASE };
  const f = fixture();

  const acquire = modules(env).create(f.pool, env);

  const first = await acquire();
  first.release();

  const second = await acquire();

  assert.equal(first, second);

  assert.deepEqual(f.events, [
    "acquire",
    IDENTITY_SQL,
    TLS_SQL,
    "release",
    "acquire",
    IDENTITY_SQL,
    TLS_SQL
  ]);
});

for (const [name, overrides] of [
  ["production environment", {
    VERCEL_ENV: "production"
  }],
  ["development environment", {
    VERCEL_ENV: "development"
  }],
  ["disabled validation mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }],
  ["missing validation mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined
  }],
  ["production database", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "/skipper_validation", "/hero-market"
    )
  }],
  ["unauthorized account", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "skipper_app", "root"
    )
  }],
  ["incorrect host", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      HOST, "example.invalid"
    )
  }],
  ["TLS override", {
    DATABASE_URL: TEST_DATABASE_URL + "?ssl=false"
  }]
]) {
  test(`rejects ${name} before acquisition`, () => {
    const env = { ...BASE, ...overrides };
    const f = fixture();

    assert.throws(
      () => modules(env).create(f.pool, env),
      /^Error: General validation database unavailable\.$/
    );

    assert.deepEqual(f.events, []);
  });
}

const driftCases = [
  ["database URL", env => {
    env.DATABASE_URL = TEST_DATABASE_URL.replace(
      "synthetic-password", "changed-password"
    );
  }],
  ["validation mode", env => {
    delete env.SKIPPER_CAMPAIGN_VALIDATION_MODE;
  }],
  ["campaign URL", env => {
    env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL =
      "changed";
  }],
  ["deployment environment", env => {
    env.VERCEL_ENV = "production";
  }]
];

for (const [name, mutate] of driftCases) {
  test(`rejects ${name} drift before acquisition`, async () => {
    const env = { ...BASE };
    const f = fixture();

    const acquire = modules(env).create(f.pool, env);

    mutate(env);

    await assert.rejects(acquire(), unavailable);

    assert.deepEqual(f.events, []);
  });

  test(`rejects ${name} drift during acquisition`, async () => {
    const env = { ...BASE };

    const f = fixture({
      onAcquire() {
        mutate(env);
      }
    });

    const acquire = modules(env).create(f.pool, env);

    await assert.rejects(acquire(), unavailable);

    assert.deepEqual(f.events, [
      "acquire",
      "destroy"
    ]);
  });

  test(`rejects ${name} drift during verification`, async () => {
    const env = { ...BASE };

    const f = fixture({
      onQuery(sql) {
        if (sql === IDENTITY_SQL) mutate(env);
      }
    });

    const acquire = modules(env).create(f.pool, env);

    await assert.rejects(acquire(), unavailable);

    assert.equal(
      f.events.filter(x => x === "destroy").length,
      1
    );

    assert.equal(f.events.includes("release"), false);
  });
}

for (const [name, options] of [
  ["incorrect database", {
    identity: [{
      db: "hero-market",
      account: `${USER}@%`
    }]
  }],
  ["incorrect account", {
    identity: [{
      db: "skipper_validation",
      account: "unauthorized@%"
    }]
  }],
  ["missing identity", {
    identity: []
  }],
  ["missing TLS", {
    tls: []
  }],
  ["unencrypted session", {
    tls: [{
      Variable_name: "Ssl_cipher",
      Value: ""
    }]
  }],
  ["query failure", {
    onQuery() {
      throw new Error("Synthetic confidential error.");
    }
  }],
  ["cleanup failure", {
    identity: [],
    destroyFailure: true
  }]
]) {
  test(`rejects ${name} without returning session`, async () => {
    const env = { ...BASE };
    const f = fixture(options);

    const acquire = modules(env).create(f.pool, env);

    await assert.rejects(acquire(), unavailable);

    assert.equal(
      f.events.filter(x => x === "destroy").length,
      1
    );

    assert.equal(f.events.includes("release"), false);
  });
}

test("pool saturation fails closed", async () => {
  const env = { ...BASE };

  const f = fixture({
    onAcquire() {
      throw new Error("Synthetic pool saturation.");
    }
  });

  const acquire = modules(env).create(f.pool, env);

  await assert.rejects(acquire(), unavailable);

  assert.deepEqual(f.events, ["acquire"]);
});

test("late connection after timeout is destroyed", async () => {
  const env = { ...BASE };

  let expire;
  let resolvePending;
  let cleared = 0;

  const pending = new Promise(resolve => {
    resolvePending = resolve;
  });

  const f = fixture({
    onAcquire() {
      return pending;
    }
  });

  const timers = {
    setTimeout(callback, duration) {
      assert.equal(duration, 7000);
      expire = callback;
      return 1;
    },

    clearTimeout(handle) {
      assert.equal(handle, 1);
      cleared++;
    }
  };

  const acquire = modules(env, timers).create(
    f.pool,
    env
  );

  const result = acquire();

  expire();

  await assert.rejects(result, unavailable);

  resolvePending();

  await new Promise(resolve => setImmediate(resolve));

  assert.equal(cleared, 1);

  assert.deepEqual(f.events, [
    "acquire",
    "destroy"
  ]);
});

test("late acquisition rejection is safely consumed", async () => {
  const env = { ...BASE };

  let expire;
  let rejectPending;

  const pending = new Promise((_, reject) => {
    rejectPending = reject;
  });

  const f = fixture({
    onAcquire() {
      return pending;
    }
  });

  const acquire = modules(env, {
    setTimeout(callback) {
      expire = callback;
      return 1;
    },

    clearTimeout() {}
  }).create(f.pool, env);

  const result = acquire();

  expire();

  await assert.rejects(result, unavailable);

  rejectPending(new Error("Synthetic late failure."));

  await new Promise(resolve => setImmediate(resolve));

  assert.deepEqual(f.events, ["acquire"]);
});

test("concurrent acquisitions verify independent sessions", async () => {
  const env = { ...BASE };

  const first = fixture();
  const second = fixture();

  let calls = 0;

  const pool = {
    async getConnection() {
      const selected = calls++ === 0
        ? first
        : second;

      return selected.pool.getConnection();
    }
  };

  const acquire = modules(env).create(pool, env);

  const results = await Promise.all([
    acquire(),
    acquire()
  ]);

  assert.notEqual(results[0], results[1]);

  for (const f of [first, second]) {
    assert.deepEqual(f.events, [
      "acquire",
      IDENTITY_SQL,
      TLS_SQL
    ]);
  }
});

test("failed acquisition does not destroy another session", async () => {
  const env = { ...BASE };

  const valid = fixture();

  const invalid = fixture({
    identity: []
  });

  let calls = 0;

  const pool = {
    async getConnection() {
      const selected = calls++ === 0
        ? valid
        : invalid;

      return selected.pool.getConnection();
    }
  };

  const acquire = modules(env).create(pool, env);

  const results = await Promise.allSettled([
    acquire(),
    acquire()
  ]);

  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");

  assert.equal(
    valid.events.includes("destroy"),
    false
  );

  assert.equal(
    invalid.events.filter(x => x === "destroy").length,
    1
  );
});

test("bounded pool configuration remains immutable", () => {
  const env = { ...BASE };

  const { poolConfig } = modules(env);

  const config =
    poolConfig.resolveValidationPoolConfig(env);

  assert.equal(config.connectionLimit, 4);
  assert.equal(config.maxIdle, 2);
  assert.equal(config.idleTimeout, 30000);
  assert.equal(config.waitForConnections, false);
  assert.equal(config.resetOnRelease, true);
  assert.equal(config.multipleStatements, false);
  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.equal(config.ssl.verifyIdentity, true);

  assert.equal(
    Object.isFrozen(poolConfig.VALIDATION_POOL_LIMITS),
    true
  );
});
