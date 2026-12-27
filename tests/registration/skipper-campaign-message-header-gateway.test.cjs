const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const directory = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const NOW = 1800000000000;

const RUN =
  "55555555-5555-4555-8555-555555555555";

const REQUEST =
  "22222222-2222-4222-8222-222222222222";

const GENERATION =
  "11111111-1111-4111-8111-111111111111";

const RESERVATION = "skipper-" + "a".repeat(64);

const FLAG =
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED";

const TOKEN = "isolated-header-test-token";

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
      if (name === "node:crypto") {
        return {
          createHash: require("node:crypto").createHash,
        };
      }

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

const gatewayCode = compile(
  "skipper-campaign-message-header-gateway"
);

const normalizer = load(
  compile("skipper-correspondence-identity")
);

const subjectExtractor = load(
  compile("skipper-campaign-message-subject")
);

const identityValidator = load(
  compile("skipper-campaign-message-identity"),
  {
    "./skipper-campaign-message-subject":
      subjectExtractor,
    "./skipper-correspondence-identity":
      normalizer,
  }
);

const threadValidator = load(
  compile("skipper-campaign-thread-metadata")
);

const reader = load(
  compile("skipper-bounded-json")
);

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

function threadPayload() {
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
      },
    ],
  };
}

function threadReceipt(changes = {}) {
  const metadata =
    threadValidator.validateSkipperCampaignThreadMetadata(
      threadPayload(),
      evidence().thread
    );

  assert.ok(metadata);

  return Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    reservationId: RESERVATION,
    metadata,
    persistedRevalidationConfirmed: true,
    providerMetadataRetrieved: true,
    metadataOnly: true,
    senderIdentityVerified: false,
    contentReadAuthorized: false,
    ...denied,
    ...changes,
  });
}

function messagePayload() {
  return {
    id: "incoming101",
    threadId: "thread101",
    internalDate: String(NOW - 30000),
    labelIds: ["INBOX"],
    payload: {
      headers: [
        {
          name: "From",
          value: "Member <member@example.test>",
        },
        {
          name: "To",
          value: "skipper@example.test",
        },
        {
          name: "Subject",
          value: "Private test subject",
        },
        {
          name: "Message-ID",
          value: "<incoming101@example.test>",
        },
      ],
    },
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
  const state = {
    events: [],
    requests: [],
    revalidations: [],
    registrationEnabled: true,
    env: {
      ADMIN_USERNAME: "executive-test",
      SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: "true",
      SKIPPER_CORRESPONDENCE_SYNC_ENABLED: "true",
      SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED: "true",
      [FLAG]: "true",
      ...options.env,
    },
    config: {
      clientId: "isolated-client",
      clientSecret: "isolated-secret",
      agentId: "isolated-agent",
      mailbox: "skipper@example.test",
      redirectUri:
        "https://example.test/api/agent-plugins/oauth/google/callback",
      scopes: ["readonly-test", "compose-test"],
      ...options.config,
    },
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

        const number = state.revalidations.length + 1;

        state.events.push("authority:" + number);

        state.revalidations.push({
          selected,
          reservation,
          cursor,
          signal,
        });

        return options.revalidate
          ? options.revalidate(number, state, signal)
          : evidence();
      },
    },

    "./skipper-campaign-thread-gateway": {
      async retrieveSkipperCampaignThreadMetadata(
        selected,
        reservation,
        cursor,
        signal
      ) {
        signal.throwIfAborted();

        state.events.push("thread");

        return options.thread
          ? options.thread(state, signal)
          : threadReceipt();
      },
    },

    "./skipper-campaign-message-identity":
      identityValidator,

    "./skipper-correspondence-identity":
      normalizer,

    "./skipper-bounded-json":
      reader,

    "./skipper-google-config": {
      getSkipperGoogleConfig() {
        return {
          ...state.config,
          scopes: [...state.config.scopes],
        };
      },
    },

    "@/lib/agent-plugins/google-token": {
      async getValidSkipperGoogleAccessToken(signal) {
        signal.throwIfAborted();

        state.events.push("oauth");

        return options.oauth
          ? options.oauth(state, signal)
          : TOKEN;
      },
    },
  };

  const gateway = load(
    gatewayCode,
    dependencies,
    {
      process: { env: state.env },

      async fetch(url, init) {
        state.events.push("fetch");

        state.requests.push({
          url: String(url),
          init,
        });

        return options.fetch
          ? options.fetch(state, url, init)
          : response(messagePayload());
      },
    }
  );

  state.run = (
    candidate = "incoming101",
    selected = selection(),
    reservation = RESERVATION,
    cursor = null,
    signal
  ) =>
    gateway.retrieveSkipperCampaignMessageHeaders(
      selected,
      reservation,
      candidate,
      cursor,
      signal
    );

  return state;
}

