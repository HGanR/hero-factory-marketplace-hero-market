const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { sql } = require("drizzle-orm");

const directory = path.resolve(
  __dirname,
  "../../src/lib/db"
);

function fixture() {
  const events = [];
  const modules = new Map();

  let acquisitions = 0;
  let active = 0;
  let onCommit;
  let onQuery;

  const manager = {
    async withConnection(run) {
      acquisitions++;
      active++;

      events.push("acquire");

      const connection = {
        async query(statement, values) {
          const command = (
            typeof statement === "string"
              ? statement
              : statement.sql
          ).trim().toLowerCase();

          events.push(command);

          if (command === "commit" && onCommit) {
            await onCommit();
          }

          if (onQuery) {
            await onQuery(command, values);
          }

          return [[], []];
        },

        async execute(statement, values) {
          return this.query(statement, values);
        },

        async rollback() {
          return this.query("rollback");
        }
      };

      try {
        const result = await run(connection);

        events.push("release");

        return result;
      } catch (error) {
        events.push("destroy");

        throw error;
      } finally {
        active--;
      }
    }
  };

  function load(filename) {
    const absolute = path.resolve(directory, filename);

    if (modules.has(absolute)) {
      return modules.get(absolute).exports;
    }

    const compiled = ts.transpileModule(
      fs.readFileSync(absolute, "utf8"),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true
        }
      }
    );

    const moduleObject = { exports: {} };

    modules.set(absolute, moduleObject);

    new Function(
      "require",
      "module",
      "exports",
      compiled.outputText
    )(
      name => {
        if (name === "server-only") return {};

        if (name === "./schema" || name === "@/lib/db/db-timeout") return {};
        if (name === "@/lib/db/mysql2-connection-options" ||
            name === "./verified-application-connection") {
          const prohibited = () => { throw new Error("Unmanaged database access prohibited in fixture."); };
          return { mysql2ConnectionOptionsFromUrl: prohibited, createVerifiedApplicationConnection: prohibited };
        }
        if (name === "./skipper-validation-connection-guard") {
          return { generalValidationRequested: () => true };
        }

        if (
          name === "./skipper-validation-pool-manager"
        ) {
          return {
            getValidationPoolManager: () => manager
          };
        }

        if (name.startsWith(".")) {
          return load(
            path.resolve(
              path.dirname(absolute),
              name + ".ts"
            )
          );
        }

        return require(name);
      },
      moduleObject,
      moduleObject.exports
    );

    return moduleObject.exports;
  }

  const { createValidationDrizzle } =
    load("skipper-validation-drizzle.ts");

  return {
    db: createValidationDrizzle(),
    isolated: () => load("index.ts").withIsolatedDb,
    events,
    acquisitions: () => acquisitions,
    active: () => active,
    setCommitHook: hook => { onCommit = hook; },
    setQueryHook: hook => { onQuery = hook; }
  };
}

test("initialization does not acquire a connection", () => {
  const f = fixture();

  assert.equal(f.acquisitions(), 0);
  assert.deepEqual(f.events, []);
});

test("ordinary ORM queries use a bounded lease", async () => {
  const f = fixture();

  await f.db.execute(sql`select 1`);

  assert.deepEqual(f.events, [
    "acquire",
    "select 1",
    "release"
  ]);

  assert.equal(f.active(), 0);
});

test("transaction preserves one physical connection", async () => {
  const f = fixture();

  const result = await f.db.transaction(async tx => {
    await tx.execute(sql`select 1`);
    await tx.execute(sql`select 2`);

    return 42;
  });

  assert.equal(result, 42);
  assert.equal(f.acquisitions(), 1);

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "select 1",
    "select 2",
    "commit",
    "release"
  ]);
});

test("application session is revoked before commit", async () => {
  const f = fixture();

  let retained;
  let checked = false;

  f.setCommitHook(async () => {
    const before = f.events.length;

    await assert.rejects(
      retained.execute(sql`select 99`)
    );

    assert.equal(f.events.length, before);

    checked = true;
  });

  await f.db.transaction(async tx => {
    retained = tx;

    await tx.execute(sql`select 1`);
  });

  assert.equal(checked, true);
  assert.equal(f.events.includes("select 99"), false);
  assert.equal(f.active(), 0);
});

test("retained transaction cannot query after completion", async () => {
  const f = fixture();

  const retained = await f.db.transaction(
    async tx => tx
  );

  const before = f.events.length;

  await assert.rejects(
    retained.execute(sql`select 99`)
  );

  assert.equal(f.events.length, before);
});

test("application failure triggers rollback without commit", async () => {
  const f = fixture();

  const original = new Error("Synthetic failure.");

  await assert.rejects(
    f.db.transaction(async tx => {
      await tx.execute(sql`select 1`);

      throw original;
    }),
    error => error === original
  );

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "select 1",
    "rollback",
    "destroy"
  ]);
});

test("nested savepoint behavior remains compatible", async () => {
  const f = fixture();

  await f.db.transaction(async tx => {
    await tx.transaction(async nested => {
      await nested.execute(sql`select 1`);
    });
  });

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "savepoint sp1",
    "select 1",
    "release savepoint sp1",
    "commit",
    "release"
  ]);
});

