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
  /^Error: General validation connection unavailable\.$/;

const review =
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

function lifecycle(env) {
  const general = load(
    "src/lib/executive-agent/skipper-general-validation-config.ts",
    env
  );

  const poolConfig = load(
    "src/lib/db/skipper-validation-pool-config.ts",
    env,
    {
      "../executive-agent/skipper-general-validation-config":
        general
    }
  );

  return load(
    "src/lib/db/skipper-validation-pool-lifecycle.ts",
    env,
    {
      "./skipper-validation-pool-config": poolConfig
    }
  ).createValidationPoolLifecycle;
}

function fixture(options = {}) {
  const events = [];

  const connection = {
    async query(statement) {
      assert.equal(statement, "select 1");
      events.push("operation");
      return [[{ connectionVerified: true }], []];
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

  return { events, connection, acquire };
}

test("successful operation releases connection once", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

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
    "operation",
    "release"
  ]);
});

test("successful undefined result releases connection", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

  assert.equal(await run(async () => {}), undefined);

  assert.deepEqual(f.events, [
    "acquire",
    "release"
  ]);
});

test("operation failure destroys connection", async () => {
  const env = { ...BASE };
  const f = fixture();

  const original = new Error("Application failure.");

  const run = lifecycle(env)(f.acquire, env);

  await assert.rejects(
    run(async () => {
      f.events.push("operation");
      throw original;
    }),
    error => error === original
  );

  assert.deepEqual(f.events, [
    "acquire",
    "operation",
    "destroy"
  ]);
});

test("synchronous callback failure destroys connection", async () => {
  const env = { ...BASE };
  const f = fixture();

  const original = new Error("Synchronous failure.");

  const run = lifecycle(env)(f.acquire, env);

  await assert.rejects(
    run(() => {
      throw original;
    }),
    error => error === original
  );

  assert.deepEqual(f.events, [
    "acquire",
    "destroy"
  ]);
});

test("cleanup failure preserves original application error", async () => {
  const env = { ...BASE };

  const f = fixture({
    destroyFailure: true
  });

  const original = new Error("Original failure.");

  const run = lifecycle(env)(f.acquire, env);

  await assert.rejects(
    run(async () => {
      throw original;
    }),
    error => error === original
  );

  assert.deepEqual(f.events, [
    "acquire",
    "destroy"
  ]);
});

test("acquisition failure prevents callback execution", async () => {
  const env = { ...BASE };

  const f = fixture({
    onAcquire() {
      throw new Error("Synthetic confidential driver error.");
    }
  });

  const run = lifecycle(env)(f.acquire, env);

  await assert.rejects(
    run(async () => {
      assert.fail("Callback must not execute.");
    }),
    unavailable
  );

  assert.deepEqual(f.events, ["acquire"]);
});

test("release failure requires outcome review without retry", async () => {
  const env = { ...BASE };

  const f = fixture({
    releaseFailure: true
  });

  let operations = 0;

  const run = lifecycle(env)(f.acquire, env);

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
    "release",
    "destroy"
  ]);
});

test("release and destruction failures remain sanitized", async () => {
  const env = { ...BASE };

  const f = fixture({
    releaseFailure: true,
    destroyFailure: true
  });

  const run = lifecycle(env)(f.acquire, env);

  await assert.rejects(
    run(async () => "potentially committed"),
    review
  );

  assert.deepEqual(f.events, [
    "acquire",
    "release",
    "destroy"
  ]);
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

    const run = lifecycle(env)(f.acquire, env);

    mutate(env);

    await assert.rejects(
      run(async () => {
        assert.fail("Callback must not execute.");
      }),
      unavailable
    );

    assert.deepEqual(f.events, []);
  });

  test(`rejects ${name} drift during acquisition`, async () => {
    const env = { ...BASE };

    const f = fixture({
      onAcquire() {
        mutate(env);
      }
    });

    const run = lifecycle(env)(f.acquire, env);

    await assert.rejects(
      run(async () => {
        assert.fail("Callback must not execute.");
      }),
      unavailable
    );

    assert.deepEqual(f.events, [
      "acquire",
      "destroy"
    ]);
  });

  test(`requires outcome review after ${name} drift`, async () => {
    const env = { ...BASE };
    const f = fixture();

    let operations = 0;

    const run = lifecycle(env)(f.acquire, env);

    await assert.rejects(
      run(async () => {
        operations++;
        mutate(env);

        return "potentially committed";
      }),
      review
    );

    assert.equal(operations, 1);

    assert.deepEqual(f.events, [
      "acquire",
      "destroy"
    ]);
  });
}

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
  ["production schema", {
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
  test(`rejects ${name} during initialization`, () => {
    const env = { ...BASE, ...overrides };
    const f = fixture();

    assert.throws(
      () => lifecycle(env)(f.acquire, env),
      /^Error: General validation database unavailable\.$/
    );

    assert.deepEqual(f.events, []);
  });
}

test("concurrent operations release independent sessions", async () => {
  const env = { ...BASE };

  const first = fixture();
  const second = fixture();

  let calls = 0;

  const run = lifecycle(env)(
    async () => {
      return calls++ === 0
        ? first.acquire()
        : second.acquire();
    },
    env
  );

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

  assert.deepEqual(results, [
    "first",
    "second"
  ]);

  for (const f of [first, second]) {
    assert.deepEqual(f.events, [
      "acquire",
      "operation",
      "release"
    ]);
  }
});

test("failed operation cannot destroy another session", async () => {
  const env = { ...BASE };

  const first = fixture();
  const second = fixture();

  let calls = 0;

  const run = lifecycle(env)(
    async () => {
      return calls++ === 0
        ? first.acquire()
        : second.acquire();
    },
    env
  );

  const results = await Promise.allSettled([
    run(async () => {
      throw new Error("Synthetic failure.");
    }),
    run(async () => "success")
  ]);

  assert.equal(results[0].status, "rejected");
  assert.equal(results[1].status, "fulfilled");

  assert.deepEqual(first.events, [
    "acquire",
    "destroy"
  ]);

  assert.deepEqual(second.events, [
    "acquire",
    "release"
  ]);
});

test("retained lease rejects queries after release", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

  let retained;

  await run(async connection => {
    retained = connection.query;

    await retained("select 1");
  });

  const before = [...f.events];

  await assert.rejects(
    retained("select 1"),
    /lease unavailable/
  );

  assert.deepEqual(f.events, before);
});

