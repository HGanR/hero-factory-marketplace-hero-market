const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");

const directory = path.join(
  root,
  "src/lib/executive-agent"
);

const RUN =
  "55555555-5555-4555-8555-555555555555";

const REQUEST =
  "22222222-2222-4222-8222-222222222222";

const GENERATION =
  "11111111-1111-4111-8111-111111111111";

const RESERVATION = "skipper-" + "a".repeat(64);

const NOW = 1800000000000;

const TOKEN = "isolated-test-token";

const FLAG =
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED";

const denied = Object.freeze({
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
});

function compile(name) {
  return ts.transpileModule(
    fs.readFileSync(
      path.join(directory, name + ".ts"),
      "utf8"
    ),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }
  ).outputText;
}

const gatewayCode = compile(
  "skipper-campaign-thread-gateway"
);

const validatorCode = compile(
  "skipper-campaign-thread-metadata"
);

const readerCode = compile(
  "skipper-bounded-json"
);

function load(code, dependencies = {}, globals = {}) {
  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    Buffer,
    URL,
    AbortSignal,
    Response,
    Date: class extends Date {
      static now() {
        return NOW;
      }
    },
    require(name) {
      if (name === "server-only") return {};

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies, name
        )
      ) return dependencies[name];

      throw new Error("Unexpected import: " + name);
    },
    ...globals,
  });

  return module.exports;
}

const validator = load(validatorCode);
const reader = load(readerCode);

function evidence(options = {}) {
  const scope = Object.freeze({
    status: "selected",
    campaignRunId: RUN,
    stage: "incoming_sync",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 1,
    authorizedAfter: NOW / 1000 - 3600,
    expiresAt: NOW / 1000 + 3600,
    scopeVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    repliesEnabled: true,
    notificationsEnabled: true,
    ...denied,
    ...options.scope,
  });

  const thread = Object.freeze({
    reservationId: RESERVATION,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 1,
    memberId: 101,
    recipientEmail: "member@example.test",
    providerThreadId: "thread101",
    providerMessageId: "original101",
    providerAcceptedAtMs: NOW - 60000,
    ...options.thread,
  });

  return Object.freeze({
    campaignRunId: RUN,
    scope,
    thread,
    persistedRevalidationConfirmed: true,
    mailboxReadAuthorized: false,
    ...denied,
    ...options.receipt,
  });
}

function selection(changes = {}) {
  const current = evidence();

  return Object.freeze({
    campaignRunId: RUN,
    commitConfirmed: true,
    selectionOnly: true,
    mailboxReadAuthorized: false,
    ...denied,
    page: Object.freeze({
      status: "selected",
      scope: current.scope,
      threads: Object.freeze([current.thread]),
      nextCursor: null,
      mailboxReadAuthorized: false,
      ...denied,
    }),
    ...changes,
  });
}

function payload() {
  return {
    id: "thread101",
    messages: [
      {
        id: "original101",
        threadId: "thread101",
        internalDate: String(NOW - 60100),
        labelIds: ["SENT"],
      },
      {
        id: "incoming101",
        threadId: "thread101",
        internalDate: String(NOW - 30000),
        labelIds: ["INBOX"],
        snippet: "must not escape metadata",
        payload: {
          body: { data: "private-test-content" },
        },
      },
    ],
  };
}

function response(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

function harness(options = {}) {
  const events = [];
  const requests = [];
  const revalidations = [];

  const env = {
    ADMIN_USERNAME: "executive-test",
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: "true",
    SKIPPER_CORRESPONDENCE_SYNC_ENABLED: "true",
    [FLAG]: "true",
    ...options.env,
  };

  const config = {
    clientId: "isolated-client",
    clientSecret: "isolated-secret",
    agentId: "isolated-agent",
    mailbox: "skipper@example.test",
    redirectUri:
      "https://example.test/api/agent-plugins/oauth/google/callback",
    scopes: ["readonly-test", "compose-test"],
    ...options.config,
  };

  const state = {
    env,
    config,
    events,
    requests,
    revalidations,
    registrationEnabled: true,
  };

  const dependencies = {
    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled() {
        return state.registrationEnabled;
      },
    },

    "./skipper-campaign-incoming-revalidation": {
      async revalidateSkipperCampaignIncomingConversation(
        selected,
        reservation,
        cursor,
        signal
      ) {
        signal.throwIfAborted();

        const number = revalidations.length + 1;

        events.push("authority:" + number);

        revalidations.push({
          selected,
          reservation,
          cursor,
          signal,
        });

        if (options.revalidate) {
          return options.revalidate(
            number, state, signal
          );
        }

        return evidence();
      },
    },

    "./skipper-campaign-thread-metadata":
      validator,

    "./skipper-bounded-json":
      reader,

    "./skipper-google-config": {
      getSkipperGoogleConfig() {
        return {
          ...config,
          scopes: [...config.scopes],
        };
      },
    },

    "@/lib/agent-plugins/google-token": {
      async getValidSkipperGoogleAccessToken(signal) {
        signal.throwIfAborted();

        events.push("oauth");

        if (options.oauth) {
          return options.oauth(state, signal);
        }

        return TOKEN;
      },
    },
  };

  const gateway = load(
    gatewayCode,
    dependencies,
    {
      process: { env },

      async fetch(url, init) {
        init.signal.throwIfAborted();

        events.push("fetch");

        requests.push({
          url: new URL(String(url)),
          init,
        });

        if (options.fetch) {
          return options.fetch(state, init.signal);
        }

        return response(payload());
      },
    }
  );

  return {
    ...state,

    run(
      selected = selection(),
      reservation = RESERVATION,
      cursor = null,
      signal
    ) {
      return gateway.retrieveSkipperCampaignThreadMetadata(
        selected,
        reservation,
        cursor,
        signal
      );
    },
  };
}

