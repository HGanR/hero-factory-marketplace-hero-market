
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");

function fixture(responses = [], env = {}) {
  const mod = { exports: {} };
  const calls = [];

  const source = fs.readFileSync(
    path.join(
      root,
      "src/lib/marketplace/skipper-public-rate-limit.ts"
    ),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    Buffer,
    URL,
    process: {
      env: {
        SKIPPER_PUBLIC_RATE_LIMIT_KEY: "ab".repeat(32),
        ...env
      }
    },
    require(name) {
      if (name === "server-only") return {};
      return require(name);
    }
  });

  const db = {
    async execute(sql, values = []) {
      calls.push({ sql, values });

      if (!responses.length) {
        throw new Error("Unexpected database operation");
      }

      const result = responses.shift();

      if (result instanceof Error) throw result;

      return [result];
    }
  };

  return { api: mod.exports, db, calls };
}

function counter(count) {
  return [
    [{ windowStart: 1800000000 }],
    { affectedRows: 1 },
    [{ requestCount: count }]
  ];
}

const ip = "192.0.2.10";

async function consume(f, policy = "registration", identity = ip) {
  return f.api.consumeSkipperPublicRateLimit(
    f.db, policy, identity
  );
}

test("first registration request is allowed", async () => {
  const f = fixture(counter(1));
  const result = await consume(f);

  assert.equal(result.allowed, true);
  assert.equal(result.limit, 5);
  assert.equal(result.remaining, 4);
});

test("fifth registration request is allowed", async () => {
  const f = fixture(counter(5));
  const result = await consume(f);

  assert.equal(result.allowed, true);
  assert.equal(result.remaining, 0);
});

test("sixth registration request is denied", async () => {
  const f = fixture(counter(6));
  const result = await consume(f);

  assert.equal(result.allowed, false);
  assert.equal(result.remaining, 0);
  assert.equal(result.retryAfter, 3600);
});

test("twentieth verification request is allowed", async () => {
  const f = fixture(counter(20));
  const result = await consume(f, "verification");

  assert.equal(result.allowed, true);
  assert.equal(result.limit, 20);
});

test("twenty-first verification request is denied", async () => {
  const f = fixture(counter(21));
  const result = await consume(f, "verification");

  assert.equal(result.allowed, false);
  assert.equal(result.retryAfter, 900);
});

test("global registration capacity is enforced", async () => {
  const f = fixture(counter(101));
  const result = await consume(f, "registrationGlobal");

  assert.equal(result.allowed, false);
  assert.equal(result.limit, 100);
});

test("global bucket cannot be changed by client identity", async () => {
  const a = fixture(counter(1));
  const b = fixture(counter(1));

  await consume(a, "registrationGlobal", ip);
  await consume(b, "registrationGlobal", "198.51.100.20");

  assert.equal(
    a.calls[1].values[0],
    b.calls[1].values[0]
  );
});

test("raw client IP is not persisted", async () => {
  const f = fixture(counter(1));
  await consume(f);

  assert.match(f.calls[1].values[0], /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(f.calls).includes(ip), false);
});

test("different client identities use different buckets", async () => {
  const a = fixture(counter(1));
  const b = fixture(counter(1));

  await consume(a);
  await consume(b, "registration", "198.51.100.20");

  assert.notEqual(
    a.calls[1].values[0],
    b.calls[1].values[0]
  );
});

test("registration and verification buckets are isolated", async () => {
  const a = fixture(counter(1));
  const b = fixture(counter(1));

  await consume(a);
  await consume(b, "verification");

  assert.notEqual(
    a.calls[1].values[0],
    b.calls[1].values[0]
  );
});

test("equivalent IPv6 representations share a bucket", async () => {
  const a = fixture(counter(1));
  const b = fixture(counter(1));

  await consume(a, "registration", "2001:db8::1");
  await consume(b, "registration", "2001:0db8:0:0:0:0:0:1");

  assert.equal(
    a.calls[1].values[0],
    b.calls[1].values[0]
  );
});

test("missing trusted identity fails closed", async () => {
  const f = fixture();

  await assert.rejects(
    () => consume(f, "registration", ""),
    /Trusted client identity unavailable/
  );

  assert.equal(f.calls.length, 0);
});

test("forwarded IP lists cannot be used as identities", async () => {
  const f = fixture();

  await assert.rejects(
    () => consume(f, "registration", ip + ", 198.51.100.20"),
    /Trusted client identity unavailable/
  );

  assert.equal(f.calls.length, 0);
});

test("missing HMAC key fails closed", async () => {
  const f = fixture([], {
    SKIPPER_PUBLIC_RATE_LIMIT_KEY: ""
  });

  await assert.rejects(
    () => consume(f),
    /Rate limit configuration unavailable/
  );

  assert.equal(f.calls.length, 0);
});

test("invalid policy fails before database access", async () => {
  const f = fixture();

  await assert.rejects(
    () => consume(f, "invalid"),
    /Invalid rate limit policy/
  );

  assert.equal(f.calls.length, 0);
});

test("database clock and locked counter are required", async () => {
  const f = fixture(counter(1));
  await consume(f);

  assert.match(f.calls[0].sql, /UNIX_TIMESTAMP/);
  assert.match(f.calls[1].sql, /ON DUPLICATE KEY UPDATE/);
  assert.match(f.calls[1].sql, /LEAST/);
  assert.match(f.calls[2].sql, /FOR UPDATE/);
});

test("invalid database clock fails closed", async () => {
  const f = fixture([[{ windowStart: -1 }]]);

  await assert.rejects(
    () => consume(f),
    /Invalid rate limit window/
  );

  assert.equal(f.calls.length, 1);
});

test("invalid persisted counter fails closed", async () => {
  const f = fixture(counter(999));

  await assert.rejects(
    () => consume(f),
    /Invalid rate limit counter/
  );
});

test("database failure propagates to transaction owner", async () => {
  const f = fixture([new Error("Storage unavailable")]);

  await assert.rejects(
    () => consume(f),
    /Storage unavailable/
  );
});

test("expired counter cleanup is bounded", async () => {
  const f = fixture([{ affectedRows: 1000 }]);

  const count =
    await f.api.cleanupSkipperPublicRateLimits(f.db);

  assert.equal(count, 1000);
  assert.match(f.calls[0].sql, /LIMIT 1000/);
  assert.match(f.calls[0].sql, /expiresAt <= UTC_TIMESTAMP/);
});

test("unconfirmed cleanup fails closed", async () => {
  const f = fixture([{}]);

  await assert.rejects(
    () => f.api.cleanupSkipperPublicRateLimits(f.db),
    /Rate limit cleanup unconfirmed/
  );
});
