const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const authority = Object.freeze({
  campaignRunId:
    "55555555-5555-4555-8555-555555555555",
  campaignRequestId:
    "22222222-2222-4222-8222-222222222222",
  authorityGeneration:
    "11111111-1111-4111-8111-111111111111",
  registrationClaimId:
    "33333333-3333-4333-8333-333333333333",
  adminUserId: 1,
  approvalId:
    "standing-33333333-3333-4333-8333-333333333333",
  memberId: 7,
  recipientEmail: "member@example.test"
});

const otherId =
  "44444444-4444-4444-8444-444444444444";

const attemptId =
  "66666666-6666-4666-8666-666666666666";

const reservationId =
  "skipper-" + crypto.createHash("sha256")
    .update(JSON.stringify([
      authority.memberId,
      "initial"
    ]))
    .digest("hex");

const messageDigest = "a".repeat(64);

const binding = Object.freeze({
  campaignRunId: authority.campaignRunId,
  campaignRequestId: authority.campaignRequestId,
  authorityGeneration: authority.authorityGeneration,
  registrationClaimId: authority.registrationClaimId,
  memberId: authority.memberId
});

const reservation = Object.freeze({
  ...binding,
  reservationId,
  campaignMetadataVersion: 2,
  commitConfirmed: true,
  transmissionAuthorized: false
});

const attempt = Object.freeze({
  ...binding,
  reservationId,
  attemptId,
  messageDigest,
  journalVersion: 1,
  campaignMetadataVersion: 2,
  status: "intent_recorded",
  commitConfirmed: true,
  transmissionAuthorized: false,
  automaticRetryAllowed: false
});

const raw = Buffer.from(
  "Mock approved MIME message",
  "utf8"
).toString("base64url");

const evidence = Object.freeze({
  ...authority,
  reservationId,
  attemptId,
  messageDigest,
  raw,
  journalVersion: 1,
  campaignMetadataVersion: 2,
  attemptStatus: "intent_recorded",
  schedulerLockedInTransaction: true,
  commitConfirmed: false,
  transmissionAuthorized: false,
  automaticRetryAllowed: false,
  ownershipReleaseAllowed: false
});

const providerResult = Object.freeze({
  id: "mock-message-123",
  threadId: "mock-thread-456"
});

const accounted = Object.freeze({
  ...binding,
  reservationId,
  attemptId,
  messageDigest,
  providerMessageId: providerResult.id,
  providerThreadId: providerResult.threadId,
  journalVersion: 1,
  campaignMetadataVersion: 2,
  attemptStatus: "provider_accepted",
  notificationStatus: "SENT",
  queueStatus: "sent",
  commitConfirmed: true,
  transmissionAuthorized: false,
  automaticRetryAllowed: false,
  ownershipReleaseAllowed: false
});

