
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");

function fixture(name, responses = [], overrides = {}) {
  const mod = { exports: {} };
  const calls = [];

  const source = fs.readFileSync(
    path.join(
      root,
      "src/lib/marketplace",
      name + ".ts"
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

    require(name) {
      if (name === "server-only") return {};
      return require(name);
    },

    process: {
      env: {
        SKIPPER_EMAIL_VERIFICATION_ENABLED: "true",
        SKIPPER_VERIFICATION_DELIVERY_ENABLED: "true",
        ...overrides
      }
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

const claims =
  "skipper-verification-delivery-claims";

const recovery =
  "skipper-verification-recovery";

const claimId =
  "12345678-1234-4123-8123-123456789abc";

test("disabled delivery prevents database access", async () => {
  const f = fixture(claims, [], {
    SKIPPER_VERIFICATION_DELIVERY_ENABLED: "false"
  });

  assert.equal(
    (await f.api.listDueSkipperVerifications(f.db)).length,
    0
  );

  assert.equal(
    await f.api.claimSkipperVerification(f.db, 7),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("candidate selection is bounded and consent restricted", async () => {
  const f = fixture(claims, [
    [{ memberId: 7 }, { memberId: 8 }]
  ]);

  const result =
    await f.api.listDueSkipperVerifications(f.db);

  assert.deepEqual(Array.from(result), [7, 8]);

  const sql = f.calls[0].sql;

  assert.match(sql, /LIMIT 10/);
  assert.match(sql, /q.status = 'queued'/);
  assert.match(sql, /p.suppressedAt IS NULL/);
  assert.match(sql, /v.revokedAt IS NULL/);
  assert.match(sql, /v.consumedAt IS NULL/);
  assert.match(sql, /p.consentRecordedAt <= v.createdAt/);
});

test("invalid member cannot acquire delivery ownership", async () => {
  const f = fixture(claims);

  assert.equal(
    await f.api.claimSkipperVerification(f.db, 0),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("claim requires atomic queued-to-processing transition", async () => {
  const f = fixture(claims, [{ affectedRows: 1 }]);

  const result =
    await f.api.claimSkipperVerification(f.db, 7);

  assert.match(
    result,
    /^[a-f0-9-]{36}$/
  );

  assert.match(
    f.calls[0].sql,
    /SET q.status = 'processing'/
  );

  assert.match(
    f.calls[0].sql,
    /q.status = 'queued'/
  );

  assert.match(
    f.calls[0].sql,
    /q.claimId IS NULL/
  );

  assert.equal(f.calls[0].values[1], 7);
});

test("unsuccessful atomic claim grants no ownership", async () => {
  const f = fixture(claims, [{ affectedRows: 0 }]);

  assert.equal(
    await f.api.claimSkipperVerification(f.db, 7),
    null
  );
});

test("malformed claim cannot load credentials", async () => {
  const f = fixture(claims);

  assert.equal(
    await f.api.loadOwnedSkipperVerification(
      f.db, 7, "invalid"
    ),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("credential loading requires current ownership", async () => {
  const f = fixture(claims, [[{
    recipientEmail: "member@example.test",
    encryptedToken: "synthetic-envelope",
    tokenHash: "ab".repeat(32)
  }]]);

  const result =
    await f.api.loadOwnedSkipperVerification(
      f.db, 7, claimId
    );

  assert.equal(result.memberId, 7);
  assert.equal(result.claimId, claimId);

  const sql = f.calls[0].sql;

  assert.match(sql, /q.claimId = \?/);
  assert.match(sql, /q.status = 'processing'/);
  assert.match(sql, /p.suppressedAt IS NULL/);
  assert.match(sql, /v.expiresAt > UTC_TIMESTAMP/);
});

test("lost ownership returns no credential", async () => {
  const f = fixture(claims, [[]]);

  assert.equal(
    await f.api.loadOwnedSkipperVerification(
      f.db, 7, claimId
    ),
    null
  );
});

test("finalization requires claim and clears credential", async () => {
  const f = fixture(claims, [{ affectedRows: 1 }]);

  assert.equal(
    await f.api.finalizeSkipperVerification(
      f.db, 7, claimId, "message123", "thread123"
    ),
    true
  );

  assert.match(f.calls[0].sql, /status = 'sent'/);
  assert.match(f.calls[0].sql, /encryptedToken = NULL/);
  assert.match(f.calls[0].sql, /claimId = \?/);
  assert.match(f.calls[0].sql, /status = 'processing'/);
});

test("invalid provider identifiers cannot finalize", async () => {
  const f = fixture(claims);

  assert.equal(
    await f.api.finalizeSkipperVerification(
      f.db, 7, claimId, "invalid id", "thread123"
    ),
    false
  );

  assert.equal(f.calls.length, 0);
});

test("lost finalization ownership fails closed", async () => {
  const f = fixture(claims, [{ affectedRows: 0 }]);

  assert.equal(
    await f.api.finalizeSkipperVerification(
      f.db, 7, claimId, "message123", "thread123"
    ),
    false
  );
});

test("ambiguous delivery enters review without requeue", async () => {
  const f = fixture(claims, [{ affectedRows: 1 }]);

  assert.equal(
    await f.api.reviewSkipperVerification(
      f.db, 7, claimId
    ),
    true
  );

  assert.match(f.calls[0].sql, /status = 'review'/);
  assert.match(f.calls[0].sql, /encryptedToken = NULL/);
  assert.doesNotMatch(f.calls[0].sql, /status = 'queued'/);
});

test("recovery reports each maintenance outcome", async () => {
  const f = fixture(recovery, [
    { affectedRows: 2 },
    { affectedRows: 3 },
    { affectedRows: 4 },
    { affectedRows: 5 }
  ]);

  const result =
    await f.api.recoverSkipperVerificationDelivery(f.db);

  assert.equal(result.review, 2);
  assert.equal(result.expired, 3);
  assert.equal(result.cancelled, 4);
  assert.equal(result.credentialsCleared, 5);
});

test("stale processing records enter review only", async () => {
  const f = fixture(recovery, [
    { affectedRows: 1 },
    { affectedRows: 0 },
    { affectedRows: 0 },
    { affectedRows: 0 }
  ]);

  await f.api.recoverSkipperVerificationDelivery(f.db);

  const sql = f.calls[0].sql;

  assert.match(sql, /status = 'review'/);
  assert.match(sql, /INTERVAL 15 MINUTE/);
  assert.match(sql, /status = 'processing'/);
  assert.match(sql, /encryptedToken = NULL/);

  for (const call of f.calls) {
    assert.doesNotMatch(
      call.sql,
      /SET\s+(?:q\.)?status\s*=\s*'queued'/i
    );
  }
});

test("expired queued credentials are cleared", async () => {
  const f = fixture(recovery, [
    { affectedRows: 0 },
    { affectedRows: 1 },
    { affectedRows: 0 },
    { affectedRows: 0 }
  ]);

  await f.api.recoverSkipperVerificationDelivery(f.db);

  assert.match(f.calls[1].sql, /status = 'expired'/);
  assert.match(f.calls[1].sql, /encryptedToken = NULL/);
  assert.match(
    f.calls[1].sql,
    /expiresAt <= UTC_TIMESTAMP/
  );
});

test("revoked consent and changed identity cancel delivery", async () => {
  const f = fixture(recovery, [
    { affectedRows: 0 },
    { affectedRows: 0 },
    { affectedRows: 1 },
    { affectedRows: 0 }
  ]);

  await f.api.recoverSkipperVerificationDelivery(f.db);

  const sql = f.calls[2].sql;

  assert.match(sql, /status = 'cancelled'/);
  assert.match(sql, /p.suppressedAt IS NOT NULL/);
  assert.match(sql, /v.revokedAt IS NOT NULL/);
  assert.match(sql, /BINARY LOWER\(TRIM\(m.email\)\)/);
});

test("cancelled recovery performs no database operations", async () => {
  const f = fixture(recovery);
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(() =>
    f.api.recoverSkipperVerificationDelivery(
      f.db, controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
});

test("invalid maintenance result stops recovery", async () => {
  const f = fixture(recovery, [{}]);

  await assert.rejects(
    () => f.api.recoverSkipperVerificationDelivery(f.db),
    /Recovery result unavailable/
  );

  assert.equal(f.calls.length, 1);
});
