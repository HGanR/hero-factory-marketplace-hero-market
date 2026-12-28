const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

function load(name, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(
    path.join(root, name + ".ts"),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      strict: true
    }
  }).outputText;

  const sandbox = {
    exports: {},
    URL,
    Error,
    AbortSignal,
    AbortController,
    ...globals,
    require(name) {
      if (!Object.hasOwn(dependencies, name)) {
        throw new Error("Unexpected dependency: " + name);
      }

      return dependencies[name];
    }
  };

  vm.runInNewContext(compiled, sandbox);

  return sandbox.exports;
}

const config = load(
  "skipper-campaign-validation-config"
);

const identity = load(
  "skipper-campaign-validation-identity",
  {
    "./skipper-campaign-validation-config": config
  }
);

const MODE = config.CAMPAIGN_VALIDATION_MODE_ENV;
const DB = config.CAMPAIGN_VALIDATION_DATABASE_ENV;

const validUrl =
  `mysql://${config.CAMPAIGN_VALIDATION_USER}:` +
  `synthetic-password@${config.CAMPAIGN_VALIDATION_HOST}` +
  ":4000/skipper_validation";

const identityQuery = identity.CAMPAIGN_IDENTITY_QUERY;
const tlsQuery = identity.CAMPAIGN_TLS_QUERY;
const utcQuery = "SET SESSION time_zone = '+00:00'";

function fixture(options = {}) {
  const events = [];
  const controller = new AbortController();

  const env = {
    [MODE]: "true",
    [DB]: validUrl,
    VERCEL_ENV: "preview",
    ...options.env
  };

  const deadlines = [];

  const controlledAbortSignal = {
    any(signals) {
      return AbortSignal.any(signals);
    },

    timeout(ms) {
      const deadline = new AbortController();

      deadlines.push({
        ms,
        controller: deadline
      });

      return deadline.signal;
    }
  };

  async function stall(stage) {
    if (options.stallAt !== stage) return;

    await new Promise(() => {});
  }

  let attempts = 0;
  let callbacks = 0;
  let destroyed = 0;
  let generalCalls = 0;
  let connectionOptions;

  const transport = {
    destroy() {
      events.push("transport.destroy");

      options.boundary?.("transport.destroy", env);
    }
  };

  const promiseConnection = {
    on() {
      options.boundary?.("promise.on", env);
    },

    async connect() {
      events.push("connect");

      options.boundary?.("connect", env);

      await stall("connect");

      if (options.failConnect) {
        throw new Error("Synthetic connection failure");
      }

      if (options.abortConnect) {
        controller.abort(new Error("Cancelled"));
      }
    },

    async query(sql) {
      events.push(sql);

      options.boundary?.(sql, env);

      await stall(sql);

      if (options.failQuery === sql) {
        throw new Error("Synthetic query failure");
      }

      if (options.abortQuery === sql) {
        controller.abort(new Error("Cancelled"));
      }

      if (options.mutateQuery === sql) {
        env[DB] = validUrl.replace(
          "synthetic-password",
          "substituted-password"
        );
      }

      if (sql === identityQuery) {
        return [
          options.identity ?? [{
            db: "skipper_validation",
            account: config.CAMPAIGN_VALIDATION_ACCOUNT
          }],
          []
        ];
      }

      if (sql === tlsQuery) {
        return [
          options.tls ?? [{
            Variable_name: "Ssl_cipher",
            Value: "TLS_AES_256_GCM_SHA384"
          }],
          []
        ];
      }

      if (sql === utcQuery) {
        return [{}, []];
      }

      throw new Error("Unexpected SQL");
    }
  };

  const core = {
    stream: transport,

    on() {
      options.boundary?.("core.on", env);
    },

    promise() {
      options.boundary?.("core.promise", env);

      return promiseConnection;
    },

    destroy() {
      destroyed++;
      events.push("core.destroy");

      options.boundary?.("core.destroy", env);
    }
  };

  const mysql = {
    createConnection(received) {
      attempts++;
      connectionOptions = received;
      events.push("createConnection");

      options.boundary?.("createConnection", env);

      return core;
    }
  };

  const adapter = load(
    "skipper-correspondence-db",
    {
      "server-only": {},
      "mysql2": mysql,

      "drizzle-orm/mysql2": {
        drizzle(connection) {
          events.push("drizzle");

          options.boundary?.("drizzle", env);

          assert.equal(connection, promiseConnection);
          return { connection };
        }
      },

      "@/lib/db/schema": {},

      "@/lib/db/mysql2-connection-options": {
        mysql2ConnectionOptionsFromUrl(url) {
          generalCalls++;
          events.push("generalOptions");

          options.boundary?.("generalOptions", env);

          return url;
        }
      },

      "./skipper-campaign-validation-config": config,
      "./skipper-campaign-validation-identity": identity,
      "./skipper-campaign-database-binding":
        require("./skipper-campaign-database-binding-fixture.cjs")(env)
    },
    {
      process: { env },
      ...(options.controlledDeadlines
        ? { AbortSignal: controlledAbortSignal }
        : {})
    }
  );

  function run() {
    return adapter.withSkipperCorrespondenceDb(
      controller.signal,
      async () => {
        callbacks++;
        events.push("callback");

        options.boundary?.("callback", env);

        if (options.failCallback) {
          throw new Error("Synthetic callback failure");
        }

        if (options.mutateCallback) {
          env[DB] = validUrl + "?changed=true";
        }

        if (options.abortCallback) {
          controller.abort(new Error("Cancelled"));
        }

        return "verified";
      }
    );
  }

  return {
    run,
    env,
    events,
    controller,
    deadlines,

    get attempts() { return attempts; },
    get callbacks() { return callbacks; },
    get destroyed() { return destroyed; },
    get generalCalls() { return generalCalls; },
    get connectionOptions() { return connectionOptions; }
  };
}

