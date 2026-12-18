
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");

function fixture(key = "ab".repeat(32)) {
  const mod = { exports: {} };

  const source = fs.readFileSync(
    path.join(
      root,
      "src/lib/marketplace/skipper-verification-outbox.ts"
    ),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  const env = {
    SKIPPER_VERIFICATION_OUTBOX_KEY: key
  };

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    require,
    Buffer,
    process: { env }
  });

  return { ...mod.exports, env };
}

const token = "a1".repeat(32);
const email = "member@example.test";
const memberId = 7;

test("encrypted credential round trips correctly", () => {
  const f = fixture();

  const encrypted =
    f.encryptSkipperVerificationCredential(
      token, memberId, email
    );

  assert.equal(
    f.decryptSkipperVerificationCredential(
      encrypted, memberId, email
    ),
    token
  );
});

test("encrypted envelope excludes plaintext token", () => {
  const f = fixture();

  const encrypted =
    f.encryptSkipperVerificationCredential(
      token, memberId, email
    );

  assert.ok(!encrypted.includes(token));
  assert.match(encrypted, /^v1\./);
});

test("independent encryption uses unique nonces", () => {
  const f = fixture();

  const a = f.encryptSkipperVerificationCredential(
    token, memberId, email
  );

  const b = f.encryptSkipperVerificationCredential(
    token, memberId, email
  );

  assert.notEqual(a, b);
  assert.notEqual(a.split(".")[1], b.split(".")[1]);
});

test("credential cannot be transferred to another member", () => {
  const f = fixture();

  const encrypted =
    f.encryptSkipperVerificationCredential(
      token, memberId, email
    );

  assert.throws(() =>
    f.decryptSkipperVerificationCredential(
      encrypted, 8, email
    )
  );
});

test("credential cannot be transferred to another email", () => {
  const f = fixture();

  const encrypted =
    f.encryptSkipperVerificationCredential(
      token, memberId, email
    );

  assert.throws(() =>
    f.decryptSkipperVerificationCredential(
      encrypted, memberId, "other@example.test"
    )
  );
});

test("modified ciphertext is rejected", () => {
  const f = fixture();

  const parts =
    f.encryptSkipperVerificationCredential(
      token, memberId, email
    ).split(".");

  parts[3] =
    (parts[3][0] === "a" ? "b" : "a") +
    parts[3].slice(1);

  assert.throws(() =>
    f.decryptSkipperVerificationCredential(
      parts.join("."), memberId, email
    )
  );
});

test("modified authentication tag is rejected", () => {
  const f = fixture();

  const parts =
    f.encryptSkipperVerificationCredential(
      token, memberId, email
    ).split(".");

  parts[2] =
    (parts[2][0] === "a" ? "b" : "a") +
    parts[2].slice(1);

  assert.throws(() =>
    f.decryptSkipperVerificationCredential(
      parts.join("."), memberId, email
    )
  );
});

test("incorrect encryption key cannot decrypt credential", () => {
  const f = fixture();

  const encrypted =
    f.encryptSkipperVerificationCredential(
      token, memberId, email
    );

  f.env.SKIPPER_VERIFICATION_OUTBOX_KEY =
    "cd".repeat(32);

  assert.throws(() =>
    f.decryptSkipperVerificationCredential(
      encrypted, memberId, email
    )
  );
});

test("missing or malformed encryption key fails closed", () => {
  for (const key of ["", "invalid", "ab".repeat(16)]) {
    const f = fixture(key);

    assert.throws(() =>
      f.encryptSkipperVerificationCredential(
        token, memberId, email
      )
    );
  }
});

test("invalid credential is rejected", () => {
  const f = fixture();

  assert.throws(() =>
    f.encryptSkipperVerificationCredential(
      "invalid", memberId, email
    )
  );
});

test("invalid member identity is rejected", () => {
  const f = fixture();

  assert.throws(() =>
    f.encryptSkipperVerificationCredential(
      token, 0, email
    )
  );
});

test("recipient header injection is rejected", () => {
  const f = fixture();

  assert.throws(() =>
    f.encryptSkipperVerificationCredential(
      token, memberId,
      "member@example.test\r\nBcc: other@example.test"
    )
  );
});

test("outbox persists encrypted credential only", async () => {
  const f = fixture();
  const calls = [];

  const db = {
    async execute(sql, values) {
      calls.push({ sql, values });
      return [{ affectedRows: 1 }];
    }
  };

  await f.enqueueSkipperVerification(
    db, memberId, email, token
  );

  assert.equal(calls.length, 1);
  assert.ok(!calls[0].values.includes(token));

  assert.equal(
    f.decryptSkipperVerificationCredential(
      calls[0].values[0], memberId, email
    ),
    token
  );

  assert.match(calls[0].sql, /consumedAt IS NULL/);
  assert.match(calls[0].sql, /revokedAt IS NULL/);
  assert.match(calls[0].sql, /expiresAt > UTC_TIMESTAMP/);
});

test("unconfirmed outbox insertion fails closed", async () => {
  const f = fixture();

  const db = {
    async execute() {
      return [{ affectedRows: 0 }];
    }
  };

  await assert.rejects(() =>
    f.enqueueSkipperVerification(
      db, memberId, email, token
    )
  );
});

test("database failure propagates for transaction rollback", async () => {
  const f = fixture();

  const db = {
    async execute() {
      throw new Error("Injected storage failure");
    }
  };

  await assert.rejects(
    () => f.enqueueSkipperVerification(
      db, memberId, email, token
    ),
    /Injected storage failure/
  );
});
