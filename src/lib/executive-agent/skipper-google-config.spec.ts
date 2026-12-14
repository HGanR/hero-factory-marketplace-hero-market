import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getSkipperGoogleConfig,
  SKIPPER_GMAIL_SCOPES,
} from "./skipper-google-config";

const valid = {
  SKIPPER_GOOGLE_CLIENT_ID: "test-client",
  SKIPPER_GOOGLE_CLIENT_SECRET: "test-secret",
  SKIPPER_OUTREACH_AGENT_ID: "test-agent",
  SKIPPER_OUTREACH_MAILBOX: "skipper@example.invalid",
  SKIPPER_GOOGLE_REDIRECT_URI:
    "https://example.invalid/api/agent-plugins/oauth/google/callback",
};

function withConfig(
  overrides: Record<string, string | undefined>,
  run: () => void,
) {
  const values = { ...valid, ...overrides };
  const previous = new Map(
    Object.keys(values).map(k => [k, process.env[k]])
  );

  try {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe("SKIPPER dedicated OAuth security", () => {
  it("loads dedicated credentials", () => {
    withConfig({}, () => {
      const config = getSkipperGoogleConfig();
      assert.equal(config.clientId, "test-client");
      assert.equal(config.agentId, "test-agent");
      assert.equal(config.mailbox, "skipper@example.invalid");
    });
  });

  for (const key of Object.keys(valid)) {
    it(`fails closed when ${key} is missing`, () => {
      withConfig({ [key]: undefined }, () => {
        assert.throws(
          () => getSkipperGoogleConfig(),
          /configuration is incomplete/
        );
      });
    });
  }

  it("never falls back to shared Google credentials", () => {
    withConfig({
      SKIPPER_GOOGLE_CLIENT_ID: undefined,
      SKIPPER_GOOGLE_CLIENT_SECRET: undefined,
      GOOGLE_CLIENT_ID: "shared-client",
      GOOGLE_CLIENT_SECRET: "shared-secret",
    }, () => {
      assert.throws(() => getSkipperGoogleConfig());
    });
  });

  for (const uri of [
    "http://example.invalid/api/agent-plugins/oauth/google/callback",
    "https://example.invalid/wrong-callback",
    "https://example.invalid/api/agent-plugins/oauth/google/callback?x=1",
    "https://example.invalid/api/agent-plugins/oauth/google/callback#x",
    "https://user:pass@example.invalid/api/agent-plugins/oauth/google/callback",
  ]) {
    it(`rejects unsafe callback: ${uri}`, () => {
      withConfig({
        SKIPPER_GOOGLE_REDIRECT_URI: uri,
      }, () => {
        assert.throws(() => getSkipperGoogleConfig());
      });
    });
  }

  it("restricts Gmail authorization to the required scopes", () => {
    withConfig({}, () => {
      assert.deepEqual(
        [...getSkipperGoogleConfig().scopes].sort(),
        [
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://www.googleapis.com/auth/gmail.compose",
        ].sort()
      );
      assert.equal(SKIPPER_GMAIL_SCOPES.length, 2);
    });
  });
});
