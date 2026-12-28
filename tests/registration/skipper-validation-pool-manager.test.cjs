const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "../..");

const USER = "3NgLFcqZxAxMK2Q.skipper_app";

const DATABASE_URL =
  `mysql://${USER}:synthetic-password@` +
  "gateway01.us-east-1.prod.aws.tidbcloud.com:" +
  "4000/skipper_validation";

const BASE = Object.freeze({
  VERCEL_ENV: "preview",
  SKIPPER_CAMPAIGN_VALIDATION_MODE: "true",
  DATABASE_URL
});

const IDENTITY =
  "SELECT DATABASE() AS db, CURRENT_USER() AS account";

const TLS =
  "SHOW SESSION STATUS LIKE 'Ssl_cipher'";

const unavailable =
  /^Error: General validation connection unavailable\.$/;

function fixture(options = {}) {
  const env = { ...BASE, ...options.env };
  const events = [];
  const cache = new Map();

  let created = 0;
  let acquired = 0;
  let active = 0;

  const driver = {
    createPool(config) {
      created++;

      events.push("createPool");

      assert.equal(config.connectionLimit, 4);
      assert.equal(config.maxIdle, 2);
      assert.equal(config.waitForConnections, false);
      assert.equal(config.multipleStatements, false);
      assert.equal(config.ssl.rejectUnauthorized, true);
      assert.equal(config.ssl.verifyIdentity, true);

      if (options.createFailure) {
        throw new Error("Synthetic confidential error.");
      }

      if (options.onCreate) {
        options.onCreate(env);
      }

      return {
        async getConnection() {
          if (active >= 4) {
            throw new Error("Synthetic pool saturation.");
          }

          const id = ++acquired;

          active++;

          events.push(`acquire:${id}`);

          let disposed = false;

          function dispose(kind) {
            assert.equal(disposed, false);

            disposed = true;
            active--;

            events.push(`${kind}:${id}`);
          }

          return {
            id,

            async query(sql) {
              assert.equal(disposed, false);

              events.push(`${sql}:${id}`);

              if (sql === IDENTITY) {
                return [[{
                  db: options.invalidIdentity
                    ? "hero-market"
                    : "skipper_validation",
                  account: `${USER}@%`
                }], []];
              }

              if (sql === TLS) {
                return [[{
                  Variable_name: "Ssl_cipher",
                  Value: "TLS_AES_128_GCM_SHA256"
                }], []];
              }

              if (sql === "operation") {
                return [[{ id }], []];
              }

              throw new Error("Unexpected SQL.");
            },

            async beginTransaction() {
              events.push(`begin:${id}`);
            },

            async commit() {
              events.push(`commit:${id}`);

              if (options.commitFailure) {
                throw new Error("Synthetic commit failure.");
              }
            },

            async rollback() {
              events.push(`rollback:${id}`);
            },

            release() {
              dispose("release");
            },

            destroy() {
              dispose("destroy");
            }
          };
        },

        async end() {
          events.push("endPool");

          if (options.endFailure) {
            throw new Error("Synthetic cleanup failure.");
          }
        }
      };
    }
  };

  function load(file) {
    const absolute = path.resolve(ROOT, file);

    if (cache.has(absolute)) {
      return cache.get(absolute).exports;
    }

    const result = ts.transpileModule(
      fs.readFileSync(absolute, "utf8"),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true
        }
      }
    );

    const module = { exports: {} };

    cache.set(absolute, module);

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

        if (name === "mysql2/promise") {
          return driver;
        }

        if (name.startsWith(".")) {
          return load(
            path.resolve(
              path.dirname(absolute),
              name + ".ts"
            )
          );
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

  const manager = load(
    "src/lib/db/skipper-validation-pool-manager.ts"
  );

  return {
    env,
    events,
    manager,
    created: () => created,
    acquired: () => acquired,
    active: () => active
  };
}

