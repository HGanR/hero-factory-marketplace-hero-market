const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "../..");

const TEST_DATABASE_URL =
  "mysql://3NgLFcqZxAxMK2Q.skipper_app:" +
  "synthetic-password@" +
  "gateway01.us-east-1.prod.aws.tidbcloud.com:" +
  "4000/skipper_validation";

const BASE = Object.freeze({
  VERCEL_ENV: "preview",
  SKIPPER_CAMPAIGN_VALIDATION_MODE: "true",
  DATABASE_URL: TEST_DATABASE_URL
});

const unavailable =
  /^Error: General validation transaction unavailable\.$/;

const review =
  /^Error: General validation transaction outcome requires review\.$/;

const lifecycleReview =
  /^Error: General validation operation outcome requires review\.$/;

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

  new Function(
    "require",
    "module",
    "exports",
    "process",
    "URL",
    result.outputText
  )(
    name => {
      if (name === "server-only") return {};

      if (Object.hasOwn(dependencies, name)) {
        return dependencies[name];
      }

      if (
        name === "./skipper-validation-operation-deadline"
      ) {
        const deadlineSource = path.resolve(
          __dirname,
          "../../src/lib/db/skipper-validation-operation-deadline.ts"
        );

        const compiled = ts.transpileModule(
          fs.readFileSync(deadlineSource, "utf8"),
          {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.CommonJS
            }
          }
        );

        const deadlineModule = { exports: {} };

        new Function(
          "require",
          "module",
          "exports",
          compiled.outputText
        )(
          dependency => {
            if (dependency === "server-only") return {};

            throw new Error(
              `Unexpected deadline dependency: ${dependency}`
            );
          },
          deadlineModule,
          deadlineModule.exports
        );

        return deadlineModule.exports;
      }

      throw new Error(`Unexpected dependency: ${name}`);
    },
    module,
    module.exports,
    { env },
    globalThis.URL
  );

  return module.exports;
}

function modules(env) {
  const general = load(
    "src/lib/executive-agent/skipper-general-validation-config.ts",
    env
  );

  const config = load(
    "src/lib/db/skipper-validation-pool-config.ts",
    env,
    {
      "../executive-agent/skipper-general-validation-config":
        general
    }
  );

  const dependencies = {
    "./skipper-validation-pool-config": config
  };

  const lifecycle = load(
    "src/lib/db/skipper-validation-pool-lifecycle.ts",
    env,
    dependencies
  );

  const transaction = load(
    "src/lib/db/skipper-validation-pool-transaction.ts",
    env,
    dependencies
  );

  return {
    lifecycle:
      lifecycle.createValidationPoolLifecycle,
    transaction:
      transaction.createValidationPoolTransaction
  };
}

function fixture(options = {}) {
  const events = [];

  const connection = {
    async query(statement) {
      assert.equal(statement, "select 1");
      events.push("operation");
      return [[{ connectionVerified: true }], []];
    },

    async beginTransaction() {
      events.push("begin");

      if (options.onBegin) {
        await options.onBegin();
      }
    },

    async commit() {
      events.push("commit");

      if (options.onCommit) {
        await options.onCommit();
      }
    },

    async rollback() {
      events.push("rollback");

      if (options.onRollback) {
        await options.onRollback();
      }
    },

    release() {
      events.push("release");

      if (options.releaseFailure) {
        throw new Error("Synthetic release failure.");
      }
    },

    destroy() {
      events.push("destroy");

      if (options.destroyFailure) {
        throw new Error("Synthetic cleanup failure.");
      }
    }
  };

  async function acquire() {
    events.push("acquire");

    if (options.onAcquire) {
      await options.onAcquire();
    }

    return connection;
  }

  return { connection, acquire, events };
}

function transaction(env, acquire) {
  const m = modules(env);

  return m.transaction(
    m.lifecycle(acquire, env),
    env
  );
}

function fail() {
  throw new Error("Synthetic confidential driver failure.");
}

test("successful transaction commits and releases once", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = transaction(env, f.acquire);

  const result = await run(async connection => {
    assert.notEqual(connection, f.connection);
    assert.equal(Object.isFrozen(connection), true);
    assert.equal(connection.release, undefined);
    assert.equal(connection.destroy, undefined);

    const [rows] = await connection.query("select 1");

    assert.deepEqual(rows, [
      { connectionVerified: true }
    ]);

    return 42;
  });

  assert.equal(result, 42);

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "operation",
    "commit",
    "release"
  ]);
});

test("undefined result commits successfully", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = transaction(env, f.acquire);

  assert.equal(await run(async () => {}), undefined);

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "commit",
    "release"
  ]);
});

test("begin failure destroys session before callback", async () => {
  const env = { ...BASE };

  const f = fixture({ onBegin: fail });

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(async () => {
      assert.fail("Callback must not execute.");
    }),
    unavailable
  );

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "destroy"
  ]);
});

test("application failure rolls back and destroys", async () => {
  const env = { ...BASE };
  const f = fixture();

  const original = new Error("Application failure.");

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(async () => {
      f.events.push("operation");
      throw original;
    }),
    error => error === original
  );

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "operation",
    "rollback",
    "destroy"
  ]);
});

test("synchronous callback failure rolls back", async () => {
  const env = { ...BASE };
  const f = fixture();

  const original = new Error("Synchronous failure.");

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(() => {
      throw original;
    }),
    error => error === original
  );

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "rollback",
    "destroy"
  ]);
});

test("rollback failure requires outcome review", async () => {
  const env = { ...BASE };

  const f = fixture({ onRollback: fail });

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(async () => {
      throw new Error("Application failure.");
    }),
    review
  );

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "rollback",
    "destroy"
  ]);
});