test("valid gateway returns restricted metadata", async () => {
  const h = harness();

  const result = await h.run();

  assert.ok(result);
  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.campaignRequestId, REQUEST);
  assert.equal(result.authorityGeneration, GENERATION);
  assert.equal(result.reservationId, RESERVATION);

  assert.equal(result.providerMetadataRetrieved, true);
  assert.equal(result.persistedRevalidationConfirmed, true);
  assert.equal(result.metadataOnly, true);

  assert.equal(
    result.metadata.incomingCandidates.length, 1
  );

  assert.equal(
    result.metadata.incomingCandidates[0].messageId,
    "incoming101"
  );

  assert.deepEqual(h.events, [
    "authority:1",
    "oauth",
    "authority:2",
    "fetch",
    "authority:3",
  ]);

  assert.equal(h.requests.length, 1);
});

test("receipt grants no downstream operational authority", async () => {
  const result = await harness().run();

  for (const field of [
    "senderIdentityVerified",
    "contentReadAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
  ]) {
    assert.equal(result[field], false);
    assert.equal(result.metadata[field], false);
  }

  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.metadata));
  assert.ok(
    Object.isFrozen(result.metadata.incomingCandidates)
  );
});

test("provider request uses exact persisted thread", async () => {
  const h = harness();

  await h.run();

  const { url, init } = h.requests[0];

  assert.equal(
    url.origin,
    "https://gmail.googleapis.com"
  );

  assert.equal(
    url.pathname,
    "/gmail/v1/users/me/threads/thread101"
  );

  assert.equal(
    url.searchParams.get("format"),
    "metadata"
  );

  assert.equal(
    url.searchParams.get("fields"),
    "id,messages(id,threadId,internalDate,labelIds)"
  );

  assert.equal([...url.searchParams].length, 2);
  assert.equal(init.method, "GET");
  assert.equal(init.cache, "no-store");
  assert.equal(init.redirect, "error");
  assert.equal(init.body, undefined);

  assert.equal(
    init.headers.Authorization,
    "Bearer " + TOKEN
  );

  assert.ok(init.signal instanceof AbortSignal);
});

test("message content never escapes metadata receipt", async () => {
  const result = await harness().run();

  const serialized = JSON.stringify(result);

  assert.ok(!serialized.includes("private-test-content"));
  assert.ok(!serialized.includes("must not escape metadata"));
  assert.ok(!serialized.includes(TOKEN));
});

for (const flag of [
  FLAG,
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
]) {
  for (const value of [undefined, "false", "TRUE", "1"]) {
    test(
      "disabled flag: " + flag + "=" + value,
      async () => {
        const h = harness({
          env: { [flag]: value },
        });

        assert.equal(await h.run(), null);
        assert.equal(h.events.length, 0);
      }
    );
  }
}

