import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Module = require("node:module");

const AGENT = "skipper-test-agent";
const MAILBOX = "skipper@example.invalid";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
];

Object.assign(process.env, {
  NODE_ENV: "production",
  SKIPPER_OAUTH_ENCRYPTION_KEY: "ab".repeat(32),
  SKIPPER_OUTREACH_AGENT_ID: AGENT,
  SKIPPER_OUTREACH_MAILBOX: MAILBOX,
  SKIPPER_GOOGLE_CLIENT_ID: "dedicated-test-client",
  SKIPPER_GOOGLE_CLIENT_SECRET: "dedicated-test-secret",
  SKIPPER_GOOGLE_REDIRECT_URI:
    "https://example.invalid/api/agent-plugins/oauth/google/callback",
  GOOGLE_AGENT_CLIENT_ID: "shared-test-client",
  GOOGLE_AGENT_CLIENT_SECRET: "shared-test-secret",
  SKIPPER_OUTREACH_SEND_ENABLED: "false",
});

delete process.env.DATABASE_URL;

let row: any;
let mailbox: string;
let refreshResponse: any;
let profileStatus: number;
let refreshStatus: number;
let calls: string[];
let reads: any[];
let writes: any[];

const fakeDb = {
  select() {
    return {
      from() {
        return {
          where(condition: any) {
            reads.push(condition);
            return {
              async limit() {
                return row ? [row] : [];
              },
            };
          },
        };
      },
    };
  },
  update() {
    return {
      set(values: any) {
        return {
          async where(condition: any) {
            writes.push({ values, condition });
            return [{ affectedRows: 1 }];
          },
        };
      },
    };
  },
};

const originalLoad = Module._load;

Module._load = function(
  request: string,
  ...args: any[]
) {
  // Standalone Node test environment only.
  if (request === "server-only") {
    return {};
  }

  // SKIPPER_TEST_ISOLATED_DB
  if (
    request ===
    "@/lib/executive-agent/skipper-correspondence-db"
  ) {
    return {
      async withSkipperCorrespondenceDb(
        signal: AbortSignal,
        run: (db: any) => Promise<unknown>
      ) {
        signal.throwIfAborted();

        const db = await getSyntheticSkipperDb();

        const result = await run(db);

        signal.throwIfAborted();

        return result;
      },
    };
  }

  if (request === "@/lib/db") {
    return {
      getDb: async () => {
        throw new Error(
          "TEST GUARD: SKIPPER accessed shared database."
        );
      },
    };
  }

  if (request === "SKIPPER_TEST_SYNTHETIC_DB") {
    return {
      getDb: async () => fakeDb,
    };
  }

  if (request === "@/lib/social/encrypt") {
    return {
      encryptToken: (value: string) => "enc:" + value,
      decryptToken: (value: string) =>
        value?.startsWith("enc:")
          ? value.slice(4)
          : null,
    };
  }

  return originalLoad.call(this, request, ...args);
};

const { encryptSkipperOAuthToken, decryptSkipperOAuthToken } = require("./skipper-oauth-encryption");

globalThis.fetch = async (input, init) => {
  const url = String(input);
  calls.push(url);

  if (url === "https://oauth2.googleapis.com/token") {
    const body = new URLSearchParams(
      String(init?.body)
    );

    assert.equal(
      body.get("client_id"),
      "dedicated-test-client"
    );

    assert.equal(
      body.get("client_secret"),
      "dedicated-test-secret"
    );

    assert.equal(
      body.get("refresh_token"),
      "test-refresh"
    );

    return Response.json(refreshResponse, {
      status: refreshStatus,
    });
  }

  if (
    url ===
    "https://gmail.googleapis.com/gmail/v1/users/me/profile"
  ) {
    return Response.json({
      emailAddress: mailbox,
    }, { status: profileStatus });
  }

  throw new Error("TEST GUARD: Unexpected HTTP request");
};

async function resolve(signal?: AbortSignal) {
  const {
    getValidSkipperGoogleAccessToken,
  } = await import("./google-token");

  return getValidSkipperGoogleAccessToken(signal);
}