const config = Object.freeze({
  clientId: "mock-client",
  clientSecret: "mock-secret",
  agentId: "mock-skipper-agent",
  mailbox: "skipper@example.test",
  redirectUri:
    "https://example.test/api/agent-plugins/oauth/google/callback"
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-single-transmission.ts"
  ),
  "utf8"
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function fixture(options = {}) {
  const events = [];

  const calls = {
    verify: [],
    token: [],
    reserve: [],
    attempt: [],
    profile: [],
    send: [],
    read: [],
    evidence: [],
    account: [],
    connection: []
  };

  const state = {
    enabled: options.enabled !== false,
    insideTransaction: false,
    config: {
      ...config,
      ...options.config
    }
  };

  const env = {
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED:
      Object.hasOwn(options, "providerEnabled")
        ? options.providerEnabled
        : "true"
  };

  function step(name) {
    events.push(name);

    if (options.errorAt === name) {
      throw new Error(
        "Simulated failure: " + name
      );
    }

    options.after?.(name, state, env);
  }

  function value(name, fallback) {
    return Object.hasOwn(options, name)
      ? options[name]
      : fallback;
  }

  // This is the only fetch implementation available
  // inside the isolated VM. It cannot contact a network.

  async function mockFetch(url, init) {
    init.signal.throwIfAborted();

    if (
      url ===
      "https://gmail.googleapis.com/gmail/v1/users/me/profile"
    ) {
      assert.equal(
        state.insideTransaction,
        false
      );

      calls.profile.push({ url, init });
      step("profile");

      return {
        ok: options.profileOk !== false,
        kind: "profile"
      };
    }

    if (
      url ===
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    ) {
      assert.equal(
        state.insideTransaction,
        true
      );

      calls.send.push({ url, init });
      step("send");

      return {
        ok: options.sendOk !== false,
        kind: "send"
      };
    }

    throw new Error(
      "Unexpected mock provider URL"
    );
  }

  const transaction = Object.freeze({
    identity: "mock-locked-transaction"
  });

  const deps = {
    "server-only": {},
    "node:crypto": crypto,

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: input =>
        typeof input === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(input)
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled:
        () => state.enabled
    },

    "./skipper-campaign-active-transmission-authority": {
      normalizeSkipperCampaignActiveTransmissionAuthority(
        input
      ) {
        step("normalize");

        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input)
        ) return null;

        for (
          const [key, expected] of
            Object.entries(authority)
        ) {
          if (input[key] !== expected) {
            return null;
          }
        }

        return Object.freeze({
          ...authority
        });
      },

      async verifySkipperCampaignActiveTransmissionAuthority(
        ...args
      ) {
        calls.verify.push(args);
        step("verify");

        return value(
          "verified",
          authority
        );
      }
    },

    "./skipper-google-config": {
      getSkipperGoogleConfig() {
        step("config");

        return { ...state.config };
      }
    },

    "@/lib/agent-plugins/google-token": {
      async getValidSkipperGoogleAccessToken(
        ...args
      ) {
        calls.token.push(args);
        step("token");

        return value(
          "token",
          "mock-dedicated-token"
        );
      }
    },

    "./skipper-campaign-registration-reservation": {
      async reserveSkipperCampaignRegistration(
        ...args
      ) {
        calls.reserve.push(args);
        step("reserve");

        return value(
          "reservation",
          reservation
        );
      }
    },

    "./skipper-campaign-transmission-attempt": {
      async recordSkipperCampaignTransmissionAttempt(
        ...args
      ) {
        calls.attempt.push(args);
        step("attempt");

        if (
          options.singleReceipt &&
          calls.attempt.length > 1
        ) return null;

        return value(
          "attempt",
          attempt
        );
      }
    },

    "./skipper-correspondence-db": {
      async withSkipperCorrespondenceDb(
        signal,
        callback
      ) {
        calls.connection.push(signal);
        step("connect");

        signal.throwIfAborted();

        return callback({
          async transaction(run) {
            step("begin");
            state.insideTransaction = true;

            try {
              const result = await run(transaction);

              if (options.repeatCallback) {
                step("callback-repeat");
                await run(transaction);
              }

              step("commit");

              return result;
            } finally {
              state.insideTransaction = false;
            }
          }
        });
      }
    },

    "./skipper-campaign-dispatch-evidence": {
      async inspectLockedSkipperCampaignDispatchEvidence(
        ...args
      ) {
        calls.evidence.push(args);

        assert.equal(
          state.insideTransaction,
          true
        );

        assert.equal(args[0], transaction);

        step("evidence");

        return value(
          "evidence",
          evidence
        );
      }
    },

    "./skipper-bounded-json": {
      async readSkipperBoundedJson(
        response,
        maxBytes,
        signal
      ) {
        signal.throwIfAborted();

        assert.equal(maxBytes, 65536);

        calls.read.push({
          response,
          maxBytes,
          signal
        });

        if (response.kind === "profile") {
          step("profile-read");

          return value(
            "profile",
            { emailAddress: config.mailbox }
          );
        }

        if (response.kind === "send") {
          step("send-read");

          return value(
            "providerResult",
            providerResult
          );
        }

        throw new Error(
          "Unexpected mock response"
        );
      }
    },

    "./skipper-campaign-provider-acceptance": {
      async accountSkipperCampaignProviderAcceptance(
        ...args
      ) {
        calls.account.push(args);

        assert.equal(
          state.insideTransaction,
          false
        );

        step("account");

        return value(
          "accounted",
          accounted
        );
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    AbortSignal,
    process: { env },
    fetch: mockFetch,

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error(
          "Unexpected dependency: " + id
        );
      }

      return deps[id];
    }
  });

  return {
    events,
    calls,
    state,
    env,

    run(
      input = authority,
      signal
    ) {
      return module.exports
        .executeSkipperCampaignSingleTransmission(
          input,
          signal
        );
    }
  };
}