test("manager initialization does not create a pool", () => {
  const f = fixture();

  const manager =
    f.manager.createValidationPoolManager(f.env);

  assert.equal(f.created(), 0);
  assert.equal(Object.isFrozen(manager), true);
});

test("first operation creates one verified pool", async () => {
  const f = fixture();

  const manager =
    f.manager.createValidationPoolManager(f.env);

  const result = await manager.withConnection(
    async connection => {
      assert.equal(connection.id, undefined);
      assert.equal(connection.release, undefined);
      assert.equal(connection.destroy, undefined);

      const [rows] = await connection.query("operation");
      assert.equal(Number.isInteger(rows[0].id), true);
      return 42;
    }
  );

  assert.equal(result, 42);
  assert.equal(f.created(), 1);
  assert.equal(f.active(), 0);

  assert.deepEqual(f.events, [
    "createPool",
    "acquire:1",
    `${IDENTITY}:1`,
    `${TLS}:1`,
    "operation:1",
    "release:1"
  ]);
});

test("sequential operations reuse the same pool", async () => {
  const f = fixture();

  const manager =
    f.manager.createValidationPoolManager(f.env);

  for (let i = 0; i < 10; i++) {
    await manager.withConnection(async () => i);
  }

  assert.equal(f.created(), 1);
  assert.equal(f.acquired(), 10);
  assert.equal(f.active(), 0);
});

test("shared manager is a module singleton", async () => {
  const f = fixture();

  const first = f.manager.getValidationPoolManager();
  const second = f.manager.getValidationPoolManager();

  assert.equal(first, second);
  assert.equal(f.created(), 0);

  await first.withConnection(async () => {});
  await second.withConnection(async () => {});

  assert.equal(f.created(), 1);
  assert.equal(f.active(), 0);
});

test("operations and transactions share one pool", async () => {
  const f = fixture();

  const manager =
    f.manager.getValidationPoolManager();

  await manager.withConnection(async () => {});

  await manager.transaction(async connection => {
    assert.equal(connection.id, undefined);
      assert.equal(connection.release, undefined);
      assert.equal(connection.destroy, undefined);

      const [rows] = await connection.query("operation");
      assert.equal(Number.isInteger(rows[0].id), true);
  });

  assert.equal(f.created(), 1);
  assert.equal(f.active(), 0);

  assert.deepEqual(f.events.slice(-6), [
    "acquire:2",
    `${IDENTITY}:2`,
    `${TLS}:2`,
    "begin:2",
    "operation:2",
    "commit:2"
  ].concat("release:2").slice(-6));
});

test("concurrent operations share one bounded pool", async () => {
  const f = fixture();

  const manager =
    f.manager.getValidationPoolManager();

  const results = await Promise.all(
    Array.from({ length: 4 }, () =>
      manager.withConnection(
        async connection => {
          assert.equal(connection.id, undefined);

          const [rows] = await connection.query("operation");

          return rows[0].id;
        }
      )
    )
  );

  assert.equal(new Set(results).size, 4);
  assert.equal(f.created(), 1);
  assert.equal(f.active(), 0);
});

test("pool saturation does not create replacement pool", async () => {
  const f = fixture();

  const manager =
    f.manager.getValidationPoolManager();

  let release;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const running = Array.from({ length: 4 }, () =>
    manager.withConnection(async () => gate)
  );

  try {
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(f.active(), 4);

    await assert.rejects(
      manager.withConnection(async () => {
        assert.fail("Saturated operation must not execute.");
      }),
      unavailable
    );

    assert.equal(f.created(), 1);

  } finally {
    release();
    await Promise.all(running);
  }

  assert.equal(f.active(), 0);
});

test("invalid identity prevents application execution", async () => {
  const f = fixture({ invalidIdentity: true });

  const manager =
    f.manager.getValidationPoolManager();

  await assert.rejects(
    manager.withConnection(async () => {
      assert.fail("Unauthorized callback.");
    }),
    unavailable
  );

  assert.equal(f.active(), 0);
  assert.equal(f.events.includes("destroy:1"), true);
});