test("valid incoming message produces restricted identity evidence", async () => {
  const h = harness();

  const result = await h.run();

  assert.ok(result);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.identity));

  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.campaignRequestId, REQUEST);
  assert.equal(result.authorityGeneration, GENERATION);
  assert.equal(result.reservationId, RESERVATION);

  assert.equal(result.providerHeadersRetrieved, true);
  assert.equal(result.persistedRevalidationConfirmed, true);
  assert.equal(result.metadataOnly, true);

  assert.equal(result.identity.providerMessageId, "incoming101");
  assert.equal(result.identity.providerThreadId, "thread101");
  assert.equal(result.identity.senderEmail, "member@example.test");
  assert.equal(result.identity.recipientMailbox, "skipper@example.test");

  assert.deepEqual(h.events, [
    "authority:1",
    "thread",
    "authority:2",
    "oauth",
    "authority:3",
    "fetch",
    "authority:4",
  ]);
});

test("all downstream authority remains withheld", async () => {
  const result = await harness().run();

  for (const field of [
    "senderIdentityVerified",
    "cryptographicAuthenticationVerified",
    "contentReadAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
  ]) {
    assert.equal(result[field], false);
    assert.equal(result.identity[field], false);
  }
});

test("provider request is restricted to selected message headers", async () => {
  const h = harness();

  await h.run();

  assert.equal(h.requests.length, 1);

  const request = h.requests[0];
  const url = new URL(request.url);

  assert.equal(url.origin, "https://gmail.googleapis.com");

  assert.equal(
    url.pathname,
    "/gmail/v1/users/me/messages/incoming101"
  );

  assert.equal(
    url.searchParams.get("format"),
    "metadata"
  );

  assert.equal(
    url.searchParams.get("fields"),
    "id,threadId,internalDate,labelIds,payload(headers(name,value))"
  );

  const headers = url.searchParams.getAll("metadataHeaders");

  assert.equal(headers.length, 24);
  assert.equal(new Set(headers).size, 24);

  for (const name of [
    "From", "To", "Cc", "Sender", "Reply-To",
    "Delivered-To", "Message-ID", "Subject",
    "References", "In-Reply-To", "Auto-Submitted",
    "Precedence", "Return-Path", "List-Id",
    "List-Unsubscribe", "X-Autoreply",
    "X-Autorespond", "X-Auto-Response-Suppress",
    "X-Failed-Recipients", "Resent-From",
    "Resent-Sender", "Resent-To", "Resent-Cc",
    "Resent-Bcc",
  ]) {
    assert.ok(headers.includes(name), name);
  }

  assert.equal(request.init.method, "GET");
  assert.equal(request.init.cache, "no-store");
  assert.equal(request.init.redirect, "error");
  assert.equal(request.init.body, undefined);

  assert.equal(
    request.init.headers.Authorization,
    "Bearer " + TOKEN
  );

  assert.ok(request.init.signal);
});