test("missing executive configuration prevents operations", async () => {
  const h = harness({
    env: { ADMIN_USERNAME: "" },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.events.length, 0);
});

for (const [field, value] of [
  ["commitConfirmed", false],
  ["selectionOnly", false],
  ["mailboxReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test("invalid selection: " + field, async () => {
    const h = harness();

    assert.equal(
      await h.run(selection({ [field]: value })),
      null
    );

    assert.equal(h.events.length, 0);
  });
}

test("invalid reservation prevents operations", async () => {
  const h = harness();

  assert.equal(
    await h.run(selection(), "../invalid"),
    null
  );

  assert.equal(h.events.length, 0);
});

test("unfrozen selection is rejected", async () => {
  const h = harness();

  assert.equal(
    await h.run({ ...selection() }),
    null
  );

  assert.equal(h.events.length, 0);
});

for (const checkpoint of [1, 2, 3]) {
  test(
    "authority unavailable at checkpoint " + checkpoint,
    async () => {
      const h = harness({
        revalidate(number) {
          return number === checkpoint
            ? null
            : evidence();
        },
      });

      assert.equal(await h.run(), null);

      assert.equal(
        h.revalidations.length,
        checkpoint
      );

      assert.equal(
        h.requests.length,
        checkpoint === 3 ? 1 : 0
      );

      if (checkpoint === 1) {
        assert.ok(!h.events.includes("oauth"));
      }
    }
  );
}

for (const changes of [
  { scope: { stage: "incoming_replies" } },
  { scope: { scopeVerified: false } },
  { scope: { schedulerLockedInTransaction: false } },
  { scope: { incomingReadAuthorized: true } },
  { scope: { expiresAt: NOW / 1000 } },
  { scope: { authorizedAfter: NOW / 1000 + 1 } },
  { receipt: { persistedRevalidationConfirmed: false } },
  { receipt: { mailboxReadAuthorized: true } },
  { receipt: { transmissionAuthorized: true } },
  { thread: { providerThreadId: "../other" } },
  { thread: { providerMessageId: "invalid/message" } },
  { thread: { reservationId: "different" } },
]) {
  test(
    "invalid initial authority: " +
      JSON.stringify(changes),
    async () => {
      const h = harness({
        revalidate() {
          return evidence(changes);
        },
      });

      assert.equal(await h.run(), null);
      assert.deepEqual(h.events, ["authority:1"]);
    }
  );
}

for (const checkpoint of [2, 3]) {
  for (const changes of [
    { thread: { providerThreadId: "substituted" } },
    { thread: { providerMessageId: "substituted" } },
    { thread: { recipientEmail: "other@example.test" } },
    { thread: { memberId: 102 } },
    { scope: { repliesEnabled: false } },
    { scope: { notificationsEnabled: false } },
    { scope: { expiresAt: NOW / 1000 + 7200 } },
  ]) {
    test(
      "changed authority at checkpoint " +
        checkpoint + ": " + JSON.stringify(changes),
      async () => {
        const h = harness({
          revalidate(number) {
            return number === checkpoint
              ? evidence(changes)
              : evidence();
          },
        });

        assert.equal(await h.run(), null);

        assert.equal(
          h.requests.length,
          checkpoint === 3 ? 1 : 0
        );
      }
    );
  }
}

for (const token of [
  null,
  "",
  123,
  {},
  "token with spaces",
  "token\ninjection",
  "x".repeat(16385),
]) {
  test(
    "invalid dedicated token: " +
      JSON.stringify(token).slice(0, 60),
    async () => {
      const h = harness({
        oauth() {
          return token;
        },
      });

      assert.equal(await h.run(), null);
      assert.equal(h.requests.length, 0);
    }
  );
}

for (const [field, value] of [
  ["clientId", "changed-client"],
  ["clientSecret", "changed-secret"],
  ["agentId", "changed-agent"],
  ["mailbox", "other@example.test"],
  ["redirectUri", "https://other.example.test/callback"],
  ["scopes", ["changed-scope"]],
]) {
  test(
    "mailbox configuration changes during OAuth: " + field,
    async () => {
      const h = harness({
        oauth(state) {
          state.config[field] = value;
          return TOKEN;
        },
      });

      await assert.rejects(
        h.run(),
        /CAMPAIGN_THREAD_GATEWAY_MAILBOX_CHANGED/
      );

      assert.equal(h.requests.length, 0);
    }
  );
}

test("invalid configured mailbox prevents OAuth", async () => {
  const h = harness({
    config: { mailbox: "invalid-mailbox" },
  });

  assert.equal(await h.run(), null);
  assert.deepEqual(h.events, ["authority:1"]);
});

test("gateway disabled during OAuth prevents retrieval", async () => {
  const h = harness({
    oauth(state) {
      state.env[FLAG] = "false";
      return TOKEN;
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_THREAD_GATEWAY_AUTHORIZATION_CHANGED/
  );

  assert.equal(h.requests.length, 0);
});

test("executive changes during OAuth prevent retrieval", async () => {
  const h = harness({
    oauth(state) {
      state.env.ADMIN_USERNAME = "different-executive";
      return TOKEN;
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_THREAD_GATEWAY_AUTHORIZATION_CHANGED/
  );

  assert.equal(h.requests.length, 0);
});

test("gateway disabled during retrieval discards response", async () => {
  const h = harness({
    fetch(state) {
      state.env[FLAG] = "false";
      return response(payload());
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_THREAD_GATEWAY_AUTHORIZATION_CHANGED/
  );

  assert.equal(h.requests.length, 1);
});

test("mailbox changes during retrieval discard response", async () => {
  const h = harness({
    fetch(state) {
      state.config.mailbox = "other@example.test";
      return response(payload());
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_THREAD_GATEWAY_MAILBOX_CHANGED/
  );

  assert.equal(h.requests.length, 1);
});

for (const status of [401, 403, 404, 429, 500]) {
  test("provider HTTP failure: " + status, async () => {
    const h = harness({
      fetch() {
        return response({ error: "test" }, status);
      },
    });

    await assert.rejects(
      h.run(),
      /Provider response unavailable/
    );

    assert.equal(h.requests.length, 1);
  });
}

test("oversized provider response is rejected", async () => {
  const h = harness({
    fetch() {
      return response({
        data: "x".repeat(262145),
      });
    },
  });

  await assert.rejects(
    h.run(),
    /Provider response exceeds limit/
  );

  assert.equal(h.requests.length, 1);
});

test("malformed provider JSON is rejected", async () => {
  const h = harness({
    fetch() {
      return new Response("{invalid");
    },
  });

  await assert.rejects(h.run());

  assert.equal(h.requests.length, 1);
});

test("substituted provider thread is rejected", async () => {
  const h = harness({
    fetch() {
      return response({
        ...payload(),
        id: "unrelated-thread",
      });
    },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.requests.length, 1);
});

test("missing original message is rejected", async () => {
  const h = harness({
    fetch() {
      const value = payload();

      value.messages.shift();

      return response(value);
    },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.requests.length, 1);
});

test("provider failure never triggers automatic retry", async () => {
  const h = harness({
    fetch() {
      throw new Error("Simulated network failure");
    },
  });

  await assert.rejects(
    h.run(),
    /Simulated network failure/
  );

  assert.equal(h.requests.length, 1);
});

test("pre-cancelled invocation performs no operations", async () => {
  const controller = new AbortController();

  controller.abort();

  const h = harness();

  await assert.rejects(
    h.run(
      selection(),
      RESERVATION,
      null,
      controller.signal
    )
  );

  assert.equal(h.events.length, 0);
});

test("cancellation during OAuth prevents retrieval", async () => {
  const controller = new AbortController();

  const h = harness({
    oauth() {
      controller.abort();
      return TOKEN;
    },
  });

  await assert.rejects(
    h.run(
      selection(),
      RESERVATION,
      null,
      controller.signal
    )
  );

  assert.equal(h.requests.length, 0);
});

test("cancellation during provider request denies metadata", async () => {
  const controller = new AbortController();

  const h = harness({
    fetch() {
      controller.abort();
      return response(payload());
    },
  });

  await assert.rejects(
    h.run(
      selection(),
      RESERVATION,
      null,
      controller.signal
    )
  );

  assert.equal(h.requests.length, 1);
});

test("cancellation during final revalidation denies metadata", async () => {
  const controller = new AbortController();

  const h = harness({
    revalidate(number) {
      if (number === 3) controller.abort();
      return evidence();
    },
  });

  await assert.rejects(
    h.run(
      selection(),
      RESERVATION,
      null,
      controller.signal
    )
  );

  assert.equal(h.requests.length, 1);
});

test("cursor snapshot remains stable across awaits", async () => {
  const cursor = {
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    afterReservationId: "skipper-" + "0".repeat(64),
  };

  const original = cursor.afterReservationId;

  const h = harness({
    oauth() {
      cursor.afterReservationId =
        "skipper-" + "f".repeat(64);

      return TOKEN;
    },
  });

  assert.ok(
    await h.run(selection(), RESERVATION, cursor)
  );

  assert.equal(h.revalidations.length, 3);

  for (const entry of h.revalidations) {
    assert.equal(
      entry.cursor.afterReservationId,
      original
    );

    assert.ok(Object.isFrozen(entry.cursor));

    assert.equal(
      entry.cursor,
      h.revalidations[0].cursor
    );
  }
});

test("cursor accessor is rejected without execution", async () => {
  let accessed = false;

  const cursor = {
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,

    get afterReservationId() {
      accessed = true;
      return RESERVATION;
    },
  };

  const h = harness();

  assert.equal(
    await h.run(selection(), RESERVATION, cursor),
    null
  );

  assert.equal(accessed, false);
  assert.equal(h.events.length, 0);
});

test("source excludes operational transmission capabilities", () => {
  const source = fs.readFileSync(
    path.join(
      directory,
      "skipper-campaign-thread-gateway.ts"
    ),
    "utf8"
  );

  assert.doesNotMatch(
    source,
    /messages\/send|drafts\/send|method: "POST"|getValidGoogleAccessTokenForAgent/
  );

  assert.equal(
    (source.match(/await fetch\(/g) || []).length,
    1
  );

  assert.equal(
    (
      source.match(
        /await revalidateSkipperCampaignIncomingConversation\(/g
      ) || []
    ).length,
    3
  );
});
