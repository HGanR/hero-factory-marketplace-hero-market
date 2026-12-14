import assert from "node:assert/strict";
import { test } from "node:test";
import { assertSkipperOAuthEncryption, encryptSkipperOAuthToken, decryptSkipperOAuthToken } from "./skipper-oauth-encryption";

test("SKIPPER OAuth encryption fails closed and binds credentials", () => {
  const previous = process.env.SKIPPER_OAUTH_ENCRYPTION_KEY;
  try {
    delete process.env.SKIPPER_OAUTH_ENCRYPTION_KEY;
    assert.throws(() => assertSkipperOAuthEncryption());
    process.env.SKIPPER_OAUTH_ENCRYPTION_KEY = "invalid";
    assert.throws(() => encryptSkipperOAuthToken("synthetic", "agent", "access"));
    process.env.SKIPPER_OAUTH_ENCRYPTION_KEY = "ab".repeat(32);
    const token = encryptSkipperOAuthToken("synthetic", "agent", "access");
    assert.equal(decryptSkipperOAuthToken(token, "agent", "access"), "synthetic");
    assert.notEqual(token, encryptSkipperOAuthToken("synthetic", "agent", "access"));
    assert.throws(() => decryptSkipperOAuthToken(token, "other", "access"));
    assert.throws(() => decryptSkipperOAuthToken(token, "agent", "refresh"));
    assert.throws(() => decryptSkipperOAuthToken("synthetic", "agent", "access"));
    const parts = token.split(".");
    parts[3] = (parts[3][0] === "A" ? "B" : "A") + parts[3].slice(1);
    assert.throws(() => decryptSkipperOAuthToken(parts.join("."), "agent", "access"));
    process.env.SKIPPER_OAUTH_ENCRYPTION_KEY = "cd".repeat(32);
    assert.throws(() => decryptSkipperOAuthToken(token, "agent", "access"));
  } finally {
    if (previous === undefined) delete process.env.SKIPPER_OAUTH_ENCRYPTION_KEY;
    else process.env.SKIPPER_OAUTH_ENCRYPTION_KEY = previous;
  }
});
