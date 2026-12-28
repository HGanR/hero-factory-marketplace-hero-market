const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "../..");

const HOST = "gateway01.us-east-1.prod.aws.tidbcloud.com";
const USER = "3NgLFcqZxAxMK2Q.skipper_app";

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

function load(file, env, dependencies = {}, timers = {}) {
  const result = ts.transpileModule(
    fs.readFileSync(path.join(ROOT, file), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS
      }
    }
  );

  const module = { exports: {} };

  function isolatedRequire(name) {
    if (name === "server-only") return {};

    if (Object.hasOwn(dependencies, name)) {
      return dependencies[name];
    }

    throw new Error(`Unexpected dependency: ${name}`);
  }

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
    isolatedRequire,
    module,
    module.exports,
    { env },
    globalThis.URL,
    timers.setTimeout || setTimeout,
    timers.clearTimeout || clearTimeout
  );

  return module.exports;
}

function modules(env, timers) {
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

  const helper = load(
    "src/lib/db/mysql2-connection-options.ts",
    env,
    dependencies
  );

  const guard = load(
    "src/lib/db/skipper-validation-connection-guard.ts",
    env,
    dependencies,
    timers
  );

  return {
    options: helper.mysql2ConnectionOptionsFromUrl,
    verify: guard.verifyApplicationDatabaseConnection,
    requested: guard.generalValidationRequested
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
    }
  };

  return { connection, events };
}

test("authorized preview configuration is pinned", () => {
  const result = modules(BASE).options(TEST_DATABASE_URL);

  assert.equal(result.host, HOST);
  assert.equal(result.port, 4000);
  assert.equal(result.user, USER);
  assert.equal(result.database, "skipper_validation");
  assert.equal(result.ssl.rejectUnauthorized, true);
  assert.equal(result.ssl.verifyIdentity, true);
  assert.equal(result.multipleStatements, false);
  assert.equal(result.connectTimeout, 5000);
});

const invalidConfigurations = [
  ["production environment", {
    VERCEL_ENV: "production"
  }],
  ["development environment", {
    VERCEL_ENV: "development"
  }],
  ["missing environment", {
    VERCEL_ENV: undefined
  }],
  ["disabled validation mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }],
  ["malformed validation mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "TRUE"
  }],
  ["empty validation mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: ""
  }],
  ["dedicated URL without mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined,
    SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL: "synthetic"
  }],
  ["production schema", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "/skipper_validation", "/hero-market"
    )
  }],
  ["unauthorized account", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "skipper_app", "root"
    )
  }],
  ["workforce account", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "skipper_app", "skipper_wf2"
    )
  }],
  ["campaign account", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "skipper_app", "skipper_camp_v1"
    )
  }],
  ["incorrect host", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      HOST, "example.invalid"
    )
  }],
  ["incorrect port", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      ":4000/", ":3306/"
    )
  }],
  ["missing port", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      ":4000/", "/"
    )
  }],
  ["incorrect protocol", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "mysql:", "https:"
    )
  }],
  ["TLS override", {
    DATABASE_URL: TEST_DATABASE_URL + "?ssl=false"
  }],
  ["multiple statements override", {
    DATABASE_URL:
      TEST_DATABASE_URL + "?multipleStatements=true"
  }],
  ["missing password", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      ":synthetic-password", ""
    )
  }],
  ["missing database URL", {
    DATABASE_URL: undefined
  }]
];

for (const [name, overrides] of invalidConfigurations) {
  test(`configuration rejects ${name}`, () => {
    const env = { ...BASE, ...overrides };

    assert.throws(
      () => modules(env).options(env.DATABASE_URL),
      /^Error: General validation database unavailable\.$/
    );
  });
}

test("caller-supplied alternative URL is rejected", () => {
  assert.throws(
    () => modules(BASE).options(
      TEST_DATABASE_URL.replace(
        "/skipper_validation", "/hero-market"
      )
    ),
    /^Error: General validation database unavailable\.$/
  );
});

test("legacy plain URL behavior is preserved", () => {
  const url =
    "mysql://example:synthetic@localhost:3306/test";

  assert.equal(modules({}).options(url), url);
});

test("legacy TiDB TLS behavior is preserved", () => {
  const result = modules({}).options(TEST_DATABASE_URL);

  assert.equal(result.host, HOST);
  assert.equal(result.ssl.rejectUnauthorized, true);
});

