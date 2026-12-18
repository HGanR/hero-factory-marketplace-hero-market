
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");
const cache = {};
const testEnv = {};

function load(file) {
  if (cache[file]) return cache[file];

  const mod = { exports: {} };
  const source = fs.readFileSync(
    path.join(root, file), "utf8"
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
    Date,
    process: { env: testEnv },
    require: id => id.startsWith("@/")
      ? load("src/" + id.slice(2) + ".ts")
      : id.startsWith(".")
        ? load(path.posix.normalize(path.posix.join(path.posix.dirname(file), id)) + ".ts")
        : require(id)
  });

  cache[file] = mod.exports;
  return mod.exports;
}

const {
  issueSkipperEmailVerification,
  redeemSkipperEmailVerification
} = load(
  "src/lib/marketplace/skipper-email-verification-store.ts"
);

const {
  hashSkipperVerificationToken
} = load(
  "src/lib/marketplace/skipper-email-verification.ts"
);

const token = "a".repeat(64);

function fixture(options = {}) {
  const calls = [];

  const db = {
    async execute(sql, values) {
      calls.push({ sql, values });

      if (sql.includes(
        "INSERT INTO skipper_email_verifications"
      )) {
        return [{
          affectedRows: options.issueDenied ? 0 : 1
        }];
      }

      if (sql.trimStart().startsWith("SELECT v.memberId")) {
        return [
          options.ineligible ? [] : [{ memberId: 7 }]
        ];
      }

      if (sql.includes(
        "UPDATE skipper_email_verifications"
      )) {
        return [{
          affectedRows: options.claimDenied ? 0 : 1
        }];
      }

      if (sql.includes(
        "INSERT INTO skipper_autonomous_correspondence_enrollments"
      )) {
        if (options.failEnrollment) {
          throw new Error("Injected enrollment failure");
        }

        return [{
          affectedRows: options.enrollmentDenied ? 0 : 1
        }];
      }

      if (sql.includes("INSERT INTO skipper_registration_outreach_queue")) {
        if (options.failQueue) throw new Error("Injected queue failure");
        return [{ affectedRows: 1 }];
      }

      throw new Error("Unexpected SQL");
    }
  };

  return { db, calls };
}

test("issuance stores hash rather than raw token", async () => {
  const f = fixture();

  const result = await issueSkipperEmailVerification(
    f.db, 7, "member@example.test"
  );

  assert.match(result.token, /^[a-f0-9]{64}$/);

  assert.equal(
    f.calls[0].values[0],
    hashSkipperVerificationToken(result.token)
  );

  assert.ok(
    !f.calls[0].values.includes(result.token)
  );
});

test("invalid member cannot issue credentials", async () => {
  const f = fixture();

  await assert.rejects(() =>
    issueSkipperEmailVerification(
      f.db, 0, "member@example.test"
    )
  );

  assert.equal(f.calls.length, 0);
});

test("invalid recipient cannot issue credentials", async () => {
  const f = fixture();

  await assert.rejects(() =>
    issueSkipperEmailVerification(
      f.db, 7, "invalid-address"
    )
  );

  assert.equal(f.calls.length, 0);
});

test("issuance requires eligible recorded consent", async () => {
  const f = fixture({ issueDenied: true });

  await assert.rejects(() =>
    issueSkipperEmailVerification(
      f.db, 7, "member@example.test"
    )
  );
});

test("malformed token performs no database operation", async () => {
  const f = fixture();

  assert.equal(
    await redeemSkipperEmailVerification(
      f.db, "invalid"
    ),
    false
  );

  assert.equal(f.calls.length, 0);
});

test("ineligible token cannot create enrollment", async () => {
  const f = fixture({ ineligible: true });

  assert.equal(
    await redeemSkipperEmailVerification(f.db, token),
    false
  );

  assert.equal(f.calls.length, 1);
});

test("redemption uses locked eligibility checks", async () => {
  const f = fixture();

  assert.equal(
    await redeemSkipperEmailVerification(f.db, token),
    true
  );

  const sql = f.calls[0].sql;

  assert.match(sql, /FOR UPDATE/);
  assert.match(sql, /v\.consumedAt IS NULL/);
  assert.match(sql, /v\.revokedAt IS NULL/);
  assert.match(sql, /v\.expiresAt > UTC_TIMESTAMP/);
  assert.match(sql, /p\.suppressedAt IS NULL/);
  assert.match(sql, /LOWER\(TRIM\(m\.email\)\)/);

  assert.equal(
    f.calls[0].values[0],
    hashSkipperVerificationToken(token)
  );
});

test("failed atomic claim prevents enrollment", async () => {
  const f = fixture({ claimDenied: true });

  assert.equal(
    await redeemSkipperEmailVerification(f.db, token),
    false
  );

  assert.equal(f.calls.length, 2);
});

test("successful claim creates one enrollment", async () => {
  const f = fixture();

  assert.equal(
    await redeemSkipperEmailVerification(f.db, token),
    true
  );

  assert.equal(f.calls.length, 3);

  assert.match(
    f.calls[2].sql,
    /INSERT INTO skipper_autonomous_correspondence_enrollments/
  );
});

test("enrollment failure propagates for caller rollback", async () => {
  const f = fixture({ failEnrollment: true });

  await assert.rejects(
    () => redeemSkipperEmailVerification(f.db, token),
    /Injected enrollment failure/
  );
});

test("unconfirmed enrollment fails closed", async () => {
  const f = fixture({ enrollmentDenied: true });

  await assert.rejects(
    () => redeemSkipperEmailVerification(f.db, token),
    /Verified enrollment failed/
  );
});

test("verified enrollment queues outreach only when explicitly enabled", async () => {
  testEnv.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED = "true";
  try {
    const f = fixture();
    assert.equal(await redeemSkipperEmailVerification(f.db, token), true);
    assert.equal(f.calls.length, 4);
    assert.match(f.calls[3].sql, /INSERT INTO skipper_registration_outreach_queue/);
    assert.match(f.calls[3].sql, /INTERVAL 5 MINUTE/);
    assert.match(f.calls[3].sql, /ON DUPLICATE KEY UPDATE memberId = memberId/);
    assert.deepEqual(Array.from(f.calls[3].values), [7]);
    const blocked = fixture({ ineligible: true });
    assert.equal(await redeemSkipperEmailVerification(blocked.db, token), false);
    assert.equal(blocked.calls.length, 1);
    const denied = fixture({ enrollmentDenied: true });
    await assert.rejects(() => redeemSkipperEmailVerification(denied.db, token), /Verified enrollment failed/);
    assert.equal(denied.calls.length, 3);
    const failed = fixture({ failQueue: true });
    await assert.rejects(() => redeemSkipperEmailVerification(failed.db, token), /Injected queue failure/);
  } finally {
    delete testEnv.SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED;
  }
});
