const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const path = require("node:path");

const RUN = "11111111-1111-4111-8111-111111111111";
const REQUEST = "22222222-2222-4222-8222-222222222222";
const GENERATION = "33333333-3333-4333-8333-333333333333";
const ATTEMPT = "44444444-4444-4444-8444-444444444444";
const CLAIM = "55555555-5555-4555-8555-555555555555";
const OUTREACH = "66666666-6666-4666-8666-666666666666";
const OTHER = "77777777-7777-4777-8777-777777777777";

const RESERVATION = "skipper-" + "a".repeat(64);

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
];

const DENIED = {
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
};

const ERROR =
  /CAMPAIGN_INCOMING_PERSISTENCE_AUTHORIZATION_UNVERIFIED/;

const filename = path.resolve(
  __dirname,
  "../../src/lib/executive-agent/",
  "skipper-campaign-incoming-persistence-authorization.ts"
);

const compiled = ts.transpileModule(
  fs.readFileSync(filename, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true,
    },
  }
).outputText;

function fixture() {
  const now = Math.floor(Date.now() / 1000);

  const scope = Object.freeze({
    status: "selected",
    campaignRunId: RUN,
    stage: "incoming_sync",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    initialAuthorityGeneration: GENERATION,
    authorizedBy: 17,
    authorizedAfter: now - 60,
    expiresAt: now + 3540,
    durationHours: 1,
    repliesEnabled: true,
    notificationsEnabled: true,
    scopeVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    ownershipReleaseAllowed: false,
    commitConfirmed: false,
    ...DENIED,
  });

  const thread = Object.freeze({
    reservationId: RESERVATION,
    registrationAttemptId: ATTEMPT,
    registrationClaimId: CLAIM,
    outreachRunId: OUTREACH,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 17,
    memberId: 42,
    recipientEmail: "member@example.com",
    providerMessageId: "OutboundMessage",
    providerThreadId: "ProviderThread",
    providerAcceptedAtMs: (now - 30) * 1000,
  });

  const page = Object.freeze({
    status: "selected",
    scope,
    threads: Object.freeze([thread]),
    nextCursor: null,
    mailboxReadAuthorized: false,
    ...DENIED,
  });

  const selection = Object.freeze({
    campaignRunId: RUN,
    page,
    commitConfirmed: true,
    selectionOnly: true,
    mailboxReadAuthorized: false,
    ownershipReleaseAllowed: false,
    ...DENIED,
  });

  return { scope, thread, page, selection };
}

function harness(options = {}) {
  const f = fixture();

  const env = {
    ADMIN_USERNAME: "executive-test",
    ...Object.fromEntries(
      FLAGS.map(flag => [flag, "true"])
    ),
    ...options.env,
  };

  const state = {
    enabled: true,
    calls: [],
    fresh: f.page,
    onInspect: null,
  };

  const transaction = Object.freeze({
    execute() {
      throw new Error("UNEXPECTED_DIRECT_SQL");
    },
  });

  const controller = new AbortController();

  const module = { exports: {} };

  vm.runInNewContext(
    compiled,
    {
      module,
      exports: module.exports,
      process: { env },
      require(name) {
        if (name === "./skipper-campaign-database-binding")
          return require("./skipper-campaign-database-binding-fixture.cjs")(env);

        if (name === "server-only") return {};

        if (
          name ===
          "./skipper-campaign-registration-claim"
        ) {
          return {
            campaignRegistrationEnabled:
              () => state.enabled,
          };
        }

        if (
          name ===
          "./skipper-campaign-conversation-threads"
        ) {
          return {
            async inspectLockedSkipperCampaignConversationThreads(
              tx, run, cursor, signal
            ) {
              state.calls.push({
                tx, run, cursor, signal,
              });

              if (state.onInspect) {
                await state.onInspect();
              }

              return state.fresh;
            },
          };
        }

        throw new Error(
          "UNEXPECTED_DEPENDENCY: " + name
        );
      },
    },
    { filename }
  );

  const inspect =
    module.exports
      .inspectLockedSkipperCampaignIncomingPersistenceAuthorization;

  assert.equal(typeof inspect, "function");

  return {
    ...f,
    env,
    state,
    transaction,
    controller,

    invoke(
      selection = f.selection,
      reservation = RESERVATION,
      cursor = null
    ) {
      return inspect(
        transaction,
        selection,
        reservation,
        cursor,
        controller.signal
      );
    },

    replaceScope(patch) {
      state.fresh = Object.freeze({
        ...f.page,
        scope: Object.freeze({
          ...f.scope,
          ...patch,
        }),
      });
    },

    replaceThread(patch) {
      state.fresh = Object.freeze({
        ...f.page,
        threads: Object.freeze([
          Object.freeze({
            ...f.thread,
            ...patch,
          }),
        ]),
      });
    },
  };
}

