import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import jwt from "jsonwebtoken";
import { NextRequest } from "next/server";

const SECRET = "synthetic-integration-test-secret";
const AGENT = "skipper-test-agent";
const HOST = "https://example.invalid";
const START = "/api/agent-plugins/oauth/google/start";
const CALLBACK = "/api/agent-plugins/oauth/google/callback";

Object.assign(process.env, {
  NODE_ENV: "production",
  JWT_SECRET: SECRET,
  AGENT_PLUGIN_OAUTH_STATE_SECRET: SECRET,
  SKIPPER_OUTREACH_AGENT_ID: AGENT,
  SKIPPER_GOOGLE_CLIENT_ID: "synthetic-client",
  SKIPPER_OAUTH_ENCRYPTION_KEY: "ab".repeat(32),
  SKIPPER_GOOGLE_CLIENT_SECRET: "synthetic-secret",
  SKIPPER_OUTREACH_MAILBOX: "skipper@example.invalid",
  SKIPPER_GOOGLE_REDIRECT_URI: HOST + CALLBACK,
  SKIPPER_OUTREACH_SEND_ENABLED: "false",
});

delete process.env.DATABASE_URL;

const require = createRequire(process.cwd() + "/package.json");
const Module = require("node:module");
const originalLoad = Module._load;

const consumed = new Set<string>();
let claims = 0;
let exchanges = 0;
let storageAvailable = true;
let lastVerifier = "";

Module._load = function(request: string, ...args: any[]) {
  if (request === "@/lib/agents/agent-access") {
    return { canAccessAgent: async () => true };
  }

  if (request === "@/lib/agent-plugins/skipper-oauth-replay") {
    return {
      consumeSkipperOAuthState: async (state: string) => {
        claims++;

        if (!storageAvailable || consumed.has(state))
          return false;

        consumed.add(state);
        return true;
      },
    };
  }

  if (request === "@/lib/db") {
    return {
      getDb: async () => {
        throw new Error("TEST GUARD: Database prohibited");
      },
    };
  }

  return originalLoad.call(this, request, ...args);
};

globalThis.fetch = async (url, options) => {
  assert.equal(
    String(url),
    "https://oauth2.googleapis.com/token"
  );

  exchanges++;

  const body = new URLSearchParams(String(options?.body));
  lastVerifier = body.get("code_verifier") ?? "";

  assert.equal(body.get("client_id"), "synthetic-client");

  // Stop before credential persistence.
  return new Response(
    JSON.stringify({ error: "synthetic_provider_rejection" }),
    { status: 400 }
  );
};

const start = require(
  process.cwd() + "/src/app/api/agent-plugins/oauth/google/start/route.ts"
).GET;

const callback = require(
  process.cwd() + "/src/app/api/agent-plugins/oauth/google/callback/route.ts"
).GET;

Module._load = originalLoad;

function session(id = "original-session") {
  return jwt.sign(
    { userId: 7, isAdmin: true, jti: id },
    SECRET,
    { algorithm: "HS256", expiresIn: "10m" }
  );
}

const originalSession = session();

function request(path: string, token: string, verifier = "") {
  const cookie = [
    `auth-token=${token}`,
    verifier ? `__Host-skipper-oauth=${verifier}` : "",
  ].filter(Boolean).join("; ");

  return new NextRequest(HOST + path, {
    headers: { cookie },
  });
}

async function begin() {
  const response = await start(
    request(`${START}?agentId=${AGENT}`, originalSession)
  );

  assert.equal(response.status, 307);

  const location = new URL(response.headers.get("location")!);
  const cookie = response.cookies.get("__Host-skipper-oauth");

  assert.ok(cookie?.value);

  return {
    response,
    location,
    verifier: cookie.value,
    state: location.searchParams.get("state")!,
  };
}

function finish(
  state: string,
  verifier: string,
  token = originalSession
) {
  return callback(request(
    `${CALLBACK}?code=synthetic-code&state=${encodeURIComponent(state)}`,
    token,
    verifier
  ));
}

describe("SKIPPER OAuth route integration", () => {
  it("generates a valid S256 PKCE challenge", async () => {
    const flow = await begin();

    assert.equal(
      flow.location.searchParams.get("code_challenge_method"),
      "S256"
    );

    assert.equal(
      flow.location.searchParams.get("code_challenge"),
      createHash("sha256")
        .update(flow.verifier)
        .digest("base64url")
    );

    assert.match(flow.verifier, /^[A-Za-z0-9_-]{43}$/);
  });

  it("sets a secure HTTP-only browser cookie", async () => {
    const flow = await begin();
    const cookie = flow.response.headers.get("set-cookie") ?? "";

    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Max-Age=600/i);
    assert.match(cookie, /Path=\//i);
  });

  it("rejects a missing verifier before claiming state", async () => {
    const flow = await begin();
    const before = claims;

    const response = await finish(flow.state, "");

    assert.equal(response.status, 400);
    assert.equal(claims, before);
  });

  it("rejects a substituted verifier", async () => {
    const flow = await begin();
    const before = claims;

    const response = await finish(
      flow.state, "x".repeat(43)
    );

    assert.equal(response.status, 400);
    assert.equal(claims, before);
  });

  it("rejects a different session for the same administrator", async () => {
    const flow = await begin();
    const before = claims;

    const response = await finish(
      flow.state,
      flow.verifier,
      session("different-session")
    );

    assert.equal(response.status, 403);
    assert.equal(claims, before);
  });

  it("rejects ordinary OAuth state in dedicated mode", async () => {
    const flow = await begin();

    const state = jwt.sign({
      userId: "7",
      agentId: AGENT,
      returnTo: "/app/agents",
    }, SECRET, { expiresIn: "10m" });

    const before = claims;
    const response = await finish(state, flow.verifier);

    assert.equal(response.status, 400);
    assert.equal(claims, before);
  });

  it("passes the verified PKCE verifier to Google", async () => {
    const flow = await begin();
    const before = exchanges;

    const response = await finish(
      flow.state, flow.verifier
    );

    assert.equal(response.status, 307);
    assert.equal(exchanges, before + 1);
    assert.equal(lastVerifier, flow.verifier);
  });

  it("rejects a repeated callback before token exchange", async () => {
    const flow = await begin();

    await finish(flow.state, flow.verifier);

    const before = exchanges;
    const response = await finish(
      flow.state, flow.verifier
    );

    assert.equal(response.status, 409);
    assert.equal(exchanges, before);
  });

  it("allows only one concurrent callback to reach Google", async () => {
    const flow = await begin();
    const before = exchanges;

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        finish(flow.state, flow.verifier)
      )
    );

    assert.equal(exchanges, before + 1);
    assert.equal(
      responses.filter(r => r.status === 409).length,
      9
    );
  });

  it("blocks Google exchange when replay storage is unavailable", async () => {
    const flow = await begin();
    const before = exchanges;

    storageAvailable = false;

    try {
      const response = await finish(
        flow.state, flow.verifier
      );

      assert.equal(response.status, 409);
      assert.equal(exchanges, before);
    } finally {
      storageAvailable = true;
    }
  });
});