describe("SKIPPER mailbox and scope enforcement", () => {
  beforeEach(() => {
    row = {
      id: "test-credential",
      agentId: AGENT,
      provider: "skipper_google",
      refreshTokenEnc: encryptSkipperOAuthToken("test-refresh", AGENT, "refresh"),
      accessTokenEnc: encryptSkipperOAuthToken("test-access", AGENT, "access"),
      lastError: null,
      updatedAt: new Date(),
      expiresAt: new Date(Date.now() + 3600000),
      scopesJson: JSON.stringify(SCOPES),
    };

    mailbox = MAILBOX;
    profileStatus = 200;
    refreshStatus = 200;

    refreshResponse = {
      access_token: "refreshed-access",
      expires_in: 3600,
      scope: SCOPES.join(" "),
    };

    calls = [];
    reads = [];
    writes = [];
  });

  it("accepts the verified dedicated mailbox", async () => {
    assert.equal(await resolve(), "test-access");
    assert.equal(reads.length, 2);
    assert.equal(calls.length, 1);
    assert.equal(writes.length, 0);
  });

  it("rejects an incorrect mailbox", async () => {
    mailbox = "other@example.invalid";
    assert.equal(await resolve(), null);
    assert.equal(writes.length, 0);
  });

  it("rejects unavailable mailbox verification", async () => {
    profileStatus = 403;
    assert.equal(await resolve(), null);
    assert.equal(writes.length, 0);
  });

  it("rejects missing credential records", async () => {
    row = null;
    assert.equal(await resolve(), null);
    assert.equal(calls.length, 0);
  });

  it("rejects missing refresh credentials", async () => {
    row.refreshTokenEnc = null;
    assert.equal(await resolve(), null);
    assert.equal(calls.length, 0);
  });

  it("rejects malformed stored scopes", async () => {
    row.scopesJson = "invalid-json";
    assert.equal(await resolve(), null);
    assert.equal(calls.length, 0);
  });

  it("rejects insufficient stored scopes", async () => {
    row.scopesJson = JSON.stringify([SCOPES[0]]);
    assert.equal(await resolve(), null);
    assert.equal(calls.length, 0);
  });

  it("rejects excessive stored scopes", async () => {
    row.scopesJson = JSON.stringify([
      ...SCOPES,
      "https://mail.google.com/",
    ]);

    assert.equal(await resolve(), null);
    assert.equal(calls.length, 0);
  });

  it("refreshes expired dedicated credentials", async () => {
    row.expiresAt = new Date(0);

    assert.equal(
      await resolve(),
      "refreshed-access"
    );

    assert.equal(calls.length, 2);
    assert.equal(writes.length, 1);

    assert.equal(
      decryptSkipperOAuthToken(writes[0].values.accessTokenEnc, AGENT, "access"),
      "refreshed-access"
    );
  });

  it("rejects excessive refreshed scopes", async () => {
    row.expiresAt = new Date(0);

    refreshResponse.scope =
      SCOPES.join(" ") + " https://mail.google.com/";

    assert.equal(await resolve(), null);
    assert.equal(writes.length, 0);
  });

  it("rejects incorrect refreshed mailbox", async () => {
    row.expiresAt = new Date(0);
    mailbox = "other@example.invalid";

    assert.equal(await resolve(), null);
    assert.equal(writes.length, 0);
  });

  it("fails closed when refresh is denied", async () => {
    row.expiresAt = new Date(0);
    refreshStatus = 400;
    refreshResponse = { error: "invalid_grant" };

    assert.equal(await resolve(), null);
    assert.equal(writes.length, 1);
    assert.ok(writes[0].values.lastError);
    assert.equal(
      writes[0].values.accessTokenEnc,
      undefined
    );
  });
});


describe("SKIPPER cancellation enforcement", () => {
  beforeEach(() => {
    row = {
      id: "test-credential",
      agentId: AGENT,
      provider: "skipper_google",
      refreshTokenEnc: encryptSkipperOAuthToken("test-refresh", AGENT, "refresh"),
      accessTokenEnc: encryptSkipperOAuthToken("test-access", AGENT, "access"),
      lastError: null,
      updatedAt: new Date(),
      expiresAt: new Date(0),
      scopesJson: JSON.stringify(SCOPES),
    };

    calls = [];
    reads = [];
    writes = [];
  });

  it("rejects an already cancelled request", async () => {
    const controller = new AbortController();
    controller.abort();

    await assert.rejects(() => resolve(controller.signal));

    assert.equal(reads.length, 0);
    assert.equal(calls.length, 0);
    assert.equal(writes.length, 0);
  });

  it("propagates cancellation during OAuth refresh", async () => {
    const originalFetch = globalThis.fetch;
    const controller = new AbortController();

    try {
      globalThis.fetch = async (input, init) => {
        calls.push(String(input));

        assert.equal(init?.redirect, "error");
        assert.ok(init?.signal);

        controller.abort();
        init.signal.throwIfAborted();

        throw new Error("Unexpected continuation");
      };

      await assert.rejects(() => resolve(controller.signal));

      assert.equal(calls.length, 1);
      assert.equal(writes.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects cancellation during response parsing", async () => {
    const originalFetch = globalThis.fetch;
    const controller = new AbortController();

    try {
      globalThis.fetch = async (input, init) => {
        calls.push(String(input));

        return {
          ok: true,
          status: 200,
          json: async () => {
            controller.abort();
            init?.signal?.throwIfAborted();
          },
        } as Response;
      };

      await assert.rejects(() => resolve(controller.signal));

      assert.equal(calls.length, 1);
      assert.equal(writes.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("rejects malformed dedicated OAuth responses", async () => {
    const originalFetch = globalThis.fetch;

    try {
      globalThis.fetch = async () =>
        new Response("invalid-json", { status: 200 });

      await assert.rejects(() => resolve());

      assert.equal(writes.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("fails closed when mailbox verification is cancelled", async () => {
    const originalFetch = globalThis.fetch;
    const controller = new AbortController();

    row.expiresAt = new Date(Date.now() + 3600000);

    try {
      globalThis.fetch = async (input, init) => {
        calls.push(String(input));

        assert.equal(init?.redirect, "error");
        assert.ok(init?.signal);

        controller.abort();
        init.signal.throwIfAborted();

        throw new Error("Unexpected continuation");
      };

      assert.equal(await resolve(controller.signal), null);
      assert.equal(calls.length, 1);
      assert.equal(writes.length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("enforces the independent OAuth request timeout", async () => {
    const originalFetch = globalThis.fetch;
    const keepAlive = setInterval(() => {}, 1000);

    try {
      globalThis.fetch = async (input, init) => {
        calls.push(String(input));

        const signal = init?.signal;
        assert.ok(signal);

        return await new Promise<Response>((_, reject) => {
          if (signal.aborted) {
            reject(signal.reason);
            return;
          }

          signal.addEventListener(
            "abort",
            () => reject(signal.reason),
            { once: true }
          );
        });
      };

      await assert.rejects(
        () => resolve(),
        { name: "TimeoutError" }
      );

      assert.equal(calls.length, 1);
      assert.equal(writes.length, 0);
    } finally {
      clearInterval(keepAlive);
      globalThis.fetch = originalFetch;
    }
  });
});


async function getSyntheticSkipperDb() {
  const synthetic = require(
    "SKIPPER_TEST_SYNTHETIC_DB"
  );

  return synthetic.getDb();
}