test("legacy forced TLS behavior is preserved", () => {
  const result = modules({
    DATABASE_SSL: "required"
  }).options(
    "mysql://example:synthetic@localhost:3306/test"
  );

  assert.equal(result.database, "test");
  assert.equal(result.ssl.rejectUnauthorized, true);
});

test("authorized connection identity and TLS are verified", async () => {
  const env = { ...BASE };
  const f = fixture();

  await modules(env).verify(f.connection, env);

  assert.deepEqual(f.events, [
    IDENTITY_SQL,
    TLS_SQL
  ]);
});

test("legacy connection requires no additional SQL", async () => {
  const env = {};
  const f = fixture();

  await modules(env).verify(f.connection, env);

  assert.deepEqual(f.events, []);
});

const invalidIdentities = [
  ["production schema", {
    identity: [{
      db: "hero-market",
      account: `${USER}@%`
    }]
  }],
  ["unauthorized account", {
    identity: [{
      db: "skipper_validation",
      account: "unauthorized@%"
    }]
  }],
  ["empty identity", {
    identity: []
  }],
  ["duplicate identity", {
    identity: [
      { db: "skipper_validation", account: `${USER}@%` },
      { db: "skipper_validation", account: `${USER}@%` }
    ]
  }],
  ["unencrypted connection", {
    tls: [{
      Variable_name: "Ssl_cipher",
      Value: ""
    }]
  }],
  ["malformed TLS status", {
    tls: [{
      Variable_name: "unexpected",
      Value: "TLS_AES_128_GCM_SHA256"
    }]
  }],
  ["missing TLS status", {
    tls: []
  }],
  ["driver failure", {
    onQuery() {
      throw new Error("Synthetic confidential error.");
    }
  }],
  ["cleanup failure", {
    identity: [],
    destroyFailure: true
  }]
];

for (const [name, options] of invalidIdentities) {
  test(`connection rejects ${name}`, async () => {
    const env = { ...BASE };
    const f = fixture(options);

    await assert.rejects(
      modules(env).verify(f.connection, env),
      /^Error: General validation connection unavailable\.$/
    );

    assert.equal(
      f.events.filter(x => x === "destroy").length,
      1
    );
  });
}

for (const [name, overrides] of
  invalidConfigurations.slice(0, 7)) {

  test(`connection rejects ${name} before SQL`, async () => {
    const env = { ...BASE, ...overrides };
    const f = fixture();

    await assert.rejects(
      modules(env).verify(f.connection, env),
      /^Error: General validation connection unavailable\.$/
    );

    assert.deepEqual(f.events, ["destroy"]);
  });
}

for (const [name, mutate] of [
  ["database URL", env => {
    env.DATABASE_URL = TEST_DATABASE_URL.replace(
      "synthetic-password", "changed-password"
    );
  }],
  ["validation mode", env => {
    delete env.SKIPPER_CAMPAIGN_VALIDATION_MODE;
  }],
  ["deployment environment", env => {
    env.VERCEL_ENV = "production";
  }]
]) {
  test(`connection rejects ${name} drift`, async () => {
    const env = { ...BASE };

    const f = fixture({
      onQuery(sql) {
        if (sql === IDENTITY_SQL) mutate(env);
      }
    });

    await assert.rejects(
      modules(env).verify(f.connection, env),
      /^Error: General validation connection unavailable\.$/
    );

    assert.deepEqual(f.events, [
      IDENTITY_SQL,
      "destroy"
    ]);
  });
}

for (const stalledQuery of [IDENTITY_SQL, TLS_SQL]) {
  test(`deadline terminates stalled ${stalledQuery}`, async () => {
    const env = { ...BASE };

    let expire;
    let release;
    let cleared = false;

    const stalled = new Promise(resolve => {
      release = resolve;
    });

    const f = fixture({
      onQuery(sql) {
        if (sql === stalledQuery) {
          queueMicrotask(() => expire());
          return stalled;
        }
      }
    });

    const timers = {
      setTimeout(callback, duration) {
        assert.equal(duration, 10000);
        expire = callback;
        return 1;
      },

      clearTimeout(handle) {
        assert.equal(handle, 1);
        cleared = true;
      }
    };

    await assert.rejects(
      modules(env, timers).verify(f.connection, env),
      /^Error: General validation connection unavailable\.$/
    );

    release();

    await new Promise(resolve => setImmediate(resolve));

    assert.equal(cleared, true);

    assert.deepEqual(
      f.events,
      stalledQuery === IDENTITY_SQL
        ? [IDENTITY_SQL, "destroy"]
        : [IDENTITY_SQL, TLS_SQL, "destroy"]
    );
  });
}