test("raw headers, subjects, bodies and credentials are not returned", async () => {
  const h = harness({
    fetch() {
      const payload = messagePayload();

      payload.snippet = "private-snippet";
      payload.payload.body = {
        data: "private-body",
      };

      return response(payload);
    },
  });

  const result = await h.run();

  assert.ok(result);

  const serialized = JSON.stringify(result);

  for (const secret of [
    TOKEN,
    "isolated-secret",
    "Private test subject",
    "private-snippet",
    "private-body",
  ]) {
    assert.equal(serialized.includes(secret), false);
  }
});

for (const flag of [
  FLAG,
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
]) {
  for (const value of [undefined, "false", "TRUE", "1"]) {
    test(`disabled flag ${flag}: ${value}`, async () => {
      const h = harness({
        env: { [flag]: value },
      });

      assert.equal(await h.run(), null);
      assert.equal(h.events.length, 0);
    });
  }
}

test("registration execution disabled prevents all access", async () => {
  const h = harness();

  h.registrationEnabled = false;

  assert.equal(await h.run(), null);
  assert.equal(h.events.length, 0);
});

test("missing executive identity prevents all access", async () => {
  const h = harness({
    env: { ADMIN_USERNAME: " " },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.events.length, 0);
});

for (const candidate of [
  "",
  null,
  123,
  "../messages",
  "incoming/101",
  "incoming?101",
  "a".repeat(192),
]) {
  test(`invalid candidate selector: ${String(candidate)}`, async () => {
    const h = harness();

    assert.equal(await h.run(candidate), null);
    assert.equal(h.events.length, 0);
  });
}

test("arbitrary message identifier cannot trigger header retrieval", async () => {
  const h = harness();

  assert.equal(
    await h.run("unrelatedMessage"),
    null
  );

  assert.equal(h.requests.length, 0);
  assert.equal(h.events.includes("oauth"), false);
});

test("original outbound message cannot be selected", async () => {
  const h = harness();

  assert.equal(await h.run("original101"), null);
  assert.deepEqual(h.events, ["authority:1"]);
});

test("invalid reservation prevents all access", async () => {
  const h = harness();

  assert.equal(
    await h.run("incoming101", selection(), "invalid"),
    null
  );

  assert.equal(h.events.length, 0);
});

test("unfrozen selection is rejected", async () => {
  const h = harness();

  assert.equal(
    await h.run("incoming101", { ...selection() }),
    null
  );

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
  test(`invalid selection field ${field}`, async () => {
    const h = harness();

    assert.equal(
      await h.run(
        "incoming101",
        selection({ [field]: value })
      ),
      null
    );

    assert.equal(h.events.length, 0);
  });
}

for (const checkpoint of [1, 2, 3, 4]) {
  test(`missing persisted authority at checkpoint ${checkpoint}`, async () => {
    const h = harness({
      revalidate(number) {
        return number === checkpoint
          ? null
          : evidence();
      },
    });

    assert.equal(await h.run(), null);

    assert.equal(
      h.requests.length,
      checkpoint === 4 ? 1 : 0
    );
  });
}

for (const changes of [
  { stage: "incoming_replies" },
  { scopeVerified: false },
  { schedulerLockedInTransaction: false },
  { incomingReadAuthorized: true },
  { expiresAt: NOW / 1000 },
  { authorizedAfter: NOW / 1000 + 1 },
  { transmissionAuthorized: true },
]) {
  test(`invalid initial scope ${JSON.stringify(changes)}`, async () => {
    const h = harness({
      revalidate() {
        return evidence({ scope: changes });
      },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.requests.length, 0);
    assert.equal(h.events.includes("thread"), false);
  });
}

for (const checkpoint of [2, 3, 4]) {
  for (const changes of [
    { thread: { recipientEmail: "other@example.test" } },
    { thread: { memberId: 102 } },
    { thread: { providerThreadId: "otherThread" } },
    { thread: { providerMessageId: "otherOriginal" } },
    { scope: { repliesEnabled: false } },
    { scope: { notificationsEnabled: false } },
    { scope: { expiresAt: NOW / 1000 + 1800 } },
  ]) {
    test(`authority changed at checkpoint ${checkpoint}: ${JSON.stringify(changes)}`, async () => {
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
        checkpoint === 4 ? 1 : 0
      );
    });
  }
}

test("missing fresh thread receipt prevents header access", async () => {
  const h = harness({
    thread() {
      return null;
    },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.requests.length, 0);
});

for (const [field, value] of [
  ["campaignRunId", "otherRun"],
  ["campaignRequestId", "otherRequest"],
  ["authorityGeneration", "otherGeneration"],
  ["reservationId", "otherReservation"],
  ["persistedRevalidationConfirmed", false],
  ["providerMetadataRetrieved", false],
  ["metadataOnly", false],
  ["senderIdentityVerified", true],
  ["contentReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test(`invalid thread receipt field ${field}`, async () => {
    const h = harness({
      thread() {
        return threadReceipt({
          [field]: value,
        });
      },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.requests.length, 0);
    assert.equal(h.events.includes("oauth"), false);
  });
}

function changedMetadata(changes) {
  const receipt = threadReceipt();

  return threadReceipt({
    metadata: Object.freeze({
      ...receipt.metadata,
      ...changes,
    }),
  });
}

for (const [field, value] of [
  ["reservationId", "otherReservation"],
  ["providerThreadId", "otherThread"],
  ["originalProviderMessageId", "otherOriginal"],
  ["originalMessageVerified", false],
  ["metadataOnly", false],
  ["senderIdentityVerified", true],
  ["contentReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["incomingCandidates", Object.freeze([])],
]) {
  test(`invalid thread metadata field ${field}`, async () => {
    const h = harness({
      thread() {
        return changedMetadata({
          [field]: value,
        });
      },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.requests.length, 0);
  });
}

function changedCandidate(changes) {
  const candidate =
    threadReceipt().metadata.incomingCandidates[0];

  return changedMetadata({
    incomingCandidates: Object.freeze([
      Object.freeze({
        ...candidate,
        ...changes,
      }),
    ]),
  });
}

for (const changes of [
  { threadId: "otherThread" },
  { internalDateMs: NOW + 1 },
  { internalDateMs: NOW - 60000 },
  { labels: Object.freeze(["SENT"]) },
  { labels: Object.freeze(["DRAFT"]) },
  { labels: Object.freeze(["SPAM"]) },
  { labels: Object.freeze(["TRASH"]) },
  { labels: Object.freeze(["INBOX", "INBOX"]) },
  { labels: ["INBOX"] },
]) {
  test(`invalid candidate evidence ${JSON.stringify(changes)}`, async () => {
    const h = harness({
      thread() {
        return changedCandidate(changes);
      },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.requests.length, 0);
  });
}

test("duplicate candidate evidence is rejected", async () => {
  const candidate =
    threadReceipt().metadata.incomingCandidates[0];

  const h = harness({
    thread() {
      return changedMetadata({
        incomingCandidates: Object.freeze([
          candidate,
          candidate,
        ]),
      });
    },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.requests.length, 0);
});

for (const token of [
  null,
  "",
  123,
  "invalid token",
  "invalid\nheader",
  "a".repeat(16385),
]) {
  test(`invalid dedicated token ${String(token).slice(0, 30)}`, async () => {
    const h = harness({
      oauth() {
        return token;
      },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.requests.length, 0);
  });
}

for (const [field, value] of [
  ["clientId", "changed-client"],
  ["clientSecret", "changed-secret"],
  ["agentId", "changed-agent"],
  ["mailbox", "other@example.test"],
  ["redirectUri", "https://other.example.test/callback"],
  ["scopes", ["changed-scope"]],
]) {
  test(`mailbox configuration changes during OAuth: ${field}`, async () => {
    const h = harness({
      oauth(state) {
        state.config[field] = value;
        return TOKEN;
      },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_MESSAGE_HEADER_MAILBOX_CHANGED/
    );

    assert.equal(h.requests.length, 0);
  });
}

test("header gateway disabled during thread retrieval", async () => {
  const h = harness({
    thread(state) {
      state.env[FLAG] = "false";
      return threadReceipt();
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_MESSAGE_HEADER_AUTHORIZATION_CHANGED/
  );

  assert.equal(h.requests.length, 0);
});

test("executive identity changes during OAuth", async () => {
  const h = harness({
    oauth(state) {
      state.env.ADMIN_USERNAME = "other-executive";
      return TOKEN;
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_MESSAGE_HEADER_AUTHORIZATION_CHANGED/
  );

  assert.equal(h.requests.length, 0);
});

test("disabled gateway discards provider response", async () => {
  const h = harness({
    fetch(state) {
      state.env[FLAG] = "false";
      return response(messagePayload());
    },
  });

  await assert.rejects(h.run());

  assert.equal(h.requests.length, 1);
  assert.equal(h.revalidations.length, 3);
});

for (const status of [401, 403, 404, 429, 500]) {
  test(`provider HTTP ${status} is rejected without retry`, async () => {
    const h = harness({
      fetch() {
        return response({
          error: "private-provider-error",
        }, status);
      },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_MESSAGE_HEADER_PROVIDER_FAILED/
    );

    assert.equal(h.requests.length, 1);
  });
}

test("oversized provider response is rejected", async () => {
  const h = harness({
    fetch() {
      return response({
        data: "a".repeat(131073),
      });
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_MESSAGE_HEADER_PROVIDER_FAILED/
  );

  assert.equal(h.requests.length, 1);
});

test("malformed JSON is rejected", async () => {
  const h = harness({
    fetch() {
      return new Response("{invalid-json");
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_MESSAGE_HEADER_PROVIDER_FAILED/
  );
});

test("provider errors are sanitized", async () => {
  const h = harness({
    fetch() {
      throw new Error(
        "credential-bearing-error " + TOKEN
      );
    },
  });

  await assert.rejects(h.run(), error => {
    assert.equal(
      error.message,
      "CAMPAIGN_MESSAGE_HEADER_PROVIDER_FAILED"
    );

    assert.equal(
      error.message.includes(TOKEN),
      false
    );

    return true;
  });

  assert.equal(h.requests.length, 1);
});

for (const [field, value] of [
  ["id", "unrelatedMessage"],
  ["threadId", "unrelatedThread"],
  ["internalDate", String(NOW - 20000)],
  ["labelIds", ["SPAM"]],
  ["labelIds", ["SENT"]],
  ["labelIds", ["TRASH"]],
]) {
  test(`provider message substitution ${field}: ${value}`, async () => {
    const h = harness({
      fetch() {
        return response({
          ...messagePayload(),
          [field]: value,
        });
      },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.requests.length, 1);
    assert.equal(h.revalidations.length, 3);
  });
}

for (const [name, value] of [
  ["From", "attacker@example.test"],
  ["To", "other@example.test"],
  ["Reply-To", "attacker@example.test"],
  ["Sender", "attacker@example.test"],
  ["Delivered-To", "other@example.test"],
  ["Auto-Submitted", "auto-replied"],
  ["Precedence", "bulk"],
  ["Return-Path", "<>"],
  ["List-Id", "mailing-list"],
  ["X-Autoreply", "yes"],
  ["Resent-From", "other@example.test"],
]) {
  test(`identity validator rejects ${name}: ${value}`, async () => {
    const h = harness({
      fetch() {
        const payload = messagePayload();

        payload.payload.headers =
          payload.payload.headers.filter(
            header => header.name !== name
          );

        payload.payload.headers.push({
          name,
          value,
        });

        return response(payload);
      },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.requests.length, 1);
    assert.equal(h.revalidations.length, 3);
  });
}

test("authentication header claims cannot elevate authority", async () => {
  const h = harness({
    fetch() {
      const payload = messagePayload();

      payload.payload.headers.push({
        name: "Authentication-Results",
        value: "mx.google.com; dkim=pass; spf=pass; dmarc=pass",
      });

      return response(payload);
    },
  });

  const result = await h.run();

  assert.ok(result);

  assert.equal(result.senderIdentityVerified, false);

  assert.equal(
    result.cryptographicAuthenticationVerified,
    false
  );

  assert.equal(result.replyAuthorized, false);
  assert.equal(result.contentReadAuthorized, false);
});

test("pre-aborted operation makes no requests", async () => {
  const h = harness();
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(
    h.run(
      "incoming101",
      selection(),
      RESERVATION,
      null,
      controller.signal
    )
  );

  assert.equal(h.events.length, 0);
});

for (const phase of ["thread", "oauth", "fetch"]) {
  test(`cancellation during ${phase} prevents evidence return`, async () => {
    const controller = new AbortController();

    const h = harness({
      [phase]() {
        controller.abort();

        if (phase === "thread") {
          return threadReceipt();
        }

        if (phase === "oauth") {
          return TOKEN;
        }

        return response(messagePayload());
      },
    });

    await assert.rejects(
      h.run(
        "incoming101",
        selection(),
        RESERVATION,
        null,
        controller.signal
      )
    );

    assert.equal(
      h.requests.length,
      phase === "fetch" ? 1 : 0
    );
  });
}

test("cancellation during final authority check discards evidence", async () => {
  const controller = new AbortController();

  const h = harness({
    revalidate(number) {
      if (number === 4) controller.abort();

      return evidence();
    },
  });

  await assert.rejects(
    h.run(
      "incoming101",
      selection(),
      RESERVATION,
      null,
      controller.signal
    )
  );

  assert.equal(h.requests.length, 1);
});

test("cursor is snapshotted before asynchronous operations", async () => {
  const cursor = {
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    afterReservationId: "skipper-" + "0".repeat(64),
  };

  const original = cursor.afterReservationId;

  const h = harness({
    thread() {
      cursor.afterReservationId = "changed";

      return threadReceipt();
    },
  });

  assert.ok(
    await h.run(
      "incoming101",
      selection(),
      RESERVATION,
      cursor
    )
  );

  for (const check of h.revalidations) {
    assert.ok(Object.isFrozen(check.cursor));

    assert.equal(
      check.cursor.afterReservationId,
      original
    );
  }
});

test("cursor accessors are rejected without invocation", async () => {
  const h = harness();

  let invoked = false;

  const cursor = {
    get campaignRequestId() {
      invoked = true;
      return REQUEST;
    },
    authorityGeneration: GENERATION,
    afterReservationId: RESERVATION,
  };

  assert.equal(
    await h.run(
      "incoming101",
      selection(),
      RESERVATION,
      cursor
    ),
    null
  );

  assert.equal(invoked, false);
  assert.equal(h.events.length, 0);
});

test("source has no transmission or unrestricted content capability", () => {
  const source = fs.readFileSync(
    path.join(
      directory,
      "skipper-campaign-message-header-gateway.ts"
    ),
    "utf8"
  );

  assert.equal(
    (source.match(/await fetch\(url/g) || []).length,
    1
  );

  assert.equal(
    (
      source.match(
        /await revalidateSkipperCampaignIncomingConversation\(/g
      ) || []
    ).length,
    4
  );

  assert.doesNotMatch(
    source,
    /messages\/send|method: "POST"|format", "full"|format", "raw"|getValidGoogleAccessToken/
  );
});

test("header gateway returns digest without plaintext subject",
  async () => {
    const h = harness();

    const result = await h.run();

    assert.ok(result);
    assert.ok(Object.isFrozen(result.identity));

    const expected = require("node:crypto")
      .createHash("sha256")
      .update(
        JSON.stringify([
          "skipper-campaign-message-subject-v1",
          "Private test subject",
        ]),
        "utf8"
      )
      .digest("hex");

    assert.equal(
      result.identity.subjectDigest,
      expected
    );

    assert.ok(
      !JSON.stringify(result).includes(
        "Private test subject"
      )
    );

    assert.equal(result.replyAuthorized, false);
    assert.equal(result.transmissionAuthorized, false);
  }
);
