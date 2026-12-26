const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const now = Date.now();

const runId =
  "55555555-5555-4555-8555-555555555555";

const requestId =
  "22222222-2222-4222-8222-222222222222";

const generation =
  "11111111-1111-4111-8111-111111111111";

const reservationId =
  "skipper-" + "a".repeat(64);

const scope = Object.freeze({
  status: "selected",
  campaignRunId: runId,
  stage: "incoming_sync",
  campaignRequestId: requestId,
  authorityGeneration: generation,
  initialAuthorityGeneration: generation,
  authorizedBy: 1,
  authorizedAfter: Math.floor(now / 1000) - 3600,
  expiresAt: Math.floor(now / 1000) + 255600,
  durationHours: 72,
  repliesEnabled: true,
  notificationsEnabled: true,
  scopeVerified: true,
  schedulerLockedInTransaction: true,
  incomingReadAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  commitConfirmed: false
});

const thread = Object.freeze({
  reservationId,
  registrationAttemptId:
    "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
  registrationClaimId:
    "bbbbbbbb-bbbb-4bbb-8bbb-000000000001",
  outreachRunId:
    "44444444-4444-4444-8444-444444444444",
  campaignRequestId: requestId,
  authorityGeneration: generation,
  authorizedBy: 1,
  memberId: 101,
  recipientEmail: "member@example.test",
  providerMessageId: "message101",
  providerThreadId: "thread101",
  providerAcceptedAtMs:
    scope.authorizedAfter * 1000 + 1000
});

function makePage(patch = {}) {
  return Object.freeze({
    status: "selected",
    scope,
    threads: Object.freeze([thread]),
    nextCursor: null,
    mailboxReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ...patch
  });
}

function makeReceipt(patch = {}) {
  return Object.freeze({
    campaignRunId: runId,
    page: makePage(),
    commitConfirmed: true,
    selectionOnly: true,
    mailboxReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    ...patch
  });
}

const original = makeReceipt();

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-incoming-revalidation.ts"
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
  const calls = [];

  let enabled = options.enabled !== false;

  const env = {
    ADMIN_USERNAME: "executive",
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: "true",
    SKIPPER_CORRESPONDENCE_SYNC_ENABLED: "true",
    ...options.env
  };

  const controls = {
    env,
    disable() {
      enabled = false;
    }
  };

  class TestDate extends Date {
    static now() {
      return options.now ?? now;
    }
  }

  const dependencies = {
    "server-only": {},

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-conversation-selection": {
      async selectSkipperCampaignConversationPage(
        selectedRunId,
        cursor,
        signal
      ) {
        calls.push({
          selectedRunId,
          cursor,
          signal
        });

        signal.throwIfAborted();

        options.hook?.(controls);

        if (options.error) throw options.error;

        return options.fresh ?? makeReceipt();
      }
    }
  };

  const exports = {};

  vm.runInNewContext(code, {
    exports,
    require(name) {
      assert.ok(
        Object.hasOwn(dependencies, name),
        `Unexpected dependency: ${name}`
      );

      return dependencies[name];
    },
    process: { env },
    AbortSignal,
    Date: TestDate
  });

  return {
    calls,
    run: exports
      .revalidateSkipperCampaignIncomingConversation
  };
}

test("fresh committed authority returns restricted evidence", async () => {
  const f = fixture();

  const result = await f.run(
    original,
    reservationId
  );

  assert.ok(result);
  assert.equal(result.campaignRunId, runId);
  assert.equal(result.scope, scope);
  assert.equal(result.thread, thread);
  assert.equal(result.persistedRevalidationConfirmed, true);
  assert.equal(Object.isFrozen(result), true);

  for (const field of [
    "mailboxReadAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed"
  ]) {
    assert.equal(result[field], false);
  }

  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].selectedRunId, runId);
  assert.ok(f.calls[0].signal instanceof AbortSignal);
});

test("disabled campaign makes no selection request", async () => {
  const f = fixture({ enabled: false });

  assert.equal(
    await f.run(original, reservationId),
    null
  );

  assert.equal(f.calls.length, 0);
});

for (const flag of [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED"
]) {
  test(`disabled ${flag} prevents revalidation`, async () => {
    const f = fixture({
      env: { [flag]: "false" }
    });

    assert.equal(
      await f.run(original, reservationId),
      null
    );

    assert.equal(f.calls.length, 0);
  });
}

test("missing executive identity fails closed", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: "" }
  });

  assert.equal(
    await f.run(original, reservationId),
    null
  );

  assert.equal(f.calls.length, 0);
});

for (const field of [
  "commitConfirmed",
  "selectionOnly",
  "mailboxReadAuthorized",
  "replyAuthorized",
  "notificationAuthorized",
  "transmissionAuthorized",
  "ownershipReleaseAllowed"
]) {
  test(`invalid original ${field} is rejected`, async () => {
    const f = fixture();

    const receipt = makeReceipt({
      [field]: !original[field]
    });

    assert.equal(
      await f.run(receipt, reservationId),
      null
    );

    assert.equal(f.calls.length, 0);
  });

  test(`invalid fresh ${field} is rejected`, async () => {
    const f = fixture({
      fresh: makeReceipt({
        [field]: !original[field]
      })
    });

    assert.equal(
      await f.run(original, reservationId),
      null
    );
  });
}

