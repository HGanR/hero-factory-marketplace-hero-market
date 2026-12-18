
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function fixture(options = {}) {
  const calls = [];
  const responses = [...(options.responses || [])];
  const mod = { exports: {} };

  const source = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../src/lib/marketplace/skipper-public-request-guard.ts"
    ),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  const db = {
    async beginTransaction() {
      calls.push("begin");
    },
    async commit() {
      calls.push("commit");
      if (options.failCommit) {
        throw new Error("Commit failed");
      }
    },
    async rollback() {
      calls.push("rollback");
    }
  };

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    process: {
      env: {
        VERCEL: options.vercel ?? "1"
      }
    },
    require(name) {
      if (name === "server-only") return {};

      if (name === "./skipper-public-rate-limit") {
        return {
          async consumeSkipperPublicRateLimit(
            connection, policy, identity
          ) {
            assert.equal(connection, db);
            calls.push([policy, identity]);

            if (!responses.length) {
              throw new Error("Unexpected counter request");
            }

            const result = responses.shift();

            if (result instanceof Error) throw result;

            return result;
          }
        };
      }

      return require(name);
    }
  });

  const request = new Request(
    "https://troothhurtz.app/api/marketplace/register",
    {
      headers: options.headers ?? {
        "x-vercel-forwarded-for": "192.0.2.10"
      }
    }
  );

  return {
    calls,
    run(operation = "registration") {
      return mod.exports.enforceSkipperPublicRequestLimit(
        db, request, operation
      );
    }
  };
}

const allowed = {
  allowed: true,
  remaining: 4,
  retryAfter: 3600
};

const denied = {
  allowed: false,
  remaining: 0,
  retryAfter: 3600
};

test("registration commits both rate limit counters", async () => {
  const f = fixture({
    responses: [allowed, allowed]
  });

  assert.equal((await f.run()).allowed, true);

  assert.deepEqual(f.calls, [
    "begin",
    ["registration", "192.0.2.10"],
    ["registrationGlobal", "global"],
    "commit"
  ]);
});

test("local denial commits without consuming global capacity", async () => {
  const f = fixture({
    responses: [denied]
  });

  assert.equal((await f.run()).allowed, false);

  assert.deepEqual(f.calls, [
    "begin",
    ["registration", "192.0.2.10"],
    "commit"
  ]);
});

test("global denial persists both counters", async () => {
  const f = fixture({
    responses: [allowed, denied]
  });

  assert.equal((await f.run()).allowed, false);

  assert.deepEqual(f.calls, [
    "begin",
    ["registration", "192.0.2.10"],
    ["registrationGlobal", "global"],
    "commit"
  ]);
});

test("verification uses its independent counter", async () => {
  const f = fixture({
    responses: [allowed]
  });

  assert.equal(
    (await f.run("verification")).allowed,
    true
  );

  assert.deepEqual(f.calls, [
    "begin",
    ["verification", "192.0.2.10"],
    "commit"
  ]);
});

test("denied verification commits its counter", async () => {
  const f = fixture({
    responses: [denied]
  });

  assert.equal(
    (await f.run("verification")).allowed,
    false
  );

  assert.equal(f.calls.at(-1), "commit");
});

test("missing Vercel environment fails closed", async () => {
  const f = fixture({ vercel: "0" });

  await assert.rejects(
    () => f.run(),
    /Trusted request environment unavailable/
  );

  assert.equal(f.calls.length, 0);
});

test("missing trusted client header fails closed", async () => {
  const f = fixture({ headers: {} });

  await assert.rejects(
    () => f.run(),
    /Trusted client identity unavailable/
  );

  assert.equal(f.calls.length, 0);
});

test("ordinary forwarded headers are not trusted", async () => {
  const f = fixture({
    headers: {
      "x-forwarded-for": "192.0.2.10",
      "x-real-ip": "192.0.2.10"
    }
  });

  await assert.rejects(
    () => f.run(),
    /Trusted client identity unavailable/
  );

  assert.equal(f.calls.length, 0);
});

test("multiple forwarded identities are rejected", async () => {
  const f = fixture({
    headers: {
      "x-vercel-forwarded-for":
        "192.0.2.10, 198.51.100.20"
    }
  });

  await assert.rejects(
    () => f.run(),
    /Trusted client identity unavailable/
  );

  assert.equal(f.calls.length, 0);
});

test("invalid operation cannot start a transaction", async () => {
  const f = fixture();

  await assert.rejects(
    () => f.run("invalid"),
    /Invalid public operation/
  );

  assert.equal(f.calls.length, 0);
});

test("counter failure rolls back and stops execution", async () => {
  const f = fixture({
    responses: [new Error("Storage unavailable")]
  });

  await assert.rejects(
    () => f.run(),
    /Storage unavailable/
  );

  assert.equal(f.calls.at(-1), "rollback");
  assert.equal(f.calls.includes("commit"), false);
});

test("global counter failure prevents registration", async () => {
  const f = fixture({
    responses: [
      allowed,
      new Error("Global storage unavailable")
    ]
  });

  await assert.rejects(
    () => f.run(),
    /Global storage unavailable/
  );

  assert.equal(f.calls.at(-1), "rollback");
});

test("unconfirmed commit prevents further execution", async () => {
  const f = fixture({
    responses: [allowed, allowed],
    failCommit: true
  });

  await assert.rejects(
    () => f.run(),
    /Commit failed/
  );

  assert.equal(f.calls.at(-1), "rollback");
});
