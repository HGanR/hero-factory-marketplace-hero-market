"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const identityQuery =
  "SELECT DATABASE() AS db, CURRENT_USER() AS account";

const tlsQuery =
  "SHOW SESSION STATUS LIKE 'Ssl_cipher'";

const account =
  "3NgLFcqZxAxMK2Q.skipper_app@%";

const sanitized =
  /^Error: General validation connection unavailable\.$/;

function fixture(options = {}) {
  const events = [];

  const env = {
    VERCEL_ENV: "preview",
    SKIPPER_CAMPAIGN_VALIDATION_MODE: "true",
    DATABASE_URL:
      "mysql://3NgLFcqZxAxMK2Q.skipper_app:" +
      "synthetic-private-password@" +
      "gateway01.us-east-1.prod.aws.tidbcloud.com" +
      ":4000/skipper_validation",
    ...options.env
  };

  const connection = {
    on() {},

    async connect() {
      events.push("connect");

      if (options.connect)
        return options.connect();
    },

    async query(sql) {
      events.push(sql);

      if (options.query)
        return options.query(sql);

      if (sql === identityQuery) {
        return [[{
          db: "skipper_validation",
          account
        }], []];
      }

      if (sql === tlsQuery) {
        return [[{
          Variable_name: "Ssl_cipher",
          Value: "TLS_AES_128_GCM_SHA256"
        }], []];
      }

      throw new Error("Unexpected SQL");
    }
  };

  const driver = {
    createConnection(config) {
      events.push("create");

      assert.equal(config.database, "skipper_validation");
      assert.equal(config.ssl.rejectUnauthorized, true);
      assert.equal(config.ssl.verifyIdentity, true);
      assert.equal(config.multipleStatements, false);

      if (options.createError)
        throw new Error("synthetic-private-password");

      return {
        on() {},
        promise() {
          return connection;
        },
        destroy() {
          events.push("destroy");

          if (options.destroyError)
            throw new Error("synthetic-private-password");
        }
      };
    }
  };

  const cache = new Map();

  function load(name) {
    if (cache.has(name))
      return cache.get(name).exports;

    const source = fs.readFileSync(
      path.join(root, name + ".ts"),
      "utf8"
    );

    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    }).outputText;

    const mod = { exports: {} };

    cache.set(name, mod);

    new Function(
      "require",
      "module",
      "exports",
      "process",
      "AbortSignal",
      compiled
    )(
      dependency => {
        if (dependency === "server-only")
          return {};

        if (dependency === "mysql2")
          return driver;

        if (dependency.startsWith("./"))
          return load(dependency.slice(2));

        throw new Error(
          "Unexpected dependency: " + dependency
        );
      },
      mod,
      mod.exports,
      { env },
      {
        timeout(ms) {
          assert.equal(ms, 15000);

          return options.deadlineSignal ||
            AbortSignal.timeout(ms);
        },

        any(signals) {
          return AbortSignal.any(signals);
        }
      }
    );

    return mod.exports;
  }

  return {
    events,
    inspect: load(
      "skipper-general-validation-connection"
    ).inspectGeneralValidationConnection
  };
}

test("verified identity returned with fixed queries", async () => {
  const f = fixture();
  const result = await f.inspect();

  assert.equal(result.database, "skipper_validation");
  assert.equal(result.account, account);
  assert.equal(result.tlsVerified, true);
  assert.equal(Object.isFrozen(result), true);

  assert.deepEqual(f.events, [
    "create",
    "connect",
    identityQuery,
    tlsQuery,
    "destroy"
  ]);
});

for (const environment of [
  "production",
  "development",
  undefined
]) {
  test("rejects environment: " + environment, async () => {
    const f = fixture({
      env: { VERCEL_ENV: environment }
    });

    await assert.rejects(f.inspect(), sanitized);
    assert.deepEqual(f.events, []);
  });
}

test("disabled validation rejects before connection", async () => {
  const f = fixture({
    env: {
      SKIPPER_CAMPAIGN_VALIDATION_MODE: "false"
    }
  });

  await assert.rejects(f.inspect(), sanitized);
  assert.deepEqual(f.events, []);
});

test("missing URL rejects before connection", async () => {
  const f = fixture({
    env: { DATABASE_URL: undefined }
  });

  await assert.rejects(f.inspect(), sanitized);
  assert.deepEqual(f.events, []);
});

test("driver initialization errors sanitized", async () => {
  const f = fixture({ createError: true });

  await assert.rejects(f.inspect(), sanitized);
  assert.deepEqual(f.events, ["create"]);
});