test("single invocation completes exact transmission lifecycle", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result, accounted);

  assert.deepEqual(
    f.events.filter(
      name => name !== "config"
    ),
    [
      "normalize",
      "verify",
      "token",
      "profile",
      "profile-read",
      "reserve",
      "attempt",
      "connect",
      "begin",
      "evidence",
      "send",
      "send-read",
      "commit",
      "account"
    ]
  );

  for (const name of [
    "verify",
    "token",
    "profile",
    "reserve",
    "attempt",
    "evidence",
    "send",
    "account"
  ]) {
    assert.equal(
      f.calls[name].length,
      1,
      name
    );
  }

  assert.equal(
    f.calls.attempt[0][1],
    reservationId
  );

  assert.equal(
    f.calls.evidence[0][2],
    attempt
  );

  assert.equal(
    f.calls.account[0][1],
    attempt
  );

  assert.equal(
    f.calls.account[0][2].id,
    providerResult.id
  );

  assert.equal(
    f.calls.account[0][2].threadId,
    providerResult.threadId
  );

  assert.equal(
    f.calls.account[0].length,
    3
  );
});

test("provider request uses only verified raw message", async () => {
  const f = fixture();

  assert.ok(await f.run());

  const request = f.calls.send[0].init;

  assert.equal(request.method, "POST");
  assert.equal(request.redirect, "error");
  assert.equal(request.cache, "no-store");

  assert.equal(
    request.headers.Authorization,
    "Bearer mock-dedicated-token"
  );

  assert.equal(
    request.headers["Content-Type"],
    "application/json"
  );

  assert.deepEqual(
    JSON.parse(request.body),
    { raw }
  );
});

test("mailbox verification precedes reservation", async () => {
  const f = fixture();

  await f.run();

  assert.ok(
    f.events.indexOf("profile-read") <
    f.events.indexOf("reserve")
  );

  const profile = f.calls.profile[0].init;

  assert.equal(profile.method, "GET");
  assert.equal(profile.redirect, "error");
  assert.equal(profile.cache, "no-store");
});

test("connection and final evidence share dispatch signal", async () => {
  const f = fixture();

  await f.run();

  assert.equal(
    f.calls.connection[0],
    f.calls.evidence[0][3]
  );

  assert.equal(
    f.calls.send[0].init.signal,
    f.calls.read[1].signal
  );

  assert.equal(
    f.calls.profile[0].init.signal,
    f.calls.read[0].signal
  );
});

test("disabled campaign prevents every side effect", async () => {
  const f = fixture({
    enabled: false
  });

  assert.equal(await f.run(), null);
  assert.equal(f.events.length, 0);
});

for (const providerEnabled of [
  undefined, "", "false", "TRUE", "1"
]) {
  test(
    "provider requires explicit true flag: " +
      String(providerEnabled),
    async () => {
      const f = fixture({
        providerEnabled
      });

      assert.equal(await f.run(), null);
      assert.equal(f.events.length, 0);
    }
  );
}

test("invalid authority prevents provider access", async () => {
  const f = fixture();

  assert.equal(await f.run(null), null);
  assert.equal(f.calls.verify.length, 0);
  assert.equal(f.calls.token.length, 0);
});

