import assert from "node:assert/strict";
import { describe, it } from "node:test";

Object.assign(process.env, { NODE_ENV: "production" });
process.env.SKIPPER_OUTREACH_AGENT_ID = "skipper-test-agent";
process.env.SKIPPER_OUTREACH_SEND_ENABLED = "false";

delete process.env.DATABASE_URL;
delete process.env.SKIPPER_GOOGLE_CLIENT_ID;
delete process.env.SKIPPER_GOOGLE_CLIENT_SECRET;

let networkCalls = 0;

globalThis.fetch = async () => {
  networkCalls++;
  throw new Error("TEST GUARD: External HTTP prohibited");
};

describe("SKIPPER credential isolation", () => {
  it("blocks the ordinary agent resolver from SKIPPER credentials", async () => {
    const {
      getValidGoogleAccessTokenForAgent,
    } = await import("./google-token");

    const result =
      await getValidGoogleAccessTokenForAgent(
        "skipper-test-agent"
      );

    assert.equal(result, null);
    assert.equal(networkCalls, 0);
  });

  it("rejects incomplete dedicated configuration", async () => {
    const {
      getValidSkipperGoogleAccessToken,
    } = await import("./google-token");

    await assert.rejects(
      () => getValidSkipperGoogleAccessToken(),
      /Dedicated SKIPPER OAuth configuration is incomplete/
    );

    assert.equal(networkCalls, 0);
  });

  it("does not fall back to ordinary Google credentials", async () => {
    process.env.GOOGLE_AGENT_CLIENT_ID = "synthetic-shared-client";
    process.env.GOOGLE_AGENT_CLIENT_SECRET = "synthetic-shared-secret";

    const {
      getValidSkipperGoogleAccessToken,
    } = await import("./google-token");

    await assert.rejects(
      () => getValidSkipperGoogleAccessToken(),
      /Dedicated SKIPPER OAuth configuration is incomplete/
    );

    assert.equal(networkCalls, 0);
  });
});
