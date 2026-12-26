const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, dependencies, globals = {}) {
  const source = fs.readFileSync(file, "utf8");

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS
    }
  }).outputText;

  const module = { exports: {} };

  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    Buffer,
    Date,
    AbortSignal,
    URLSearchParams,
    Response,
    process: {
      env: {
        SKIPPER_OUTREACH_AGENT_ID: "skipper-test"
      }
    },
    require(name) {
      if (name === "server-only") return {};

      if (Object.hasOwn(dependencies, name)) {
        return dependencies[name];
      }

      throw new Error("Unexpected dependency: " + name);
    },
    ...globals
  }, { filename: file });

  return module.exports;
}

const reader = load(
  "src/lib/executive-agent/skipper-bounded-json.ts",
  {}
);

const errors = load(
  "src/lib/agent-plugins/google-api-errors.ts",
  {}
);

const read = reader.readSkipperBoundedJson;

const LIMIT = 65536;

function response(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function fixture(options = {}) {
  const calls = [];
  const updates = [];

  const config = {
    agentId: "skipper-test",
    clientId: "fixture-client",
    clientSecret: "fixture-secret",
    mailbox: "skipper@example.test",
    redirectUri: "https://example.test/callback",
    scopes: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.compose"
    ]
  };

  const row = {
    id: 1,
    refreshTokenEnc: "fixture-refresh",
    accessTokenEnc: options.cached
      ? "fixture-access"
      : null,
    scopesJson: JSON.stringify(config.scopes),
    expiresAt: options.cached
      ? new Date(Date.now() + 3600000)
      : new Date(0),
    lastError: null,
    updatedAt: new Date(),
    ...options.row
  };

  let selects = 0;

  const db = {
    select() {
      return {
        from() { return this; },
        where() { return this; },
        async limit() {
          selects++;
          calls.push("select");

          if (selects === 1) return [row];

          return options.stale ? [] : [{ id: 1 }];
        }
      };
    },

    update() {
      return {
        set(value) {
          updates.push(value);
          return this;
        },
        async where() {
          calls.push("update");

          return [{
            affectedRows: options.stale ? 0 : 1
          }];
        }
      };
    }
  };

  const schema = Object.fromEntries(
    [
      "id", "agentId", "provider",
      "refreshTokenEnc", "accessTokenEnc",
      "scopesJson", "expiresAt",
      "lastError", "updatedAt"
    ].map(key => [key, key])
  );

  const oauth = load(
    "src/lib/agent-plugins/google-token.ts",
    {
      "./skipper-oauth-encryption": {
        assertSkipperOAuthEncryption() {},
        decryptSkipperOAuthToken(value) {
          return value;
        },
        encryptSkipperOAuthToken(value) {
          return "encrypted:" + value;
        }
      },

      "drizzle-orm": {
        eq: (...args) => args,
        and: (...args) => args,
        isNull: value => value,
        sql: (strings, ...values) => ({
          strings, values
        })
      },

      "@/lib/db": {
        async getDb() {
          calls.push("shared-db");
          return db;
        }
      },

      "@/lib/executive-agent/skipper-correspondence-db": {
        async withSkipperCorrespondenceDb(signal, run) {
          signal.throwIfAborted();
          calls.push("dedicated-db");
          return run(db);
        }
      },

      "@/lib/db/schema": {
        agentPluginCredentials: schema
      },

      "@/lib/social/encrypt": {
        encryptToken: value => "shared:" + value,
        decryptToken: value => value
      },

      "@/lib/agent-plugins/google-config": {
        getGoogleAgentClientId: () => "shared-client",
        getGoogleAgentClientSecret: () => "shared-secret"
      },

      "@/lib/agent-plugins/google-api-errors": errors,

      "@/lib/executive-agent/skipper-google-config": {
        getSkipperGoogleConfig: () => config
      },

      "@/lib/executive-agent/skipper-bounded-json": reader
    },
    {
      async fetch(url, init) {
        const address = String(url);

        init.signal?.throwIfAborted();

        if (address ===
          "https://oauth2.googleapis.com/token") {

          calls.push("refresh");

          options.onRefresh?.();

          return options.refreshResponse ??
            response({
              access_token: "new-access",
              expires_in: 3600,
              scope: config.scopes.join(" ")
            });
        }

        if (address ===
          "https://gmail.googleapis.com/gmail/v1/users/me/profile") {

          calls.push("profile");

          options.onProfile?.();

          return options.profileResponse ??
            response({
              emailAddress: config.mailbox
            });
        }

        throw new Error("Unexpected provider request.");
      }
    }
  );

  return {
    oauth,
    calls,
    updates
  };
}

test("bounded reader accepts valid JSON", async () => {
  const value = await read(response({ ok: true }), LIMIT);
  assert.equal(value.ok, true);
});

test("default reader rejects HTTP errors", async () => {
  await assert.rejects(
    read(response({ error: "invalid_grant" }, 400), LIMIT),
    /Provider response unavailable/
  );
});

test("explicit HTTP error parsing preserves payload", async () => {
  const value = await read(
    response({ error: "invalid_grant" }, 400),
    LIMIT,
    undefined,
    { allowHttpError: true }
  );

  assert.equal(value.error, "invalid_grant");
});

test("reader rejects oversized successful response", async () => {
  await assert.rejects(
    read(response({ data: "x".repeat(LIMIT) }), LIMIT),
    /exceeds limit/
  );
});