test("commit failure never retries transaction", async () => {
  const env = { ...BASE };

  const f = fixture({ onCommit: fail });

  let operations = 0;

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(async () => {
      operations++;
      return "potentially committed";
    }),
    review
  );

  assert.equal(operations, 1);

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "commit",
    "destroy"
  ]);
});

test("release failure after commit requires review", async () => {
  const env = { ...BASE };

  const f = fixture({
    releaseFailure: true
  });

  let operations = 0;

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(async () => {
      operations++;
    }),
    lifecycleReview
  );

  assert.equal(operations, 1);

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "commit",
    "release",
    "destroy"
  ]);
});

test("destruction failure preserves commit uncertainty", async () => {
  const env = { ...BASE };

  const f = fixture({
    onCommit: fail,
    destroyFailure: true
  });

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(async () => "potentially committed"),
    review
  );

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "commit",
    "destroy"
  ]);
});

test("acquisition failure prevents transaction initialization", async () => {
  const env = { ...BASE };

  const f = fixture({ onAcquire: fail });

  const run = transaction(env, f.acquire);

  await assert.rejects(
    run(async () => {
      assert.fail("Callback must not execute.");
    }),
    /^Error: General validation connection unavailable\.$/
  );

  assert.deepEqual(f.events, ["acquire"]);
});

const driftCases = [
  ["database URL", env => {
    env.DATABASE_URL = TEST_DATABASE_URL.replace(
      "synthetic-password",
      "changed-password"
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

    const run = transaction(env, f.acquire);

    mutate(env);

    await assert.rejects(
      run(async () => {
        assert.fail("Callback must not execute.");
      }),
      unavailable
    );

    assert.deepEqual(f.events, []);
  });

  test(`rolls back ${name} drift during initialization`, async () => {
    const env = { ...BASE };

    const f = fixture({
      onBegin() {
        mutate(env);
      }
    });

    const run = transaction(env, f.acquire);

    await assert.rejects(
      run(async () => {
        assert.fail("Callback must not execute.");
      }),
      unavailable
    );

    assert.deepEqual(f.events, [
      "acquire",
      "begin",
      "rollback",
      "destroy"
    ]);
  });

  test(`rolls back ${name} drift during operation`, async () => {
    const env = { ...BASE };
    const f = fixture();

    const run = transaction(env, f.acquire);

    await assert.rejects(
      run(async () => {
        mutate(env);
      }),
      unavailable
    );

    assert.deepEqual(f.events, [
      "acquire",
      "begin",
      "rollback",
      "destroy"
    ]);
  });

  test(`requires review after ${name} drift during commit`, async () => {
    const env = { ...BASE };

    const f = fixture({
      onCommit() {
        mutate(env);
      }
    });

    const run = transaction(env, f.acquire);

    await assert.rejects(
      run(async () => "potentially committed"),
      review
    );

    assert.deepEqual(f.events, [
      "acquire",
      "begin",
      "commit",
      "destroy"
    ]);
  });
}

test("concurrent transactions use independent sessions", async () => {
  const env = { ...BASE };

  const first = fixture();
  const second = fixture();

  let calls = 0;

  const run = transaction(env, async () => {
    return calls++ === 0
      ? first.acquire()
      : second.acquire();
  });

  const results = await Promise.all([
    run(async connection => {
      assert.notEqual(connection, first.connection);
      assert.equal(connection.release, undefined);
      assert.equal(connection.destroy, undefined);
      await connection.query("select 1");
      return "first";
    }),
    run(async connection => {
      assert.notEqual(connection, second.connection);
      assert.equal(connection.release, undefined);
      assert.equal(connection.destroy, undefined);
      await connection.query("select 1");
      return "second";
    })
  ]);

  assert.deepEqual(results, ["first", "second"]);

  for (const f of [first, second]) {
    assert.deepEqual(f.events, [
      "acquire",
      "begin",
      "operation",
      "commit",
      "release"
    ]);
  }
});

test("failed transaction cannot discard another session", async () => {
  const env = { ...BASE };

  const first = fixture({ onCommit: fail });
  const second = fixture();

  let calls = 0;

  const run = transaction(env, async () => {
    return calls++ === 0
      ? first.acquire()
      : second.acquire();
  });

  const results = await Promise.allSettled([
    run(async () => "first"),
    run(async () => "second")
  ]);

  assert.equal(results[0].status, "rejected");
  assert.equal(results[1].status, "fulfilled");

  assert.deepEqual(first.events, [
    "acquire",
    "begin",
    "commit",
    "destroy"
  ]);

  assert.deepEqual(second.events, [
    "acquire",
    "begin",
    "commit",
    "release"
  ]);
});

for (const [name, overrides] of [
  ["production environment", {
    VERCEL_ENV: "production"
  }],
  ["development environment", {
    VERCEL_ENV: "development"
  }],
  ["disabled validation", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }],
  ["missing validation", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined
  }],
  ["production database", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "/skipper_validation",
      "/hero-market"
    )
  }],
  ["unauthorized account", {
    DATABASE_URL: TEST_DATABASE_URL.replace(
      "skipper_app",
      "root"
    )
  }]
]) {
  test(`transaction rejects ${name} during initialization`, () => {
    const env = { ...BASE, ...overrides };
    const f = fixture();

    const m = modules(env);

    assert.throws(
      () => m.transaction(
        async () => {
          assert.fail("Acquisition must not execute.");
        },
        env
      ),
      /^Error: General validation database unavailable\.$/
    );

    assert.deepEqual(f.events, []);
  });
}