for (const status of ["disabled", "none"]) {
  test(`fresh ${status} scope fails closed`, async () => {
    const f = fixture({
      fresh: makeReceipt({
        page: Object.freeze({
          status,
          threads: Object.freeze([]),
          nextCursor: null,
          mailboxReadAuthorized: false
        })
      })
    });

    assert.equal(
      await f.run(original, reservationId),
      null
    );
  });
}

for (const [field, value] of Object.entries({
  authorityGeneration:
    "99999999-9999-4999-8999-999999999999",
  campaignRequestId:
    "88888888-8888-4888-8888-888888888888",
  authorizedBy: 2,
  authorizedAfter: scope.authorizedAfter + 1,
  expiresAt: scope.expiresAt + 1,
  durationHours: 48,
  repliesEnabled: false,
  notificationsEnabled: false,
  schedulerLockedInTransaction: false,
  incomingReadAuthorized: true,
  ownershipReleaseAllowed: true
})) {
  test(`changed scope ${field} is rejected`, async () => {
    const f = fixture({
      fresh: makeReceipt({
        page: makePage({
          scope: Object.freeze({
            ...scope,
            [field]: value
          })
        })
      })
    });

    assert.equal(
      await f.run(original, reservationId),
      null
    );
  });
}

for (const [field, value] of Object.entries({
  memberId: 999,
  recipientEmail: "different@example.test",
  providerMessageId: "substituted-message",
  providerThreadId: "substituted-thread",
  registrationAttemptId:
    "cccccccc-cccc-4ccc-8ccc-000000000001",
  registrationClaimId:
    "dddddddd-dddd-4ddd-8ddd-000000000001",
  outreachRunId:
    "eeeeeeee-eeee-4eee-8eee-000000000001",
  providerAcceptedAtMs:
    thread.providerAcceptedAtMs + 1
})) {
  test(`changed conversation ${field} is rejected`, async () => {
    const f = fixture({
      fresh: makeReceipt({
        page: makePage({
          threads: Object.freeze([
            Object.freeze({
              ...thread,
              [field]: value
            })
          ])
        })
      })
    });

    assert.equal(
      await f.run(original, reservationId),
      null
    );
  });
}

test("expired authority fails closed", async () => {
  const f = fixture({
    now: scope.expiresAt * 1000
  });

  assert.equal(
    await f.run(original, reservationId),
    null
  );
});

test("future authority fails closed", async () => {
  const f = fixture({
    now: scope.authorizedAfter * 1000 - 1000
  });

  assert.equal(
    await f.run(original, reservationId),
    null
  );
});

test("removed conversation fails closed", async () => {
  const f = fixture({
    fresh: makeReceipt({
      page: makePage({
        threads: Object.freeze([])
      })
    })
  });

  assert.equal(
    await f.run(original, reservationId),
    null
  );
});

test("duplicate conversation fails closed", async () => {
  const f = fixture({
    fresh: makeReceipt({
      page: makePage({
        threads: Object.freeze([thread, thread])
      })
    })
  });

  assert.equal(
    await f.run(original, reservationId),
    null
  );
});

test("invalid reservation makes no selection request", async () => {
  const f = fixture();

  assert.equal(
    await f.run(original, "invalid"),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("different fresh run fails closed", async () => {
  const f = fixture({
    fresh: makeReceipt({
      campaignRunId: requestId
    })
  });

  assert.equal(
    await f.run(original, reservationId),
    null
  );
});

test("continuation cursor is propagated", async () => {
  const f = fixture();

  const cursor = Object.freeze({
    campaignRequestId: requestId,
    authorityGeneration: generation,
    afterReservationId:
      "skipper-" + "0".repeat(64)
  });

  assert.ok(
    await f.run(original, reservationId, cursor)
  );

  assert.equal(f.calls[0].cursor, cursor);
});

test("authority disabled during selection aborts", async () => {
  const f = fixture({
    hook(controls) {
      controls.disable();
    }
  });

  await assert.rejects(
    f.run(original, reservationId),
    /CAMPAIGN_INCOMING_REVALIDATION_DISABLED/
  );
});

test("executive identity change aborts", async () => {
  const f = fixture({
    hook(controls) {
      controls.env.ADMIN_USERNAME = "different";
    }
  });

  await assert.rejects(
    f.run(original, reservationId),
    /CAMPAIGN_INCOMING_REVALIDATION_DISABLED/
  );
});

test("pre-aborted operation makes no selection request", async () => {
  const controller = new AbortController();

  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.run(
      original,
      reservationId,
      null,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
});

test("cancellation during selection propagates", async () => {
  const controller = new AbortController();

  const f = fixture({
    hook() {
      controller.abort();
    }
  });

  await assert.rejects(
    f.run(
      original,
      reservationId,
      null,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 1);
});

test("selection failure propagates without retry", async () => {
  const f = fixture({
    error: new Error("SIMULATED_SELECTION_FAILURE")
  });

  await assert.rejects(
    f.run(original, reservationId),
    /SIMULATED_SELECTION_FAILURE/
  );

  assert.equal(f.calls.length, 1);
});

test("adapter contains no direct provider access", () => {
  assert.doesNotMatch(
    source,
    /fetch\s*\(|gmail\.googleapis|getValidSkipperGoogleAccessToken|messages\/send/
  );
});