for (const verified of [
  null,
  { ...authority, campaignRunId: otherId },
  { ...authority, campaignRequestId: otherId },
  { ...authority, authorizedBy: 2, adminUserId: 2 },
  { ...authority, recipientEmail: "other@example.test" }
]) {
  test("rejected authority prevents mailbox access", async () => {
    const f = fixture({ verified });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.token.length, 0);
    assert.equal(f.calls.reserve.length, 0);
  });
}

for (const token of [
  null,
  "",
  " ",
  123,
  "bad\r\ntoken",
  "bad\x00token"
]) {
  test("invalid token prevents provider access", async () => {
    const f = fixture({ token });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.profile.length, 0);
    assert.equal(f.calls.send.length, 0);
  });
}

for (const profile of [
  null,
  [],
  {},
  { emailAddress: null },
  { emailAddress: "other@example.test" }
]) {
  test("unverified mailbox prevents reservation", async () => {
    const f = fixture({ profile });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.reserve.length, 0);
    assert.equal(f.calls.send.length, 0);
  });
}

test("unsuccessful mailbox HTTP response prevents reservation", async () => {
  const f = fixture({
    profileOk: false
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_MAILBOX_UNAVAILABLE/
  );

  assert.equal(f.calls.reserve.length, 0);
  assert.equal(f.calls.send.length, 0);
});

for (const name of [
  "token",
  "profile-read",
  "attempt",
  "evidence"
]) {
  test(
    "changed mailbox configuration blocks dispatch: " +
      name,
    async () => {
      const f = fixture({
        after(current, state) {
          if (current === name) {
            state.config.agentId =
              "different-agent";
          }
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_PROVIDER_(MAILBOX_CHANGED|RECONCILIATION_REQUIRED)/
      );

      assert.equal(f.calls.send.length, 0);
      assert.equal(f.calls.account.length, 0);
    }
  );
}

test("unavailable reservation prevents attempt recording", async () => {
  const f = fixture({
    reservation: null
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.attempt.length, 0);
  assert.equal(f.calls.send.length, 0);
});

for (const patch of [
  { reservationId: "invalid" },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { memberId: 8 },
  { campaignMetadataVersion: 1 },
  { commitConfirmed: false },
  { transmissionAuthorized: true }
]) {
  test(
    "invalid reservation prevents attempt: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        reservation: {
          ...reservation,
          ...patch
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_PROVIDER_RESERVATION_UNCONFIRMED/
      );

      assert.equal(f.calls.attempt.length, 0);
      assert.equal(f.calls.send.length, 0);
    }
  );
}

test("missing fresh attempt prevents provider request", async () => {
  const f = fixture({
    attempt: null
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_ATTEMPT_UNCONFIRMED/
  );

  assert.equal(f.calls.send.length, 0);
});

for (const patch of [
  { reservationId: "invalid" },
  { attemptId: "invalid" },
  { attemptId: authority.campaignRunId },
  { attemptId: authority.campaignRequestId },
  { attemptId: authority.authorityGeneration },
  { attemptId: authority.registrationClaimId },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { memberId: 8 },
  { messageDigest: "invalid" },
  { messageDigest: "A".repeat(64) },
  { journalVersion: 2 },
  { campaignMetadataVersion: 1 },
  { status: "provider_accepted" },
  { commitConfirmed: false },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true }
]) {
  test(
    "invalid attempt prevents provider request: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        attempt: {
          ...attempt,
          ...patch
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_PROVIDER_ATTEMPT_UNCONFIRMED/
      );

      assert.equal(f.calls.connection.length, 0);
      assert.equal(f.calls.send.length, 0);
    }
  );
}