test("reader rejects oversized HTTP error response", async () => {
  await assert.rejects(
    read(
      response({ error: "x".repeat(LIMIT) }, 400),
      LIMIT,
      undefined,
      { allowHttpError: true }
    ),
    /exceeds limit/
  );
});

test("reader rejects malformed JSON", async () => {
  await assert.rejects(
    read(new Response("{invalid"), LIMIT)
  );
});

test("reader honors pre-existing cancellation", async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    read(response({ ok: true }), LIMIT, controller.signal)
  );
});

test("valid dedicated cached token is returned", async () => {
  const f = fixture({ cached: true });

  assert.equal(
    await f.oauth.getValidSkipperGoogleAccessToken(),
    "fixture-access"
  );

  assert.equal(f.updates.length, 0);
  assert.equal(f.calls.includes("refresh"), false);
  assert.equal(f.calls.includes("shared-db"), false);
});

test("valid dedicated refresh updates credentials", async () => {
  const f = fixture();

  assert.equal(
    await f.oauth.getValidSkipperGoogleAccessToken(),
    "new-access"
  );

  assert.equal(f.updates.length, 1);
  assert.equal(
    f.updates[0].accessTokenEnc,
    "encrypted:new-access"
  );

  assert.equal(f.updates[0].lastError, null);
  assert.equal(f.calls.includes("shared-db"), false);
});

for (const [error, expected] of [
  ["invalid_grant", "reauthorize_required"],
  ["invalid_client", "oauth_client_misconfigured"],
  [undefined, "token_refresh_http_400"],
  [{ unexpected: true }, "token_refresh_http_400"]
]) {
  test("bounded OAuth error: " + JSON.stringify(error), async () => {
    const f = fixture({
      refreshResponse: response({ error }, 400)
    });

    assert.equal(
      await f.oauth.getValidSkipperGoogleAccessToken(),
      null
    );

    assert.equal(f.updates.length, 1);
    assert.equal(f.updates[0].lastError, expected);
    assert.equal(f.calls.includes("profile"), false);
  });
}

test("oversized OAuth error prevents credential mutation", async () => {
  const f = fixture({
    refreshResponse: response({
      error: "x".repeat(LIMIT)
    }, 400)
  });

  await assert.rejects(
    f.oauth.getValidSkipperGoogleAccessToken(),
    /exceeds limit/
  );

  assert.equal(f.updates.length, 0);
});

test("oversized successful refresh prevents mutation", async () => {
  const f = fixture({
    refreshResponse: response({
      access_token: "x".repeat(LIMIT)
    })
  });

  await assert.rejects(
    f.oauth.getValidSkipperGoogleAccessToken(),
    /exceeds limit/
  );

  assert.equal(f.updates.length, 0);
});

test("malformed refresh JSON prevents mutation", async () => {
  const f = fixture({
    refreshResponse: new Response("{invalid")
  });

  await assert.rejects(
    f.oauth.getValidSkipperGoogleAccessToken()
  );

  assert.equal(f.updates.length, 0);
});

for (const value of [null, [], "invalid", 123]) {
  test("invalid refresh shape: " + JSON.stringify(value), async () => {
    const f = fixture({
      refreshResponse: response(value)
    });

    await assert.rejects(
      f.oauth.getValidSkipperGoogleAccessToken(),
      /Invalid OAuth response/
    );

    assert.equal(f.updates.length, 0);
  });
}

test("oversized mailbox profile denies token", async () => {
  const f = fixture({
    cached: true,
    profileResponse: response({
      emailAddress: "skipper@example.test",
      padding: "x".repeat(LIMIT)
    })
  });

  assert.equal(
    await f.oauth.getValidSkipperGoogleAccessToken(),
    null
  );

  assert.equal(f.updates.length, 0);
});

test("incorrect mailbox denies refreshed token", async () => {
  const f = fixture({
    profileResponse: response({
      emailAddress: "other@example.test"
    })
  });

  assert.equal(
    await f.oauth.getValidSkipperGoogleAccessToken(),
    null
  );

  assert.equal(f.updates.length, 0);
});

test("stale credential update denies refreshed token", async () => {
  const f = fixture({ stale: true });

  assert.equal(
    await f.oauth.getValidSkipperGoogleAccessToken(),
    null
  );
});

test("stale cached credential denies token", async () => {
  const f = fixture({
    cached: true,
    stale: true
  });

  assert.equal(
    await f.oauth.getValidSkipperGoogleAccessToken(),
    null
  );
});

test("cancellation during refresh prevents mutation", async () => {
  const controller = new AbortController();

  const f = fixture({
    onRefresh: () => controller.abort()
  });

  await assert.rejects(
    f.oauth.getValidSkipperGoogleAccessToken(
      controller.signal
    )
  );

  assert.equal(f.updates.length, 0);
});

test("pre-cancelled OAuth performs no operations", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.oauth.getValidSkipperGoogleAccessToken(
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
});

test("shared agent cannot retrieve SKIPPER credentials", async () => {
  const f = fixture();

  assert.equal(
    await f.oauth.getValidGoogleAccessTokenForAgent(
      "skipper-test"
    ),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("shared agent retains existing refresh behavior", async () => {
  const f = fixture();

  assert.equal(
    await f.oauth.getValidGoogleAccessTokenForAgent(
      "other-agent"
    ),
    "new-access"
  );

  assert.equal(f.calls.includes("shared-db"), true);
  assert.equal(f.calls.includes("dedicated-db"), false);
  assert.equal(f.calls.includes("profile"), false);

  assert.equal(
    f.updates[0].accessTokenEnc,
    "shared:new-access"
  );
});