test("application failure does not replace the pool", async () => {
  const f = fixture();

  const manager =
    f.manager.getValidationPoolManager();

  const original = new Error("Application failure.");

  await assert.rejects(
    manager.withConnection(async () => {
      throw original;
    }),
    error => error === original
  );

  await manager.withConnection(async () => 42);

  assert.equal(f.created(), 1);
  assert.equal(f.active(), 0);
  assert.equal(f.events.includes("destroy:1"), true);
  assert.equal(f.events.includes("release:2"), true);
});

test("commit failure does not retry transaction", async () => {
  const f = fixture({ commitFailure: true });

  const manager =
    f.manager.getValidationPoolManager();

  let operations = 0;

  await assert.rejects(
    manager.transaction(async () => {
      operations++;
    }),
    /^Error: General validation transaction outcome requires review\.$/
  );

  assert.equal(operations, 1);
  assert.equal(f.created(), 1);
  assert.equal(f.active(), 0);
  assert.equal(f.events.includes("destroy:1"), true);
});

test("driver pool initialization failure is sanitized", async () => {
  const f = fixture({ createFailure: true });

  const manager =
    f.manager.getValidationPoolManager();

  await assert.rejects(
    manager.withConnection(async () => {
      assert.fail("Callback must not execute.");
    }),
    unavailable
  );

  assert.equal(f.created(), 1);
  assert.equal(f.acquired(), 0);
});

test("initialization drift closes rejected pool", async () => {
  const f = fixture({
    onCreate(env) {
      env.SKIPPER_CAMPAIGN_VALIDATION_MODE = "false";
    }
  });

  const manager =
    f.manager.getValidationPoolManager();

  await assert.rejects(
    manager.withConnection(async () => {
      assert.fail("Callback must not execute.");
    }),
    unavailable
  );

  assert.deepEqual(f.events, [
    "createPool",
    "endPool"
  ]);
});

test("initialization cleanup failure remains sanitized", async () => {
  const f = fixture({
    endFailure: true,

    onCreate(env) {
      env.VERCEL_ENV = "production";
    }
  });

  const manager =
    f.manager.getValidationPoolManager();

  await assert.rejects(
    manager.withConnection(async () => {}),
    unavailable
  );

  assert.equal(f.events.includes("endPool"), true);
});

const driftCases = [
  ["database URL", env => {
    env.DATABASE_URL = DATABASE_URL.replace(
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
  test(`rejects ${name} drift before pool creation`, async () => {
    const f = fixture();

    const manager =
      f.manager.getValidationPoolManager();

    mutate(f.env);

    await assert.rejects(
      manager.withConnection(async () => {}),
      unavailable
    );

    assert.equal(f.created(), 0);
  });

  test(`rejects ${name} drift without replacement pool`, async () => {
    const f = fixture();

    const manager =
      f.manager.getValidationPoolManager();

    await manager.withConnection(async () => {});

    mutate(f.env);

    await assert.rejects(
      manager.withConnection(async () => {}),
      unavailable
    );

    assert.equal(f.created(), 1);
    assert.equal(f.acquired(), 1);
  });
}

for (const [name, env] of [
  ["production", {
    VERCEL_ENV: "production"
  }],
  ["development", {
    VERCEL_ENV: "development"
  }],
  ["disabled validation", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
  }],
  ["missing validation", {
    SKIPPER_CAMPAIGN_VALIDATION_MODE: undefined
  }],
  ["production schema", {
    DATABASE_URL: DATABASE_URL.replace(
      "/skipper_validation", "/hero-market"
    )
  }],
  ["unauthorized account", {
    DATABASE_URL: DATABASE_URL.replace(
      "skipper_app", "root"
    )
  }]
]) {
  test(`manager rejects ${name} before pool creation`, () => {
    const f = fixture({ env });

    assert.throws(
      () => f.manager.getValidationPoolManager(),
      /^Error: General validation database unavailable\.$/
    );

    assert.equal(f.created(), 0);
  });
}