test("valid authorization returns restricted locked evidence", async () => {
  const h = harness();
  const result = await h.invoke();

  assert.ok(Object.isFrozen(result));
  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.scope, h.scope);
  assert.equal(result.thread, h.thread);

  assert.equal(
    result.persistedAuthorizationConfirmed,
    true
  );

  assert.equal(
    result.conversationLockedInTransaction,
    true
  );

  assert.equal(
    result.schedulerLockedInTransaction,
    true
  );

  for (const field of [
    "persistenceAuthorized",
    "commitConfirmed",
    "mailboxReadAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
  ]) {
    assert.equal(result[field], false);
  }

  assert.equal(h.state.calls.length, 1);
});

test("uses exact caller transaction and cancellation signal", async () => {
  const h = harness();

  const cursor = Object.freeze({
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    afterReservationId:
      "skipper-" + "0".repeat(64),
  });

  await h.invoke(
    h.selection,
    RESERVATION,
    cursor
  );

  const call = h.state.calls[0];

  assert.equal(call.tx, h.transaction);
  assert.equal(call.run, RUN);
  assert.equal(call.cursor, cursor);
  assert.equal(
    call.signal,
    h.controller.signal
  );
});

for (const flag of FLAGS) {
  test(`disabled flag rejects before inspection: ${flag}`, async () => {
    const h = harness();

    h.env[flag] = "false";

    await assert.rejects(h.invoke(), ERROR);

    assert.equal(h.state.calls.length, 0);
  });

  test(`flag disabled during inspection: ${flag}`, async () => {
    const h = harness();

    h.state.onInspect = () => {
      h.env[flag] = "false";
    };

    await assert.rejects(h.invoke(), ERROR);
  });
}

test("disabled registration execution rejects", async () => {
  const h = harness();

  h.state.enabled = false;

  await assert.rejects(h.invoke(), ERROR);
  assert.equal(h.state.calls.length, 0);
});

test("registration execution disabled during inspection rejects", async () => {
  const h = harness();

  h.state.onInspect = () => {
    h.state.enabled = false;
  };

  await assert.rejects(h.invoke(), ERROR);
});

test("missing executive configuration rejects", async () => {
  const h = harness();

  delete h.env.ADMIN_USERNAME;

  await assert.rejects(h.invoke(), ERROR);
  assert.equal(h.state.calls.length, 0);
});

test("executive configuration change rejects", async () => {
  const h = harness();

  h.state.onInspect = () => {
    h.env.ADMIN_USERNAME = "different-executive";
  };

  await assert.rejects(h.invoke(), ERROR);
});