test("discarded lease rejects retained operations", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

  let retained;

  await assert.rejects(
    run(async connection => {
      retained = connection.query;

      throw new Error("Synthetic operation failure.");
    }),
    /Synthetic operation failure/
  );

  const before = [...f.events];

  await assert.rejects(
    retained("select 1"),
    /lease unavailable/
  );

  assert.deepEqual(f.events, before);
});

test("lease rejects application SQL after configuration drift", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

  await assert.rejects(
    run(async connection => {
      env.VERCEL_ENV = "production";

      await connection.query("select 1");
    })
  );

  assert.deepEqual(f.events, [
    "acquire",
    "destroy"
  ]);
});

test("lease exposes no physical connection ownership methods", async () => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

  await run(async connection => {
    assert.equal(Object.isFrozen(connection), true);

    assert.deepEqual(
      Object.keys(connection).sort(),
      [
        "beginTransaction",
        "commit",
        "execute",
        "query",
        "rollback"
      ]
    );

    assert.equal(connection.connection, undefined);
    assert.equal(connection.release, undefined);
    assert.equal(connection.destroy, undefined);
    assert.equal(connection.end, undefined);
  });
});

test("expired operation cannot resume database activity", async t => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

  t.mock.timers.enable({ apis: ["setTimeout"] });

  let resume;
  let started;
  let completed;
  let lateError;

  const gate = new Promise(resolve => {
    resume = resolve;
  });

  const ready = new Promise(resolve => {
    started = resolve;
  });

  const finished = new Promise(resolve => {
    completed = resolve;
  });

  const operation = run(async connection => {
    const query = connection.query;

    started();

    try {
      await gate;
      await query("select 1");
    } catch (error) {
      lateError = error;
    } finally {
      completed();
    }
  });

  const rejection = assert.rejects(
    operation,
    /outcome requires review/
  );

  try {
    await ready;

    t.mock.timers.tick(15000);

    await rejection;

    assert.deepEqual(f.events, [
      "acquire",
      "destroy"
    ]);

    resume();

    await finished;

    assert.match(
      String(lateError),
      /lease unavailable/
    );

    assert.deepEqual(f.events, [
      "acquire",
      "destroy"
    ]);
  } finally {
    resume();
    t.mock.timers.reset();
  }
});

test("expired lease rejects every transaction operation", async t => {
  const env = { ...BASE };
  const f = fixture();

  const run = lifecycle(env)(f.acquire, env);

  t.mock.timers.enable({ apis: ["setTimeout"] });

  let retained;
  let started;
  let resume;
  let completed;

  const ready = new Promise(resolve => {
    started = resolve;
  });

  const gate = new Promise(resolve => {
    resume = resolve;
  });

  const finished = new Promise(resolve => {
    completed = resolve;
  });

  const operation = run(async connection => {
    retained = connection;

    started();

    await gate;

    completed();
  });

  const rejection = assert.rejects(
    operation,
    /outcome requires review/
  );

  try {
    await ready;

    t.mock.timers.tick(15000);

    await rejection;

    for (const method of [
      "query",
      "execute",
      "beginTransaction",
      "commit",
      "rollback"
    ]) {
      await assert.rejects(
        retained[method]("select 1"),
        /lease unavailable/
      );
    }

    resume();

    await finished;

    assert.deepEqual(f.events, [
      "acquire",
      "destroy"
    ]);
  } finally {
    resume();
    t.mock.timers.reset();
  }
});
