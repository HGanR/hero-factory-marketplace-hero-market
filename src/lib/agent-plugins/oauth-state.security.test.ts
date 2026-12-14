import assert from "node:assert/strict";
import { describe, it } from "node:test";
import jwt from "jsonwebtoken";
import {
  createAgentPluginOAuthState,
  verifyAgentPluginOAuthState,
} from "./oauth-state";

const SECRET = "synthetic-oauth-security-test-secret";

Object.assign(process.env, { NODE_ENV: "production" });
process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET = SECRET;
process.env.JWT_SECRET = "synthetic-shared-test-secret";

const valid = {
  userId: "7",
  agentId: "skipper-test-agent",
  returnTo: "/app/agents",
};

describe("OAuth state security", () => {
  it("signs and verifies valid state", () => {
    const token = createAgentPluginOAuthState(valid);
    const result = verifyAgentPluginOAuthState(token);
    assert.equal(result?.userId, valid.userId);
    assert.equal(result?.agentId, valid.agentId);
    assert.equal(result?.returnTo, valid.returnTo);
  });

  it("rejects forged signatures", () => {
    const token = jwt.sign(valid, "incorrect-secret", {
      expiresIn: "10m",
    });
    assert.equal(verifyAgentPluginOAuthState(token), null);
  });

  it("rejects expired tokens", () => {
    const token = jwt.sign(valid, SECRET, {
      expiresIn: -1,
    });
    assert.equal(verifyAgentPluginOAuthState(token), null);
  });

  it("rejects alternative signing algorithms", () => {
    const token = jwt.sign(valid, SECRET, {
      algorithm: "HS384",
      expiresIn: "10m",
    });
    assert.equal(verifyAgentPluginOAuthState(token), null);
  });

  it("rejects malformed tokens", () => {
    assert.equal(
      verifyAgentPluginOAuthState("invalid.token.value"),
      null
    );
  });

  it("rejects tokens without expiration", () => {
    const token = jwt.sign(valid, SECRET);
    assert.equal(verifyAgentPluginOAuthState(token), null);
  });

  it("rejects tokens older than ten minutes", () => {
    const token = jwt.sign({
      ...valid,
      iat: Math.floor(Date.now() / 1000) - 700,
    }, SECRET, { expiresIn: "30m" });

    assert.equal(verifyAgentPluginOAuthState(token), null);
  });

  for (const userId of ["", "0", "-1", "admin", "1.5"]) {
    it(`rejects invalid user identifier: ${userId}`, () => {
      const payload = { ...valid, userId };

      assert.throws(() =>
        createAgentPluginOAuthState(payload)
      );

      const token = jwt.sign(payload, SECRET, {
        expiresIn: "10m",
      });

      assert.equal(verifyAgentPluginOAuthState(token), null);
    });
  }

  for (const agentId of ["", " ", "a".repeat(37)]) {
    it(`rejects invalid agent identifier: ${JSON.stringify(agentId)}`, () => {
      const payload = { ...valid, agentId };

      assert.throws(() =>
        createAgentPluginOAuthState(payload)
      );

      const token = jwt.sign(payload, SECRET, {
        expiresIn: "10m",
      });

      assert.equal(verifyAgentPluginOAuthState(token), null);
    });
  }

  it("rejects invalid return path types", () => {
    const token = jwt.sign({
      ...valid,
      returnTo: 123,
    }, SECRET, { expiresIn: "10m" });

    assert.equal(verifyAgentPluginOAuthState(token), null);
  });

  it("rejects shared-secret tokens when dedicated secret is configured", () => {
    const token = jwt.sign(
      valid,
      "synthetic-shared-test-secret",
      { expiresIn: "10m" }
    );

    assert.equal(verifyAgentPluginOAuthState(token), null);
  });

  it("supports configured shared JWT secret", () => {
    delete process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET;

    try {
      const token = createAgentPluginOAuthState(valid);
      assert.equal(
        verifyAgentPluginOAuthState(token)?.userId,
        valid.userId
      );
    } finally {
      process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET = SECRET;
    }
  });

  it("fails closed without production secrets", () => {
    delete process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET;
    delete process.env.JWT_SECRET;

    try {
      assert.throws(() =>
        createAgentPluginOAuthState(valid)
      );

      assert.throws(() =>
        verifyAgentPluginOAuthState("invalid-token")
      );
    } finally {
      process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET = SECRET;
      process.env.JWT_SECRET = "synthetic-shared-test-secret";
    }
  });
});