test("nested references are revoked before outer commit", async () => {
  const f = fixture();

  let retained;
  let checked = false;

  f.setCommitHook(async () => {
    const before = f.events.length;

    await assert.rejects(
      retained.execute(sql`select 99`)
    );

    assert.equal(f.events.length, before);

    checked = true;
  });

  await f.db.transaction(async tx => {
    await tx.transaction(async nested => {
      retained = nested;

      await nested.execute(sql`select 1`);
    });
  });

  assert.equal(checked, true);
});

test("nested rollback preserves outer transaction", async () => {
  const f = fixture();

  await f.db.transaction(async tx => {
    await assert.rejects(
      tx.transaction(async nested => {
        await nested.execute(sql`select 1`);

        throw new Error("Nested failure.");
      }),
      /Nested failure/
    );

    await tx.execute(sql`select 2`);
  });

  assert.deepEqual(f.events, [
    "acquire",
    "begin",
    "savepoint sp1",
    "select 1",
    "rollback to savepoint sp1",
    "select 2",
    "commit",
    "release"
  ]);
});

test("native transaction configuration is preserved", async () => {
  const f = fixture();

  await f.db.transaction(
    async tx => {
      await tx.execute(sql`select 1`);
    },
    {
      isolationLevel: "read committed",
      accessMode: "read only"
    }
  );

  assert.ok(
    f.events.includes(
      "set transaction isolation level read committed"
    )
  );

  assert.ok(
    f.events.includes("start transaction read only")
  );

  assert.ok(f.events.includes("commit"));
});

test("unfinished application query prevents commit", async () => {
  const f = fixture();

  let finish;
  let started;

  const pending = new Promise(resolve => {
    finish = resolve;
  });

  const ready = new Promise(resolve => {
    started = resolve;
  });

  f.setQueryHook(async command => {
    if (command === "select 99") {
      started();

      await pending;
    }
  });

  let unfinished;

  try {
    await assert.rejects(
      f.db.transaction(async tx => {
        unfinished = tx.execute(sql`select 99`);

        unfinished.catch(() => {});

        await ready;
      }),
      /unfinished operations/
    );

    assert.equal(f.events.includes("commit"), false);
    assert.equal(f.events.includes("release"), false);
    assert.equal(f.events.includes("destroy"), true);
  } finally {
    finish();

    if (unfinished) {
      await assert.rejects(unfinished);
    }
  }
});

test("commit response failure does not retry transaction", async () => {
  const f = fixture();

  let attempts = 0;

  f.setCommitHook(async () => {
    throw new Error("Synthetic commit response failure.");
  });

  await assert.rejects(
    f.db.transaction(async tx => {
      attempts++;

      await tx.execute(sql`select 1`);
    })
  );

  assert.equal(attempts, 1);

  assert.equal(
    f.events.includes("rollback"),
    false
  );

  assert.equal(
    f.events.filter(x => x === "commit").length,
    1
  );

  assert.equal(f.events.includes("release"), false);
  assert.equal(f.events.includes("destroy"), true);
});

test("application session is revoked before rollback", async () => {
  const f = fixture();
  let retained;
  let checked = false;
  const original = new Error("Application failed.");

  f.setQueryHook(async command => {
    if (command !== "rollback") return;
    const before = f.events.length;
    await assert.rejects(retained.execute(sql`select 99`));
    assert.equal(f.events.length, before);
    checked = true;
  });

  await assert.rejects(f.db.transaction(async tx => {
    retained = tx;
    throw original;
  }), error => error === original);

  assert.equal(checked, true);
  assert.deepEqual(f.events, ["acquire", "begin", "rollback", "destroy"]);
});

test("failed callback with outstanding SQL discards rather than reusing its session", async () => {
  const f = fixture();
  let finish;
  let started;
  const pending = new Promise(resolve => { finish = resolve; });
  const ready = new Promise(resolve => { started = resolve; });
  let unfinished;

  f.setQueryHook(async command => {
    if (command === "select 99") {
      started();
      await pending;
    }
  });

  try {
    await assert.rejects(f.db.transaction(async tx => {
      unfinished = tx.execute(sql`select 99`);
      unfinished.catch(() => {});
      await ready;
      throw new Error("Application failed.");
    }), /unfinished operations/);

    assert.deepEqual(f.events, ["acquire", "begin", "select 99", "destroy"]);
  } finally {
    finish();
    if (unfinished) await assert.rejects(unfinished);
  }
});

test("isolated callback failure revokes and drains an in-flight transaction", async () => {
  const f = fixture();
  const isolated = f.isolated();
  let finish;
  let started;
  const pending = new Promise(resolve => { finish = resolve; });
  const ready = new Promise(resolve => { started = resolve; });
  const original = new Error("Outer callback failed.");
  let completed = false;
  let transaction;

  const result = isolated(async db => {
    transaction = db.transaction(async tx => {
      started();
      await pending;
      await tx.execute(sql`select 1`);
    });
    // The consumer deliberately abandons the transaction.
    await ready;
    throw original;
  });
  const checked = assert.rejects(result, error => error === original)
    .then(() => { completed = true; });

  try {
    await ready;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(completed, false);
  } finally {
    finish();
    await assert.rejects(transaction);
    await checked;
  }
  assert.equal(f.events.includes("commit"), false);
  assert.equal(f.active(), 0);
});