for (const [field, value] of [
  ["commitConfirmed", false],
  ["selectionOnly", false],
  ["mailboxReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["campaignRunId", OTHER],
]) {
  test(`invalid prior selection rejected: ${field}`, async () => {
    const h = harness();

    const selection = Object.freeze({
      ...h.selection,
      [field]: value,
    });

    await assert.rejects(
      h.invoke(selection),
      ERROR
    );

    assert.equal(h.state.calls.length, 0);
  });
}

test("mutable prior selection rejected", async () => {
  const h = harness();

  await assert.rejects(
    h.invoke({ ...h.selection }),
    ERROR
  );
});

test("mutable prior thread rejected", async () => {
  const h = harness();

  const page = Object.freeze({
    ...h.page,
    threads: Object.freeze([
      { ...h.thread },
    ]),
  });

  await assert.rejects(
    h.invoke(Object.freeze({
      ...h.selection,
      page,
    })),
    ERROR
  );
});

for (const reservation of [
  null,
  123,
  "",
  "invalid",
  "skipper-" + "A".repeat(64),
  "skipper-" + "b".repeat(64),
]) {
  test(`invalid reservation rejected: ${String(reservation)}`, async () => {
    const h = harness();

    await assert.rejects(
      h.invoke(h.selection, reservation),
      ERROR
    );

    assert.equal(h.state.calls.length, 0);
  });
}

for (const [field, value] of [
  ["status", "none"],
  ["campaignRunId", OTHER],
  ["stage", "incoming_replies"],
  ["campaignRequestId", OTHER],
  ["authorityGeneration", OTHER],
  ["initialAuthorityGeneration", OTHER],
  ["authorizedBy", 18],
  ["authorizedAfter", 1],
  ["expiresAt", 1],
  ["durationHours", 2],
  ["repliesEnabled", false],
  ["notificationsEnabled", false],
  ["scopeVerified", false],
  ["schedulerLockedInTransaction", false],
  ["incomingReadAuthorized", true],
  ["commitConfirmed", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
]) {
  test(`changed locked campaign scope rejected: ${field}`, async () => {
    const h = harness();

    h.replaceScope({ [field]: value });

    await assert.rejects(h.invoke(), ERROR);
  });
}

for (const [field, value] of [
  ["registrationAttemptId", OTHER],
  ["registrationClaimId", OTHER],
  ["outreachRunId", OTHER],
  ["campaignRequestId", OTHER],
  ["authorityGeneration", OTHER],
  ["authorizedBy", 18],
  ["memberId", 43],
  ["recipientEmail", "different@example.com"],
  ["providerMessageId", "DifferentMessage"],
  ["providerThreadId", "DifferentThread"],
  ["providerAcceptedAtMs", 1],
]) {
  test(`changed locked conversation rejected: ${field}`, async () => {
    const h = harness();

    h.replaceThread({ [field]: value });

    await assert.rejects(h.invoke(), ERROR);
  });
}

for (const status of ["disabled", "none"]) {
  test(`unavailable persisted campaign rejected: ${status}`, async () => {
    const h = harness();

    h.state.fresh = Object.freeze({
      status,
      threads: Object.freeze([]),
      nextCursor: null,
      mailboxReadAuthorized: false,
    });

    await assert.rejects(h.invoke(), ERROR);
  });
}

test("missing current conversation rejects", async () => {
  const h = harness();

  h.state.fresh = Object.freeze({
    ...h.page,
    threads: Object.freeze([]),
  });

  await assert.rejects(h.invoke(), ERROR);
});

test("ambiguous current conversation rejects", async () => {
  const h = harness();

  h.state.fresh = Object.freeze({
    ...h.page,
    threads: Object.freeze([
      h.thread,
      h.thread,
    ]),
  });

  await assert.rejects(h.invoke(), ERROR);
});

test("ambiguous prior conversation rejects before inspection", async () => {
  const h = harness();

  const page = Object.freeze({
    ...h.page,
    threads: Object.freeze([
      h.thread,
      h.thread,
    ]),
  });

  await assert.rejects(
    h.invoke(Object.freeze({
      ...h.selection,
      page,
    })),
    ERROR
  );

  assert.equal(h.state.calls.length, 0);
});

test("mutable current conversation rejects", async () => {
  const h = harness();

  h.state.fresh = Object.freeze({
    ...h.page,
    threads: Object.freeze([
      { ...h.thread },
    ]),
  });

  await assert.rejects(h.invoke(), ERROR);
});

test("additional scope field rejects", async () => {
  const h = harness();

  h.replaceScope({
    unexpectedAuthority: true,
  });

  await assert.rejects(h.invoke(), ERROR);
});

test("additional conversation field rejects", async () => {
  const h = harness();

  h.replaceThread({
    unexpectedAuthority: true,
  });

  await assert.rejects(h.invoke(), ERROR);
});

test("expired prior campaign rejects before inspection", async () => {
  const h = harness();

  const scope = Object.freeze({
    ...h.scope,
    expiresAt: Math.floor(Date.now() / 1000),
  });

  const page = Object.freeze({
    ...h.page,
    scope,
  });

  await assert.rejects(
    h.invoke(Object.freeze({
      ...h.selection,
      page,
    })),
    ERROR
  );

  assert.equal(h.state.calls.length, 0);
});

test("cancellation before inspection prevents database work", async () => {
  const h = harness();

  h.controller.abort();

  await assert.rejects(h.invoke(), {
    name: "AbortError",
  });

  assert.equal(h.state.calls.length, 0);
});

test("cancellation during inspection prevents authorization", async () => {
  const h = harness();

  h.state.onInspect = () => {
    h.controller.abort();
  };

  await assert.rejects(h.invoke(), {
    name: "AbortError",
  });

  assert.equal(h.state.calls.length, 1);
});

test("database failure propagates without retry", async () => {
  const h = harness();

  h.state.onInspect = () => {
    throw new Error("SYNTHETIC_DATABASE_FAILURE");
  };

  await assert.rejects(
    h.invoke(),
    /SYNTHETIC_DATABASE_FAILURE/
  );

  assert.equal(h.state.calls.length, 1);
});

test("scheduler ownership failure propagates without fallback", async () => {
  const h = harness();

  h.state.onInspect = () => {
    throw new Error(
      "CAMPAIGN_INCOMING_SCOPE_OWNERSHIP_UNVERIFIED"
    );
  };

  await assert.rejects(
    h.invoke(),
    /CAMPAIGN_INCOMING_SCOPE_OWNERSHIP_UNVERIFIED/
  );

  assert.equal(h.state.calls.length, 1);
});

test("unresolved transmission attempt prevents authorization", async () => {
  const h = harness();

  h.state.onInspect = () => {
    throw new Error(
      "CAMPAIGN_CONVERSATION_RECONCILIATION_REQUIRED"
    );
  };

  await assert.rejects(
    h.invoke(),
    /CAMPAIGN_CONVERSATION_RECONCILIATION_REQUIRED/
  );

  assert.equal(h.state.calls.length, 1);
});

test("fresh equivalent frozen records are accepted", async () => {
  const h = harness();

  h.state.fresh = Object.freeze({
    ...h.page,
    scope: Object.freeze({ ...h.scope }),
    threads: Object.freeze([
      Object.freeze({ ...h.thread }),
    ]),
  });

  const result = await h.invoke();

  assert.equal(
    result.persistedAuthorizationConfirmed,
    true
  );

  assert.equal(
    result.persistenceAuthorized,
    false
  );

  assert.equal(result.commitConfirmed, false);
});
