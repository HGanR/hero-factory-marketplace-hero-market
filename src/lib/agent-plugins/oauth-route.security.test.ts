import assert from "node:assert/strict";
import { describe, it } from "node:test";
import jwt from "jsonwebtoken";
import { NextRequest } from "next/server";

const SECRET = "synthetic-runtime-security-secret";
const AGENT = "skipper-test-agent";

Object.assign(process.env, { NODE_ENV: "production" });
process.env.JWT_SECRET = SECRET;
process.env.AGENT_PLUGIN_OAUTH_STATE_SECRET = SECRET;
process.env.SKIPPER_OUTREACH_AGENT_ID = AGENT;
process.env.SKIPPER_OUTREACH_SEND_ENABLED = "false";

delete process.env.DATABASE_URL;

globalThis.fetch = async () => {
  throw new Error("TEST GUARD: External HTTP prohibited");
};

function session(userId: number, isAdmin: boolean) {
  return jwt.sign({ userId, isAdmin }, SECRET, {
    algorithm: "HS256",
    expiresIn: "10m",
  });
}

function state(userId: number) {
  return jwt.sign({
    userId: String(userId),
    agentId: AGENT,
    returnTo: "/app/agents",
  }, SECRET, { expiresIn: "10m" });
}

function request(path: string, token?: string) {
  return new NextRequest(
    "https://example.invalid" + path,
    {
      headers: token
        ? { cookie: `auth-token=${token}` }
        : {},
    }
  );
}

const startPath =
  "/api/agent-plugins/oauth/google/start";

const callbackPath =
  "/api/agent-plugins/oauth/google/callback";

describe("SKIPPER OAuth runtime authorization", () => {
  it("rejects unauthenticated OAuth start", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/start/route"
    );

    const res = await GET(request(
      `${startPath}?agentId=${AGENT}`
    ));

    assert.equal(res.status, 401);
  });

  it("rejects ordinary member OAuth start", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/start/route"
    );

    const res = await GET(request(
      `${startPath}?agentId=${AGENT}`,
      session(7, false)
    ));

    assert.equal(res.status, 403);
  });

  it("rejects forged administrator session", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/start/route"
    );

    const forged = jwt.sign(
      { userId: 7, isAdmin: true },
      "incorrect-secret"
    );

    const res = await GET(request(
      `${startPath}?agentId=${AGENT}`, forged
    ));

    assert.equal(res.status, 401);
  });

  it("rejects unauthenticated callback", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/callback/route"
    );

    const res = await GET(request(
      `${callbackPath}?code=test&state=${state(7)}`
    ));

    assert.equal(res.status, 401);
  });

  it("rejects ordinary member callback", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/callback/route"
    );

    const res = await GET(request(
      `${callbackPath}?code=test&state=${state(7)}`,
      session(7, false)
    ));

    assert.equal(res.status, 403);
  });

  it("rejects mismatched OAuth user identity", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/callback/route"
    );

    const res = await GET(request(
      `${callbackPath}?code=test&state=${state(8)}`,
      session(7, true)
    ));

    assert.equal(res.status, 400);
  });

  it("rejects invalid OAuth state", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/callback/route"
    );

    const res = await GET(request(
      `${callbackPath}?code=test&state=invalid`,
      session(7, true)
    ));

    assert.equal(res.status, 400);
  });

  it("rejects missing OAuth state", async () => {
    const { GET } = await import(
      "@/app/api/agent-plugins/oauth/google/callback/route"
    );

    const res = await GET(request(
      `${callbackPath}?code=test`,
      session(7, true)
    ));

    assert.equal(res.status, 400);
  });
});