test("verified callback executes after identity and TLS checks", async () => {
  const f = fixture();

  assert.equal(await f.run(), "verified");

  assert.deepEqual(f.events.slice(0, 7), [
    "createConnection",
    "connect",
    identityQuery,
    tlsQuery,
    utcQuery,
    "drizzle",
    "callback"
  ]);

  assert.equal(f.attempts, 1);
  assert.equal(f.callbacks, 1);
  assert.equal(f.destroyed, 1);
  assert.equal(f.generalCalls, 0);
});

test("validation connection pins host account schema and TLS", async () => {
  const f = fixture();

  await f.run();

  const c = f.connectionOptions;

  assert.equal(c.host, config.CAMPAIGN_VALIDATION_HOST);
  assert.equal(c.port, 4000);
  assert.equal(c.user, config.CAMPAIGN_VALIDATION_USER);
  assert.equal(c.database, "skipper_validation");
  assert.equal(c.ssl.rejectUnauthorized, true);
  assert.equal(c.ssl.verifyIdentity, true);
  assert.equal(c.multipleStatements, false);
  assert.equal(c.connectTimeout, 5000);
});

const configFailures = [
  ["production environment", {
    VERCEL_ENV: "production"
  }],
  ["missing validation mode", {
    [MODE]: undefined
  }],
  ["disabled validation mode", {
    [MODE]: "false"
  }],
  ["missing validation credentials", {
    [DB]: undefined
  }],
  ["incorrect database", {
    [DB]: validUrl.replace("skipper_validation", "hero-market")
  }],
  ["incorrect runtime account", {
    [DB]: validUrl.replace(
      config.CAMPAIGN_VALIDATION_USER,
      "root"
    )
  }],
  ["general database fallback", {
    [DB]: undefined,
    DATABASE_URL: "mysql://platform:test@example.invalid/hero-market"
  }]
];

for (const [name, env] of configFailures) {
  test(`${name} rejects before connection creation`, async () => {
    const f = fixture({ env });

    await assert.rejects(f.run());

    assert.equal(f.attempts, 0);
    assert.equal(f.callbacks, 0);
    assert.equal(f.generalCalls, 0);
  });
}

