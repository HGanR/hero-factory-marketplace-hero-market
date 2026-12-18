const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/marketplace/skipper-email-verification.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

const moduleRef = { exports: {} };

vm.runInNewContext(compiled, {
  module: moduleRef,
  exports: moduleRef.exports,
  require,
  Buffer,
  Date,
});

const {
  createSkipperVerificationToken,
  hashSkipperVerificationToken,
  matchesSkipperVerificationToken,
  SKIPPER_VERIFICATION_TTL_MS
} = moduleRef.exports;

test("generates independent 256-bit tokens", () => {
  const a = createSkipperVerificationToken();
  const b = createSkipperVerificationToken();

  assert.match(a.token, /^[a-f0-9]{64}$/);
  assert.notEqual(a.token, b.token);
  assert.notEqual(a.tokenHash, b.tokenHash);
});

test("hash differs from raw verification token", () => {
  const value = createSkipperVerificationToken();

  assert.notEqual(value.token, value.tokenHash);
  assert.equal(
    hashSkipperVerificationToken(value.token),
    value.tokenHash
  );
});

test("verification expiration is exactly 24 hours", () => {
  const now = Date.now();
  const value = createSkipperVerificationToken(now);

  assert.equal(SKIPPER_VERIFICATION_TTL_MS, 86400000);
  assert.equal(value.expiresAt.getTime(), now + 86400000);
});

test("correct token matches its stored hash", () => {
  const value = createSkipperVerificationToken();

  assert.equal(
    matchesSkipperVerificationToken(
      value.token,
      value.tokenHash
    ),
    true
  );
});

test("unrelated tokens are rejected", () => {
  const a = createSkipperVerificationToken();
  const b = createSkipperVerificationToken();

  assert.equal(
    matchesSkipperVerificationToken(a.token, b.tokenHash),
    false
  );
});

test("malformed verification credentials are rejected", () => {
  assert.equal(
    matchesSkipperVerificationToken("invalid", "invalid"),
    false
  );

  assert.equal(
    matchesSkipperVerificationToken("", ""),
    false
  );

  assert.throws(
    () => hashSkipperVerificationToken("invalid")
  );
});

test("invalid timestamps are rejected", () => {
  assert.throws(
    () => createSkipperVerificationToken(NaN)
  );

  assert.throws(
    () => createSkipperVerificationToken(-1)
  );
});