test("missing dispatch evidence retains unresolved attempt", async () => {
  const f = fixture({
    evidence: null
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.calls.attempt.length, 1);
  assert.equal(f.calls.send.length, 0);
  assert.equal(f.calls.account.length, 0);
});

for (const patch of [
  { reservationId: "invalid" },
  { attemptId: otherId },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { adminUserId: 2 },
  { approvalId: "standing-" + otherId },
  { memberId: 8 },
  { recipientEmail: "other@example.test" },
  { messageDigest: "b".repeat(64) },
  { journalVersion: 2 },
  { campaignMetadataVersion: 1 },
  { attemptStatus: "provider_accepted" },
  { schedulerLockedInTransaction: false },
  { commitConfirmed: true },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true },
  { ownershipReleaseAllowed: true },
  { raw: null },
  { raw: "" },
  { raw: "bad/raw" },
  { raw: "a".repeat(131073) }
]) {
  test(
    "invalid dispatch evidence denies provider request: " +
      JSON.stringify(patch).slice(0, 150),
    async () => {
      const f = fixture({
        evidence: {
          ...evidence,
          ...patch
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED/
      );

      assert.equal(f.calls.send.length, 0);
      assert.equal(f.calls.account.length, 0);
    }
  );
}

for (const name of [
  "verify",
  "token",
  "profile-read",
  "reserve",
  "attempt",
  "evidence"
]) {
  test(
    "campaign disablement prevents send: " +
      name,
    async () => {
      const f = fixture({
        after(current, state) {
          if (current === name) {
            state.enabled = false;
          }
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_PROVIDER_(EXECUTION_DISABLED|RECONCILIATION_REQUIRED)/
      );

      assert.equal(f.calls.send.length, 0);
    }
  );
}

test("provider flag disablement prevents send", async () => {
  const f = fixture({
    after(name, state, env) {
      if (name === "evidence") {
        env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED =
          "false";
      }
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.calls.send.length, 0);
});

test("pre-cancelled execution makes no calls", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(
      authority,
      controller.signal
    )
  );

  assert.equal(f.events.length, 0);
});

for (const name of [
  "verify",
  "token",
  "profile-read",
  "reserve",
  "attempt",
  "evidence"
]) {
  test(
    "cancellation before send prevents dispatch: " +
      name,
    async () => {
      const controller = new AbortController();

      const f = fixture({
        after(current) {
          if (current === name) {
            controller.abort();
          }
        }
      });

      await assert.rejects(() =>
        f.run(
          authority,
          controller.signal
        )
      );

      assert.equal(f.calls.send.length, 0);
    }
  );
}

for (const errorAt of [
  "verify",
  "token",
  "profile",
  "profile-read",
  "reserve",
  "attempt",
  "connect",
  "begin",
  "evidence"
]) {
  test(
    "pre-dispatch failure performs no retry: " +
      errorAt,
    async () => {
      const f = fixture({ errorAt });

      await assert.rejects(() => f.run());

      assert.equal(f.calls.send.length, 0);
      assert.equal(f.calls.account.length, 0);
    }
  );
}

for (const errorAt of [
  "send",
  "send-read"
]) {
  test(
    "uncertain provider request is never retried: " +
      errorAt,
    async () => {
      const f = fixture({ errorAt });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED/
      );

      assert.equal(f.calls.send.length, 1);
      assert.equal(f.calls.account.length, 0);
    }
  );
}

test("unsuccessful provider HTTP response is never retried", async () => {
  const f = fixture({
    sendOk: false
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 0);
});

for (const response of [
  null,
  [],
  {},
  { id: providerResult.id },
  { threadId: providerResult.threadId },
  { ...providerResult, id: "" },
  { ...providerResult, id: "invalid/id" },
  { ...providerResult, id: "a".repeat(192) },
  { ...providerResult, threadId: "invalid thread" }
]) {
  test("invalid provider response requires reconciliation", async () => {
    const f = fixture({
      providerResult: response
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED/
    );

    assert.equal(f.calls.send.length, 1);
    assert.equal(f.calls.account.length, 0);
  });
}

test("extra provider response fields do not enter accounting evidence", async () => {
  const f = fixture({
    providerResult: {
      ...providerResult,
      labelIds: ["SENT"],
      unexpected: "ignored"
    }
  });

  assert.ok(await f.run());

  const accepted = f.calls.account[0][2];

  assert.deepEqual(
    Object.keys(accepted).sort(),
    ["id", "threadId"]
  );

  assert.equal(accepted.id, providerResult.id);
  assert.equal(accepted.threadId, providerResult.threadId);
});

test("repeated transaction callback cannot send twice", async () => {
  const f = fixture({
    repeatCallback: true
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_BOUNDARY_REVIEW_REQUIRED/
  );

  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 1);
});

test("a later invocation cannot reuse an existing attempt", async () => {
  const f = fixture({
    singleReceipt: true
  });

  assert.ok(await f.run());

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_ATTEMPT_UNCONFIRMED/
  );

  assert.equal(f.calls.attempt.length, 2);
  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 1);
});

test("failed boundary after positive acceptance still accounts once", async () => {
  const f = fixture({
    errorAt: "commit"
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_BOUNDARY_REVIEW_REQUIRED/
  );

  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 1);
});

test("cancellation after dispatch but before confirmed response holds attempt", async () => {
  const controller = new AbortController();

  const f = fixture({
    after(name) {
      if (name === "send") {
        controller.abort();
      }
    }
  });

  await assert.rejects(
    () => f.run(
      authority,
      controller.signal
    ),
    /CAMPAIGN_PROVIDER_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 0);
});

test("positive acceptance is accounted despite subsequent cancellation", async () => {
  const controller = new AbortController();

  const f = fixture({
    after(name) {
      if (name === "send-read") {
        controller.abort();
      }
    }
  });

  await assert.rejects(
    () => f.run(
      authority,
      controller.signal
    ),
    /CAMPAIGN_PROVIDER_BOUNDARY_REVIEW_REQUIRED/
  );

  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 1);

  assert.equal(
    f.calls.account[0].length,
    3
  );
});

test("revocation after positive response does not erase accounting", async () => {
  const f = fixture({
    after(name, state) {
      if (name === "send-read") {
        state.enabled = false;
      }
    }
  });

  assert.ok(await f.run());
  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 1);
});

test("accounting storage failure never triggers resend", async () => {
  const f = fixture({
    errorAt: "account"
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_ACCOUNTING_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 1);
});

test("missing accounting confirmation never returns success", async () => {
  const f = fixture({
    accounted: null
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_PROVIDER_ACCOUNTING_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.calls.send.length, 1);
  assert.equal(f.calls.account.length, 1);
});

for (const patch of [
  { reservationId: "invalid" },
  { attemptId: otherId },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { memberId: 8 },
  { messageDigest: "b".repeat(64) },
  { providerMessageId: "different-message" },
  { providerThreadId: "different-thread" },
  { journalVersion: 2 },
  { campaignMetadataVersion: 1 },
  { attemptStatus: "review" },
  { notificationStatus: "PENDING" },
  { queueStatus: "processing" },
  { commitConfirmed: false },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true },
  { ownershipReleaseAllowed: true }
]) {
  test(
    "invalid accounting evidence denies success: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        accounted: {
          ...accounted,
          ...patch
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_PROVIDER_ACCOUNTING_RECONCILIATION_REQUIRED/
      );

      assert.equal(f.calls.send.length, 1);
      assert.equal(f.calls.account.length, 1);
    }
  );
}

test("caller mutation does not substitute reviewed authority", async () => {
  const input = { ...authority };

  const f = fixture({
    after(name) {
      if (name === "verify") {
        input.recipientEmail =
          "other@example.test";

        input.campaignRunId = otherId;
      }
    }
  });

  assert.ok(await f.run(input));

  assert.equal(
    f.calls.reserve[0][0].recipientEmail,
    authority.recipientEmail
  );

  assert.equal(
    f.calls.account[0][0].campaignRunId,
    authority.campaignRunId
  );
});

test("source has one application-level provider send boundary", () => {
  assert.equal(
    source.match(/\/users\/me\/messages\/send/g).length,
    1
  );

  assert.match(
    source,
    /if \(state\.dispatchStarted\)/
  );

  assert.match(
    source,
    /state\.dispatchStarted = true/
  );

  assert.match(
    source,
    /SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED/
  );

  assert.doesNotMatch(
    source,
    /getValidGoogleAccessTokenForAgent\(/
  );
});