const connectionFailures = [
  ["wrong database identity", {
    identity: [{
      db: "hero-market",
      account: config.CAMPAIGN_VALIDATION_ACCOUNT
    }]
  }],
  ["wrong authenticated account", {
    identity: [{
      db: "skipper_validation",
      account: "root@%"
    }]
  }],
  ["missing identity rows", {
    identity: []
  }],
  ["missing TLS cipher", {
    tls: [{
      Variable_name: "Ssl_cipher",
      Value: ""
    }]
  }],
  ["missing TLS evidence", {
    tls: []
  }],
  ["connection failure", {
    failConnect: true
  }],
  ["identity query failure", {
    failQuery: identityQuery
  }],
  ["TLS query failure", {
    failQuery: tlsQuery
  }],
  ["UTC query failure", {
    failQuery: utcQuery
  }],
  ["cancellation during handshake", {
    abortConnect: true
  }],
  ["cancellation during identity query", {
    abortQuery: identityQuery
  }],
  ["cancellation during TLS query", {
    abortQuery: tlsQuery
  }],
  ["cancellation during UTC query", {
    abortQuery: utcQuery
  }],
  ["configuration substitution during identity query", {
    mutateQuery: identityQuery
  }],
  ["configuration substitution during TLS query", {
    mutateQuery: tlsQuery
  }],
  ["configuration substitution during UTC query", {
    mutateQuery: utcQuery
  }]
];

for (const [name, options] of connectionFailures) {
  test(`${name} blocks callback and destroys connection`, async () => {
    const f = fixture(options);

    await assert.rejects(f.run());

    assert.equal(f.attempts, 1);
    assert.equal(f.callbacks, 0);
    assert.equal(f.destroyed, 1);
    assert.equal(f.generalCalls, 0);
  });
}

test("pre-aborted request creates no connection", async () => {
  const f = fixture();

  f.controller.abort(new Error("Cancelled"));

  await assert.rejects(f.run());

  assert.equal(f.attempts, 0);
  assert.equal(f.callbacks, 0);
});

for (const [name, options] of [
  ["callback failure", { failCallback: true }],
  ["callback cancellation", { abortCallback: true }],
  ["callback configuration substitution", { mutateCallback: true }]
]) {
  test(`${name} rejects result and destroys connection`, async () => {
    const f = fixture(options);

    await assert.rejects(f.run());

    assert.equal(f.callbacks, 1);
    assert.equal(f.destroyed, 1);
  });
}

test("legacy connection remains available without validation variables", async () => {
  const f = fixture({
    env: {
      [MODE]: undefined,
      [DB]: undefined,
      DATABASE_URL: "mysql://legacy:test@example.invalid/legacy"
    }
  });

  assert.equal(await f.run(), "verified");
  assert.equal(f.generalCalls, 1);
  assert.equal(f.callbacks, 1);
  assert.equal(f.destroyed, 1);

  assert.equal(f.events.includes(identityQuery), false);
  assert.equal(f.events.includes(tlsQuery), false);
});

test("legacy production connection without TLS is rejected", async () => {
  const f = fixture({
    env: {
      [MODE]: undefined,
      [DB]: undefined,
      NODE_ENV: "production",
      DATABASE_URL: "mysql://legacy:test@example.invalid/legacy"
    }
  });

  await assert.rejects(f.run());

  assert.equal(f.generalCalls, 1);
  assert.equal(f.attempts, 0);
  assert.equal(f.callbacks, 0);
});

// Shared database binding enforcement across connection modes.
const bindingChanges = {
  "TLS configuration": env => {
    env.DATABASE_SSL = "required";
  },
  "Node environment": env => {
    env.NODE_ENV = "production";
  },
  "general database URL": env => {
    env.DATABASE_URL =
      "mysql://substitute:test@example.invalid/other";
  },
  "Vercel environment": env => {
    env.VERCEL_ENV = "development";
  }
};

for (const [name, mutate] of Object.entries(bindingChanges)) {
  for (const boundary of [
    "connect",
    identityQuery,
    tlsQuery,
    utcQuery,
    "callback"
  ]) {
    test(`validation ${name} drift at ${boundary}`, async () => {
      const f = fixture({
        boundary(stage, env) {
          if (stage === boundary) mutate(env);
        }
      });

      await assert.rejects(
        f.run(),
        /database configuration changed/
      );

      assert.equal(
        f.callbacks,
        boundary === "callback" ? 1 : 0
      );

      assert.equal(f.attempts, 1);
      assert.equal(f.destroyed, 1);
      assert.equal(f.generalCalls, 0);
    });
  }
}

const legacyEnv = {
  [MODE]: undefined,
  [DB]: undefined,
  DATABASE_URL:
    "mysql://legacy:test@example.invalid/legacy"
};

const legacyChanges = {
  ...bindingChanges,
  "validation activation": env => {
    env[MODE] = "true";
    env[DB] = validUrl;
  },
  "partial validation activation": env => {
    env[MODE] = "true";
  }
};

