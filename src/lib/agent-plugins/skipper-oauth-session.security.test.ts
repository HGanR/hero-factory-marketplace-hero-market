import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { getSkipperOAuthSessionBinding } from "./skipper-oauth-session";

process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET =
  "synthetic-test-secret-not-for-production";

const challenge = "a".repeat(43);

function request(admin = "", auth = "") {
  const cookie = [
    admin ? `admin-token=${admin}` : "",
    auth ? `auth-token=${auth}` : "",
  ].filter(Boolean).join("; ");

  return new NextRequest(
    "https://example.invalid/oauth",
    { headers: { cookie } }
  );
}

describe("SKIPPER authenticated OAuth session binding", () => {
  it("produces a valid SHA-256 session fingerprint", () => {
    const result = getSkipperOAuthSessionBinding(
      request("admin-one", "auth-one"), challenge
    );
    assert.match(result ?? "", /^[A-Za-z0-9_-]{43}$/);
  });

  it("accepts an unchanged session", () => {
    const a = getSkipperOAuthSessionBinding(
      request("admin-one", "auth-one"), challenge
    );
    const b = getSkipperOAuthSessionBinding(
      request("admin-one", "auth-one"), challenge
    );
    assert.ok(a);
    assert.equal(a, b);
  });

  it("rejects substituted administrator sessions", () => {
    assert.notEqual(
      getSkipperOAuthSessionBinding(
        request("admin-one", "auth-one"), challenge
      ),
      getSkipperOAuthSessionBinding(
        request("admin-two", "auth-one"), challenge
      )
    );
  });

  it("rejects substituted authentication sessions", () => {
    assert.notEqual(
      getSkipperOAuthSessionBinding(
        request("admin-one", "auth-one"), challenge
      ),
      getSkipperOAuthSessionBinding(
        request("admin-one", "auth-two"), challenge
      )
    );
  });

  it("rejects substituted OAuth challenges", () => {
    const req = request("admin-one", "auth-one");
    assert.notEqual(
      getSkipperOAuthSessionBinding(req, challenge),
      getSkipperOAuthSessionBinding(req, "b".repeat(43))
    );
  });

  it("rejects missing session cookies", () => {
    assert.equal(
      getSkipperOAuthSessionBinding(request(), challenge),
      null
    );
  });

  it("fails closed without signing credentials", () => {
    const dedicated = process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET;
    const shared = process.env.JWT_SECRET;

    delete process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET;
    delete process.env.JWT_SECRET;

    try {
      assert.equal(
        getSkipperOAuthSessionBinding(
          request("admin-one"), challenge
        ),
        null
      );
    } finally {
      if (dedicated !== undefined)
        process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET = dedicated;

      if (shared !== undefined)
        process.env.JWT_SECRET = shared;
    }
  });

  it("does not expose raw session credentials", () => {
    const result = getSkipperOAuthSessionBinding(
      request("admin-one", "auth-one"), challenge
    );

    assert.ok(result);
    assert.equal(result.includes("admin-one"), false);
    assert.equal(result.includes("auth-one"), false);
  });
});
