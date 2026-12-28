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

function load(file, env, dependencies = {}) {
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
    result.outputText
  )(
    isolatedRequire,
    module,
    module.exports,
    { env },
    globalThis.URL
  );

  return module.exports;
}

function fixture(env, options = {}) {
  const events = [];
  const connectionOptions = [];

  const connection = {
    async query(sql) {
      events.push(sql);

      if (options.onQuery) {
        await options.onQuery(sql, env);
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

  const driver = {
    async createConnection(config) {
      events.push("connect");
      connectionOptions.push(config);

      if (options.onConnect) {
        await options.onConnect(env);
      }

      return connection;
    }
  };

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
    dependencies
  );

  const factory = load(
    "src/lib/db/verified-application-connection.ts",
    env,
    {
      "mysql2/promise": driver,
      "./mysql2-connection-options": helper,
      "./skipper-validation-connection-guard": guard
    }
  );

  return {
    events,
    connectionOptions,
    connection,
    create: factory.createVerifiedApplicationConnection
  };
}

const unavailable =
  /^Error: General validation connection unavailable\.$/;

test("authorized connection is verified before release", async () => {
  const f = fixture({ ...BASE });

  const result = await f.create(TEST_DATABASE_URL);

  assert.equal(result, f.connection);

  assert.deepEqual(f.events, [
    "connect",
    IDENTITY_SQL,
    TLS_SQL
  ]);

  const config = f.connectionOptions[0];

  assert.equal(config.host, HOST);
  assert.equal(config.port, 4000);
  assert.equal(config.user, USER);
  assert.equal(config.database, "skipper_validation");
  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.equal(config.ssl.verifyIdentity, true);
  assert.equal(config.multipleStatements, false);
  assert.equal(config.connectTimeout, 5000);
});

const invalidConfigurations = [
  ["production environment", {
    VERCEL_ENV: "production"
  }],
  ["missing deployment environment", {
    VERCEL_ENV: undefined
  }],
  ["disabled validation mode", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }],
  ["missing validation mode with campaign URL", {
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
  ["incorrect hostname", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      HOST, "example.invalid"
    )
  }],
  ["TLS override", {
    DATABASE_URL: TEST_DATABASE_URL + "?ssl=false"
  }]
];

for (const [name, overrides] of invalidConfigurations) {
  test(`rejects ${name} before driver invocation`, async () => {
    const env = { ...BASE, ...overrides };
    const f = fixture(env);

    await assert.rejects(
      f.create(env.DATABASE_URL),
      unavailable
    );

    assert.deepEqual(f.events, []);
  });
}

test("rejects alternative caller URL before connection", async () => {
  const f = fixture({ ...BASE });

  await assert.rejects(
    f.create(
      TEST_DATABASE_URL.replace(
        "/skipper_validation", "/hero-market"
      )
    ),
    unavailable
  );

  assert.deepEqual(f.events, []);
});

test("driver authentication failure is sanitized", async () => {
  const f = fixture({ ...BASE }, {
    onConnect() {
      throw new Error("Synthetic confidential driver error.");
    }
  });

  await assert.rejects(
    f.create(TEST_DATABASE_URL),
    unavailable
  );

  assert.deepEqual(f.events, ["connect"]);
});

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
  test(`rejects ${name} drift during connection`, async () => {
    const f = fixture({ ...BASE }, {
      onConnect: mutate
    });

    await assert.rejects(
      f.create(TEST_DATABASE_URL),
      unavailable
    );

    assert.deepEqual(f.events, [
      "connect",
      "destroy"
    ]);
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
  ["missing TLS", {
    tls: [{
      Variable_name: "Ssl_cipher",
      Value: ""
    }]
  }],
  ["identity query failure", {
    onQuery() {
      throw new Error("Synthetic confidential query error.");
    }
  }],
  ["cleanup failure", {
    identity: [],
    destroyFailure: true
  }]
]) {
  test(`rejects ${name} with single cleanup attempt`, async () => {
    const f = fixture({ ...BASE }, options);

    await assert.rejects(
      f.create(TEST_DATABASE_URL),
      unavailable
    );

    assert.equal(
      f.events.filter(event => event === "destroy").length,
      1
    );
  });
}

for (const [name, mutate] of driftCases) {
  test(`rejects ${name} drift during verification`, async () => {
    const f = fixture({ ...BASE }, {
      onQuery(sql, env) {
        if (sql === IDENTITY_SQL) mutate(env);
      }
    });

    await assert.rejects(
      f.create(TEST_DATABASE_URL),
      unavailable
    );

    assert.equal(
      f.events.filter(event => event === "destroy").length,
      1
    );
  });
}

test("legacy plain connection behavior is preserved", async () => {
  const url =
    "mysql://example:synthetic@localhost:3306/test";

  const f = fixture({});

  const result = await f.create(url);

  assert.equal(result, f.connection);
  assert.equal(f.connectionOptions[0], url);
  assert.deepEqual(f.events, ["connect"]);
});

test("legacy TiDB TLS behavior is preserved", async () => {
  const f = fixture({});

  const result = await f.create(TEST_DATABASE_URL);

  assert.equal(result, f.connection);
  assert.equal(
    f.connectionOptions[0].ssl.rejectUnauthorized,
    true
  );

  assert.deepEqual(f.events, ["connect"]);
});

test("legacy driver error behavior is preserved", async () => {
  const original = new Error("Synthetic legacy error.");

  const f = fixture({}, {
    onConnect() {
      throw original;
    }
  });

  await assert.rejects(
    f.create(TEST_DATABASE_URL),
    error => error === original
  );

  assert.deepEqual(f.events, ["connect"]);
});