for (const [name, mutate] of Object.entries(legacyChanges)) {
  for (const boundary of [
    "connect",
    utcQuery,
    "callback"
  ]) {
    test(`legacy ${name} drift at ${boundary}`, async () => {
      const f = fixture({
        env: legacyEnv,
        boundary(stage, env) {
          if (stage === boundary) mutate(env);
        }
      });

      await assert.rejects(
        f.run(),
        /database configuration changed/
      );

      assert.equal(
        f.callbacks,
        boundary === "callback" ? 1 : 0
      );

      assert.equal(f.attempts, 1);
      assert.equal(f.destroyed, 1);
      assert.equal(f.generalCalls, 1);
    });
  }
}

// Deterministic connection deadline and cancellation security.

async function waitForBoundary(f, boundary) {
  for (let i = 0; i < 100; i++) {
    if (f.events.includes(boundary)) return;

    await new Promise(resolve => setImmediate(resolve));
  }

  assert.fail("Expected boundary not reached: " + boundary);
}

const deadlineBoundaries = [
  ["handshake", "connect", 0],
  ["identity", identityQuery, 1],
  ["TLS evidence", tlsQuery, 1],
  ["session initialization", utcQuery, 2]
];

for (const [name, boundary, index] of deadlineBoundaries) {

  test(`${name} deadline prevents callback execution`,
    { timeout: 2000 }, async () => {

    const f = fixture({
      controlledDeadlines: true,
      stallAt: boundary
    });

    const operation = f.run();

    const rejected = assert.rejects(
      operation,
      /Synthetic deadline exceeded/
    );

    await waitForBoundary(f, boundary);

    assert.equal(f.deadlines.length, index + 1);
    assert.equal(f.deadlines[index].ms, 5000);

    f.deadlines[index].controller.abort(
      new Error("Synthetic deadline exceeded")
    );

    await rejected;

    assert.equal(f.callbacks, 0);
    assert.equal(f.destroyed, 1);
    assert.equal(f.attempts, 1);
    assert.equal(f.generalCalls, 0);
    assert.ok(f.events.includes("transport.destroy"));
    assert.ok(!f.events.includes("drizzle"));
  });

  test(`${name} respects parent cancellation`,
    { timeout: 2000 }, async () => {

    const f = fixture({
      controlledDeadlines: true,
      stallAt: boundary
    });

    const operation = f.run();

    const rejected = assert.rejects(
      operation,
      /Synthetic parent cancellation/
    );

    await waitForBoundary(f, boundary);

    f.controller.abort(
      new Error("Synthetic parent cancellation")
    );

    await rejected;

    assert.equal(f.callbacks, 0);
    assert.equal(f.destroyed, 1);
    assert.equal(f.attempts, 1);
    assert.ok(!f.events.includes("drizzle"));
  });
}

test("completed handshake deadline cannot interrupt identity",
  { timeout: 2000 }, async () => {

  const f = fixture({
    controlledDeadlines: true,
    stallAt: identityQuery
  });

  const operation = f.run();

  const rejected = assert.rejects(
    operation,
    /Identity deadline/
  );

  await waitForBoundary(f, identityQuery);

  f.deadlines[0].controller.abort(
    new Error("Expired handshake deadline")
  );

  assert.equal(f.destroyed, 0);

  f.deadlines[1].controller.abort(
    new Error("Identity deadline")
  );

  await rejected;

  assert.equal(f.destroyed, 1);
  assert.equal(f.callbacks, 0);
});

test("completed identity deadline cannot interrupt session",
  { timeout: 2000 }, async () => {

  const f = fixture({
    controlledDeadlines: true,
    stallAt: utcQuery
  });

  const operation = f.run();

  const rejected = assert.rejects(
    operation,
    /Session deadline/
  );

  await waitForBoundary(f, utcQuery);

  f.deadlines[1].controller.abort(
    new Error("Expired identity deadline")
  );

  assert.equal(f.destroyed, 0);

  f.deadlines[2].controller.abort(
    new Error("Session deadline")
  );

  await rejected;

  assert.equal(f.destroyed, 1);
  assert.equal(f.callbacks, 0);
});

test("successful validation uses three bounded stages",
  async () => {

  const f = fixture({
    controlledDeadlines: true
  });

  assert.equal(await f.run(), "verified");

  assert.deepEqual(
    f.deadlines.map(x => x.ms),
    [5000, 5000, 5000]
  );

  assert.equal(f.callbacks, 1);
  assert.equal(f.destroyed, 1);

  for (const deadline of f.deadlines) {
    deadline.controller.abort(
      new Error("Expired completed deadline")
    );
  }

  assert.equal(f.destroyed, 1);
});

