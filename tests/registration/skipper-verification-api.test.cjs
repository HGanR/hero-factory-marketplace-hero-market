const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");
const token = "a".repeat(64);
const origin = "https://example.test";

function load(file, dependencies, globals = {}) {
  const source = fs.readFileSync(
    path.join(root, file), "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true
    }
  }).outputText;

  const mod = { exports: {} };

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    TextDecoder,
    setTimeout,
    clearTimeout,
    ...globals,
    require(name) {
      if (name === "server-only") return {};

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies, name
        )
      ) {
        return dependencies[name];
      }

      throw new Error("Unexpected dependency: " + name);
    }
  });

  return mod.exports;
}

function fixture(options = {}) {
  const calls = [];

  const connection = {
    async beginTransaction() {
      calls.push("begin");
    },

    async commit() {
      calls.push("commit");

      if (options.commitFailure) {
        throw new Error("Private commit detail");
      }
    },

    async rollback() {
      calls.push("rollback");
    },

    async end() {
      calls.push("end");
    }
  };

  const reader = load(
    "src/lib/marketplace/skipper-request-body.ts",
    {}
  );

  const route = load(
    "src/app/api/marketplace/" +
    "skipper-email-verification/route.ts",
    {
      "next/server": {
        NextResponse: {
          json: (body, init) =>
            Response.json(body, init)
        }
      },

      "mysql2/promise": {
        async createConnection() {
          calls.push("unverified-connect");

          throw new Error(
            "Unverified connection path prohibited."
          );
        }
      },

      "@/lib/db/verified-application-connection": {
        async createVerifiedApplicationConnection(url) {
          assert.equal(url, "fixture-only");

          calls.push("connect");

          return connection;
        }
      },

      "@/lib/marketplace/skipper-request-body":
        reader,

      "@/lib/marketplace/skipper-public-request-guard": {
        async enforceSkipperPublicRequestLimit(
          conn, request, operation
        ) {
          calls.push("rate-limit");

          assert.equal(conn, connection);
          assert.equal(operation, "verification");

          if (options.rateFailure) {
            throw new Error("Private counter detail");
          }

          return {
            allowed: options.allowed !== false,
            retryAfter: 120
          };
        }
      },

      "@/lib/marketplace/skipper-email-verification-store": {
        async redeemSkipperEmailVerification(
          conn, suppliedToken
        ) {
          calls.push("redeem");

          assert.equal(conn, connection);
          assert.equal(suppliedToken, token);

          if (options.onRedeem) {
            options.onRedeem();
          }

          if (options.redeemFailure) {
            throw new Error("Private redemption detail");
          }

          return options.verified !== false;
        }
      }
    },
    {
      process: {
        env: {
          DATABASE_URL: "fixture-only",
          SKIPPER_EMAIL_VERIFICATION_ENABLED:
            options.enabled === false
              ? "false"
              : "true"
        }
      }
    }
  );

  async function run(
    body = { token },
    config = {}
  ) {
    const headers = new Headers({
      origin,
      "content-type": "application/json",
      ...config.headers
    });

    if (config.noOrigin) {
      headers.delete("origin");
    }

    const req = new Request(
      origin + "/api/marketplace/skipper-email-verification",
      {
        method: "POST",
        headers,
        body: config.noBody
          ? undefined
          : config.raw
            ? body
            : JSON.stringify(body),
        signal: config.signal,
        duplex: "half"
      }
    );

    return route.POST({
      body: req.body,
      signal: req.signal,
      headers: req.headers,
      nextUrl: new URL(req.url)
    });
  }

  return { calls, run, route };
}

test("GET never consumes verification credentials", async () => {
  const f = fixture();

  const response = await f.route.GET();

  assert.equal(response.status, 200);
  assert.equal(
    (await response.json()).confirmationRequired,
    true
  );

  assert.deepEqual(f.calls, []);
});

test("disabled verification prevents storage access", async () => {
  const f = fixture({ enabled: false });

  assert.equal((await f.run()).status, 503);
  assert.deepEqual(f.calls, []);
});

test("cross-origin verification is rejected", async () => {
  const f = fixture();

  const response = await f.run({ token }, {
    headers: {
      origin: "https://untrusted.example"
    }
  });

  assert.equal(response.status, 403);
  assert.deepEqual(f.calls, []);
});

test("missing origin is rejected", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({ token }, {
      noOrigin: true
    })).status,
    403
  );

  assert.deepEqual(f.calls, []);
});

test("non-JSON content types are rejected", async () => {
  for (const contentType of [
    "text/plain",
    "application/json-invalid"
  ]) {
    const f = fixture();

    const response = await f.run({ token }, {
      headers: {
        "content-type": contentType
      }
    });

    assert.equal(response.status, 415);
    assert.deepEqual(f.calls, []);
  }
});

test("missing body is rejected before storage", async () => {
  const f = fixture();

  assert.equal(
    (await f.run({ token }, {
      noBody: true
    })).status,
    400
  );

  assert.deepEqual(f.calls, []);
});