test("authentication failure prevents SQL execution", async () => {
  const f = fixture({
    connect: async () => {
      throw new Error("synthetic-private-password");
    }
  });

  await assert.rejects(f.inspect(), sanitized);

  assert.deepEqual(f.events, [
    "create", "connect", "destroy"
  ]);
});

test("identity query failure prevents TLS query", async () => {
  const f = fixture({
    query: async () => {
      throw new Error("synthetic-private-password");
    }
  });

  await assert.rejects(f.inspect(), sanitized);

  assert.deepEqual(f.events, [
    "create", "connect", identityQuery, "destroy"
  ]);
});

test("incorrect database identity rejected", async () => {
  const f = fixture({
    query: async sql => sql === identityQuery
      ? [[{ db: "hero-market", account }], []]
      : [[{
          Variable_name: "Ssl_cipher",
          Value: "TLS_AES_128_GCM_SHA256"
        }], []]
  });

  await assert.rejects(f.inspect(), sanitized);
  assert.equal(f.events.at(-1), "destroy");
});

test("incorrect account rejected", async () => {
  const f = fixture({
    query: async sql => sql === identityQuery
      ? [[{
          db: "skipper_validation",
          account: "unexpected@%"
        }], []]
      : [[{
          Variable_name: "Ssl_cipher",
          Value: "TLS_AES_128_GCM_SHA256"
        }], []]
  });

  await assert.rejects(f.inspect(), sanitized);
  assert.equal(f.events.at(-1), "destroy");
});

test("unencrypted session rejected", async () => {
  const f = fixture({
    query: async sql => sql === identityQuery
      ? [[{ db: "skipper_validation", account }], []]
      : [[{
          Variable_name: "Ssl_cipher",
          Value: ""
        }], []]
  });

  await assert.rejects(f.inspect(), sanitized);
  assert.equal(f.events.at(-1), "destroy");
});

test("pre-aborted request opens no connection", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.inspect(controller.signal),
    sanitized
  );

  assert.deepEqual(f.events, []);
});

test("cancellation interrupts pending handshake", async () => {
  const controller = new AbortController();

  const f = fixture({
    connect: () => {
      queueMicrotask(() => controller.abort());
      return new Promise(() => {});
    }
  });

  await assert.rejects(
    f.inspect(controller.signal),
    sanitized
  );

  assert.equal(f.events.filter(e => e === "destroy").length, 1);
  assert.ok(!f.events.includes(identityQuery));
});

test("cancellation interrupts pending identity query", async () => {
  const controller = new AbortController();

  const f = fixture({
    query: () => {
      queueMicrotask(() => controller.abort());
      return new Promise(() => {});
    }
  });

  await assert.rejects(
    f.inspect(controller.signal),
    sanitized
  );

  assert.equal(f.events.filter(e => e === "destroy").length, 1);
  assert.ok(!f.events.includes(tlsQuery));
});

test("cancellation interrupts pending TLS query", async () => {
  const controller = new AbortController();

  const f = fixture({
    query: async sql => {
      if (sql === identityQuery)
        return [[{
          db: "skipper_validation",
          account
        }], []];

      queueMicrotask(() => controller.abort());

      return new Promise(() => {});
    }
  });

  await assert.rejects(
    f.inspect(controller.signal),
    sanitized
  );

  assert.equal(f.events.filter(e => e === "destroy").length, 1);
});

test("cleanup error cannot expose driver credentials", async () => {
  const f = fixture({
    destroyError: true,
    connect: async () => {
      throw new Error("synthetic-private-password");
    }
  });

  await assert.rejects(f.inspect(), sanitized);
  assert.equal(f.events.filter(e => e === "destroy").length, 1);
});

for (const stage of ["connect", "identity", "tls"]) {
  test("overall deadline interrupts " + stage, async () => {
    const deadline = new AbortController();

    const stall = () => {
      queueMicrotask(() => deadline.abort());
      return new Promise(() => {});
    };

    const f = fixture({
      deadlineSignal: deadline.signal,

      connect: async () => {
        if (stage === "connect")
          return stall();
      },

      query: async sql => {
        if (sql === identityQuery) {
          if (stage === "identity")
            return stall();

          return [[{
            db: "skipper_validation",
            account
          }], []];
        }

        if (sql === tlsQuery) {
          if (stage === "tls")
            return stall();

          return [[{
            Variable_name: "Ssl_cipher",
            Value: "TLS_AES_128_GCM_SHA256"
          }], []];
        }

        throw new Error("Unexpected SQL");
      }
    });

    await assert.rejects(f.inspect(), sanitized);

    assert.equal(
      f.events.filter(e => e === "destroy").length,
      1
    );

    if (stage === "connect")
      assert.ok(!f.events.includes(identityQuery));

    if (stage === "identity")
      assert.ok(!f.events.includes(tlsQuery));
  });
}