test("legacy session initialization remains bounded",
  { timeout: 2000 }, async () => {

  const f = fixture({
    controlledDeadlines: true,
    stallAt: utcQuery,
    env: {
      [MODE]: undefined,
      [DB]: undefined,
      DATABASE_URL:
        "mysql://legacy:test@example.invalid/legacy"
    }
  });

  const operation = f.run();

  const rejected = assert.rejects(
    operation,
    /Legacy session deadline/
  );

  await waitForBoundary(f, utcQuery);

  assert.equal(f.deadlines.length, 2);
  assert.equal(f.deadlines[1].ms, 5000);

  f.deadlines[1].controller.abort(
    new Error("Legacy session deadline")
  );

  await rejected;

  assert.equal(f.callbacks, 0);
  assert.equal(f.destroyed, 1);
  assert.equal(f.generalCalls, 1);
});

// Sensitive database initialization error containment.

const safeConnectionMessage =
  "SKIPPER database connection unavailable.";

function sensitiveDriverFailure() {
  return Object.assign(
    new Error(
      "SYNTHETIC_PRIVATE_DRIVER_DETAIL " + validUrl
    ),
    {
      code: "ER_ACCESS_DENIED_ERROR",
      errno: 1045,
      sqlState: "28000",
      sql: "SELECT SYNTHETIC_PRIVATE_SQL",
      sqlMessage: "SYNTHETIC_PRIVATE_SQL_MESSAGE",
      password: "SYNTHETIC_PRIVATE_PASSWORD",
      cause: new Error("SYNTHETIC_PRIVATE_CAUSE")
    }
  );
}

function assertContainedConnectionError(error) {
  assert.equal(error.message, safeConnectionMessage);
  assert.equal(error.name, "Error");

  for (const field of [
    "cause",
    "code",
    "errno",
    "sqlState",
    "sql",
    "sqlMessage",
    "password"
  ]) {
    assert.equal(
      Object.hasOwn(error, field),
      false,
      "Unexpected sensitive field: " + field
    );
  }

  const evidence = [
    String(error),
    error.stack,
    JSON.stringify(error)
  ].join("\n");

  assert.ok(!evidence.includes("SYNTHETIC_PRIVATE"));
  assert.ok(!evidence.includes(validUrl));
  assert.ok(!evidence.includes("synthetic-password"));

  return true;
}

const sensitiveInitializationBoundaries = [
  "createConnection",
  "core.on",
  "core.promise",
  "promise.on",
  "connect",
  identityQuery,
  tlsQuery,
  utcQuery,
  "drizzle"
];

for (const boundary of sensitiveInitializationBoundaries) {
  test(`contains sensitive driver failure at ${boundary}`,
    async () => {

    const original = sensitiveDriverFailure();

    const f = fixture({
      boundary(stage) {
        if (stage === boundary) throw original;
      }
    });

    await assert.rejects(f.run(), error => {
      assert.notEqual(error, original);

      return assertContainedConnectionError(error);
    });

    assert.equal(f.callbacks, 0);
    assert.equal(f.attempts, 1);
    assert.equal(f.generalCalls, 0);

    assert.equal(
      f.destroyed,
      boundary === "createConnection" ? 0 : 1
    );
  });
}