test("malformed JSON is rejected before storage", async () => {
  const f = fixture();

  assert.equal(
    (await f.run("{invalid", {
      raw: true
    })).status,
    400
  );

  assert.deepEqual(f.calls, []);
});

test("malformed UTF-8 is rejected before storage", async () => {
  const f = fixture();

  const response = await f.run(
    new Uint8Array([0xff, 0xfe]),
    { raw: true }
  );

  assert.equal(response.status, 400);
  assert.deepEqual(f.calls, []);
});

test("oversized verification body is rejected", async () => {
  const f = fixture();

  const response = await f.run(
    "a".repeat(1025),
    { raw: true }
  );

  assert.equal(response.status, 413);
  assert.deepEqual(f.calls, []);
});

test("malformed token schemas cannot reach storage", async () => {
  for (const body of [
    null,
    [],
    {},
    { token: true },
    { token: token.slice(1) },
    { token: token.toUpperCase() },
    { token: token + "\n" },
    { token, memberId: 1 },
    { token, approved: true }
  ]) {
    const f = fixture();

    assert.equal(
      (await f.run(body)).status,
      400
    );

    assert.deepEqual(f.calls, []);
  }
});

test("stalled verification request expires", {
  timeout: 10000
}, async () => {
  const f = fixture();

  const response = await f.run(
    new ReadableStream({}),
    { raw: true }
  );

  assert.equal(response.status, 408);
  assert.deepEqual(f.calls, []);
});

test("interrupted verification stream cannot reach storage", {
  timeout: 3000
}, async () => {
  const f = fixture();
  const controller = new AbortController();

  const pending = f.run(
    new ReadableStream({}),
    {
      raw: true,
      signal: controller.signal
    }
  );

  setTimeout(() => controller.abort(), 25);

  assert.equal((await pending).status, 400);
  assert.deepEqual(f.calls, []);
});

test("rate limit denial prevents redemption", async () => {
  const f = fixture({ allowed: false });

  const response = await f.run();

  assert.equal(response.status, 429);
  assert.equal(
    response.headers.get("retry-after"),
    "120"
  );

  assert.deepEqual(f.calls, [
    "connect",
    "rate-limit",
    "end"
  ]);
});

test("valid verification commits one redemption", async () => {
  const f = fixture();

  const response = await f.run();

  assert.equal(response.status, 200);
  assert.equal(
    (await response.json()).verified,
    true
  );

  assert.deepEqual(f.calls, [
    "connect",
    "rate-limit",
    "begin",
    "redeem",
    "commit",
    "end"
  ]);
});

test("invalid credential rolls back without enrollment commit", async () => {
  const f = fixture({ verified: false });

  assert.equal((await f.run()).status, 400);

  assert.deepEqual(f.calls, [
    "connect",
    "rate-limit",
    "begin",
    "redeem",
    "rollback",
    "end"
  ]);
});

test("rate limit storage failure prevents redemption", async () => {
  const f = fixture({ rateFailure: true });

  const response = await f.run();

  assert.equal(response.status, 503);

  assert.equal(
    (await response.text()).includes("Private"),
    false
  );

  assert.equal(f.calls.includes("redeem"), false);
  assert.equal(f.calls.includes("commit"), false);
});

test("redemption failure rolls back and conceals details", async () => {
  const f = fixture({ redeemFailure: true });

  const response = await f.run();

  assert.equal(response.status, 503);

  assert.equal(
    (await response.text()).includes("Private"),
    false
  );

  assert.deepEqual(f.calls, [
    "connect",
    "rate-limit",
    "begin",
    "redeem",
    "rollback",
    "end"
  ]);
});

test("cancellation after redemption prevents commit", async () => {
  const controller = new AbortController();

  const f = fixture({
    onRedeem() {
      controller.abort();
    }
  });

  const response = await f.run(
    { token },
    { signal: controller.signal }
  );

  assert.equal(response.status, 503);

  assert.deepEqual(f.calls, [
    "connect",
    "rate-limit",
    "begin",
    "redeem",
    "rollback",
    "end"
  ]);
});

test("unconfirmed commit never reports verification success", async () => {
  const f = fixture({ commitFailure: true });

  const response = await f.run();

  assert.equal(response.status, 503);

  assert.equal(
    (await response.json()).verified,
    undefined
  );

  assert.equal(
    f.calls.filter(x => x === "redeem").length,
    1
  );
});

test("verification responses preserve privacy headers", async () => {
  for (const options of [
    {},
    { enabled: false },
    { allowed: false },
    { verified: false },
    { redeemFailure: true }
  ]) {
    const f = fixture(options);
    const response = await f.run();

    assert.equal(
      response.headers.get("cache-control"),
      "private, no-store"
    );

    assert.equal(
      response.headers.get("referrer-policy"),
      "no-referrer"
    );

    assert.equal(
      response.headers.get("x-content-type-options"),
      "nosniff"
    );
  }
});