for (const boundary of [
  "transport.destroy",
  "core.destroy"
]) {
  test(`contains cleanup failure at ${boundary}`,
    async () => {

    const f = fixture({
      boundary(stage) {
        if (stage === boundary) {
          throw sensitiveDriverFailure();
        }
      }
    });

    await assert.rejects(
      f.run(),
      assertContainedConnectionError
    );

    assert.equal(f.callbacks, 1);
    assert.equal(f.destroyed, 1);
  });

  test(`preserves initialization failure despite ${boundary} failure`,
    async () => {

    const f = fixture({
      boundary(stage) {
        if (stage === "connect" || stage === boundary) {
          throw sensitiveDriverFailure();
        }
      }
    });

    await assert.rejects(
      f.run(),
      assertContainedConnectionError
    );

    assert.equal(f.callbacks, 0);
    assert.equal(f.destroyed, 1);
  });

  test(`preserves governance failure despite ${boundary} failure`,
    async () => {

    const governanceError = new Error(
      "CAMPAIGN_REPLY_PROVIDER_ACCOUNTING_REQUIRED"
    );

    const f = fixture({
      boundary(stage) {
        if (stage === "callback") {
          throw governanceError;
        }

        if (stage === boundary) {
          throw sensitiveDriverFailure();
        }
      }
    });

    await assert.rejects(f.run(), error => {
      assert.equal(error, governanceError);

      return true;
    });

    assert.equal(f.callbacks, 1);
    assert.equal(f.destroyed, 1);
  });

  test(`preserves cancellation despite ${boundary} failure`,
    async () => {

    const f = fixture({
      controlledDeadlines: true,
      stallAt: utcQuery,

      boundary(stage) {
        if (stage === boundary) {
          throw sensitiveDriverFailure();
        }
      }
    });

    const cancellation = new Error(
      "Synthetic preserved cancellation"
    );

    const operation = f.run();

    const rejected = assert.rejects(
      operation,
      error => {
        assert.equal(error, cancellation);

        return true;
      }
    );

    await waitForBoundary(f, utcQuery);

    f.controller.abort(cancellation);

    await rejected;

    assert.equal(f.callbacks, 0);
    assert.equal(f.destroyed, 1);
  });
}

test("preserves original governance callback exception",
  async () => {

  const governanceError = new Error(
    "CAMPAIGN_REPLY_PROVIDER_ACCOUNTING_REQUIRED"
  );

  const f = fixture({
    boundary(stage) {
      if (stage === "callback") {
        throw governanceError;
      }
    }
  });

  await assert.rejects(f.run(), error => {
    assert.equal(error, governanceError);

    return true;
  });

  assert.equal(f.callbacks, 1);
  assert.equal(f.destroyed, 1);
});

// Pre-connection configuration parser security.

const legacyParserEnvironment = {
  SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined,
  SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL: undefined,
  DATABASE_URL: "mysql://legacy:test@example.invalid/legacy"
};

for (const failure of [
  ["driver exception", () => sensitiveDriverFailure()],
  ["URI exception", () => new URIError(
    "SYNTHETIC_PRIVATE_PASSWORD"
  )],
  ["non-Error exception", () => "SYNTHETIC_PRIVATE_URL"]
]) {
  test(`contains general parser ${failure[0]}`, async () => {
    const f = fixture({
      env: { ...legacyParserEnvironment },

      boundary(stage) {
        if (stage === "generalOptions") {
          throw failure[1]();
        }
      }
    });

    await assert.rejects(
      f.run(),
      assertContainedConnectionError
    );

    assert.equal(f.generalCalls, 1);
    assert.equal(f.attempts, 0);
    assert.equal(f.callbacks, 0);
    assert.equal(f.destroyed, 0);
  });
}

test("dedicated validation bypasses failing general parser",
  async () => {

  const f = fixture({
    boundary(stage) {
      if (stage === "generalOptions") {
        throw sensitiveDriverFailure();
      }
    }
  });

  await f.run();

  assert.equal(f.generalCalls, 0);
  assert.equal(f.attempts, 1);
  assert.equal(f.callbacks, 1);
  assert.equal(f.destroyed, 1);
});

test("missing general configuration never invokes parser",
  async () => {

  const f = fixture({
    env: {
      ...legacyParserEnvironment,
      DATABASE_URL: undefined
    },

    boundary(stage) {
      if (stage === "generalOptions") {
        throw sensitiveDriverFailure();
      }
    }
  });

  await assert.rejects(
    f.run(),
    /SKIPPER database unavailable/
  );

  assert.equal(f.generalCalls, 0);
  assert.equal(f.attempts, 0);
  assert.equal(f.callbacks, 0);
  assert.equal(f.destroyed, 0);
});

test("general parser configuration drift prevents connection",
  async () => {

  const f = fixture({
    env: { ...legacyParserEnvironment },

    boundary(stage, env) {
      if (stage === "generalOptions") {
        env.DATABASE_URL =
          "mysql://substituted:test@example.invalid/other";
      }
    }
  });

  await assert.rejects(
    f.run(),
    /SKIPPER database configuration changed/
  );

  assert.equal(f.generalCalls, 1);
  assert.equal(f.attempts, 0);
  assert.equal(f.callbacks, 0);
  assert.equal(f.destroyed, 0);
});
