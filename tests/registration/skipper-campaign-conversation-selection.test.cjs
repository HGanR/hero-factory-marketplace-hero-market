const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const runId =
  "55555555-5555-4555-8555-555555555555";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const generation =
  "11111111-1111-4111-8111-111111111111";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const now = Date.now();

const authorizedAfter =
  Math.floor(now / 1000) - 3600;

const expiresAt =
  authorizedAfter + 72 * 3600;

const scope = Object.freeze({
  status: "selected",
  campaignRunId: runId,
  stage: "incoming_sync",
  campaignRequestId,
  authorityGeneration: generation,
  initialAuthorityGeneration: generation,
  authorizedBy: 1,
  authorizedAfter,
  expiresAt,
  repliesEnabled: true,
  notificationsEnabled: true,
  durationHours: 72,
  scopeVerified: true,
  schedulerLockedInTransaction: true,
  incomingReadAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  commitConfirmed: false
});

function makeThread(number) {
  const memberId = 100 + number;

  const reservationId =
    "skipper-" + crypto.createHash("sha256")
      .update(JSON.stringify([memberId, "initial"]))
      .digest("hex");

  return Object.freeze({
    reservationId,
    registrationAttemptId:
      "aaaaaaaa-aaaa-4aaa-8aaa-" +
      number.toString(16).padStart(12, "0"),

    registrationClaimId:
      "bbbbbbbb-bbbb-4bbb-8bbb-" +
      number.toString(16).padStart(12, "0"),

    outreachRunId: otherId,
    campaignRequestId,
    authorityGeneration: generation,
    authorizedBy: 1,
    memberId,
    recipientEmail: `member${number}@example.test`,
    providerMessageId: `message${number}`,
    providerThreadId: `thread${number}`,
    providerAcceptedAtMs:
      authorizedAfter * 1000 + 1000
  });
}

const first = makeThread(1);

function sortedThreads(count) {
  return Array.from(
    { length: count },
    (_, index) => makeThread(index + 1)
  ).sort((a, b) =>
    a.reservationId < b.reservationId ? -1 : 1
  );
}

function cursor(afterReservationId) {
  return {
    campaignRequestId,
    authorityGeneration: generation,
    afterReservationId
  };
}

function makePage(patch = {}) {
  return Object.freeze({
    status: "selected",
    scope,
    threads: Object.freeze([first]),
    nextCursor: null,
    mailboxReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ...patch
  });
}

const page = makePage();

function emptyPage(status) {
  return Object.freeze({
    status,
    threads: Object.freeze([]),
    nextCursor: null,
    mailboxReadAuthorized: false
  });
}

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-conversation-selection.ts"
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
  const connections = [];
  const selections = [];

  let enabled = options.enabled !== false;
  let clock = options.now ?? now;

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
    },
    setTime(value) {
      clock = value;
    }
  };

  function hook(stage) {
    options.hook?.(stage, controls);
  }

  class TestDate extends Date {
    static now() {
      return clock;
    }
  }

  const transaction = Object.freeze({});

  const db = {
    async transaction(callback) {
      events.push("transaction");

      if (options.transactionError) {
        throw options.transactionError;
      }

      hook("transaction");

      if (options.skipCallback) {
        return page;
      }

      const value = await callback(transaction);

      events.push("commit");

      if (options.commitError) {
        throw options.commitError;
      }

      hook("commit");

      if (options.replaceCommit) {
        return options.replaceCommit(value);
      }

      return value;
    }
  };

  const deps = {
    "server-only": {},

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-commercial-db": {
      async withSkipperCommercialDb(callback, signal) {
        events.push("connection");
        connections.push(signal);

        if (options.connectionError) {
          throw options.connectionError;
        }

        hook("connection");

        return callback(db);
      }
    },

    "./skipper-campaign-conversation-threads": {
      async inspectLockedSkipperCampaignConversationThreads(
        ...args
      ) {
        events.push("selection");
        selections.push(args);

        if (options.selectionError) {
          throw options.selectionError;
        }

        hook("selection");

        return Object.hasOwn(options, "page")
          ? options.page
          : page;
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    Date: TestDate,
    AbortSignal,
    process: { env },

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  return {
    events,
    connections,
    selections,
    transaction,

    run(identity = runId, continuation = null, signal) {
      return module.exports
        .selectSkipperCampaignConversationPage(
          identity,
          continuation,
          signal
        );
    }
  };
}

function assertRestricted(result) {
  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.campaignRunId, runId);
  assert.equal(result.selectionOnly, true);
  assert.equal(result.mailboxReadAuthorized, false);
  assert.equal(result.replyAuthorized, false);
  assert.equal(result.notificationAuthorized, false);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(result.ownershipReleaseAllowed, false);
}

test("confirmed selection returns exact restricted receipt", async () => {
  const f = fixture();
  const result = await f.run();

  assertRestricted(result);

  assert.equal(result.commitConfirmed, true);
  assert.equal(result.page, page);

  assert.deepEqual(f.events, [
    "connection",
    "transaction",
    "selection",
    "commit"
  ]);

  assert.equal(f.selections.length, 1);

  assert.equal(
    f.selections[0][0],
    f.transaction
  );

  assert.equal(f.selections[0][1], runId);
  assert.equal(f.selections[0][2], null);
});

test("disabled execution performs no storage access", async () => {
  const f = fixture({ enabled: false });
  const result = await f.run();

  assertRestricted(result);

  assert.equal(result.commitConfirmed, false);
  assert.equal(result.page.status, "disabled");
  assert.equal(result.page.threads.length, 0);
  assert.equal(f.events.length, 0);
});

for (const flag of [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED"
]) {
  for (const value of [
    undefined,
    null,
    "",
    "false",
    "TRUE",
    "1"
  ]) {
    test("explicit activation required: " + flag + "/" + value, async () => {
      const f = fixture({
        env: { [flag]: value }
      });

      const result = await f.run();

      assertRestricted(result);
      assert.equal(result.page.status, "disabled");
      assert.equal(result.commitConfirmed, false);
      assert.equal(f.events.length, 0);
    });
  }
}

for (const value of [
  null,
  "",
  true,
  123,
  "invalid",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  runId + "\n"
]) {
  test("invalid execution identity: " + String(value), async () => {
    const f = fixture();

    await assert.rejects(() => f.run(value));

    assert.equal(f.events.length, 0);
  });
}

for (const username of [
  undefined,
  "",
  "   "
]) {
  test("missing executive identity prevents connection", async () => {
    const f = fixture({
      env: { ADMIN_USERNAME: username }
    });

    await assert.rejects(() => f.run());

    assert.equal(f.events.length, 0);
  });
}

for (const status of [
  "none",
  "disabled"
]) {
  test("confirmed empty scope remains restricted: " + status, async () => {
    const f = fixture({
      page: emptyPage(status)
    });

    const result = await f.run();

    assertRestricted(result);

    assert.equal(result.commitConfirmed, true);
    assert.equal(result.page.status, status);
    assert.equal(result.page.threads.length, 0);
  });

  test("inactive scope cannot resume old cursor: " + status, async () => {
    const f = fixture({
      page: emptyPage(status)
    });

    await assert.rejects(() =>
      f.run(runId, cursor(first.reservationId))
    );

    assert.equal(f.events.includes("commit"), false);
  });
}

test("empty selected page is valid", async () => {
  const f = fixture({
    page: makePage({
      threads: Object.freeze([])
    })
  });

  const result = await f.run();

  assertRestricted(result);
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.page.threads.length, 0);
});

test("reply and notification permissions remain independent", async () => {
  for (const repliesEnabled of [false, true]) {
    for (const notificationsEnabled of [false, true]) {
      const p = makePage({
        scope: Object.freeze({
          ...scope,
          repliesEnabled,
          notificationsEnabled
        })
      });

      const f = fixture({ page: p });
      const result = await f.run();

      assertRestricted(result);

      assert.equal(
        result.page.scope.repliesEnabled,
        repliesEnabled
      );

      assert.equal(
        result.page.scope.notificationsEnabled,
        notificationsEnabled
      );
    }
  }
});

for (const malformed of [
  null,
  undefined,
  [],
  {},
  123,
  { ...page },
  makePage({ status: "invalid" }),
  makePage({ mailboxReadAuthorized: true }),
  makePage({ replyAuthorized: true }),
  makePage({ notificationAuthorized: true }),
  makePage({ transmissionAuthorized: true }),
  makePage({ threads: null }),
  makePage({ threads: [first] }),
  makePage({
    threads: Object.freeze(sortedThreads(11))
  }),
  makePage({ scope: null }),
  makePage({ scope: { ...scope } })
]) {
  test("invalid selection page cannot confirm receipt", async () => {
    const f = fixture({ page: malformed });

    await assert.rejects(() => f.run());

    assert.equal(f.events.includes("commit"), false);
  });
}

for (const patch of [
  { status: "none" },
  { campaignRunId: otherId },
  { stage: "registration_outreach" },
  { stage: "incoming_replies" },
  { scopeVerified: false },
  { schedulerLockedInTransaction: false },
  { incomingReadAuthorized: true },
  { replyAuthorized: true },
  { notificationAuthorized: true },
  { transmissionAuthorized: true },
  { ownershipReleaseAllowed: true },
  { campaignRequestId: null },
  { campaignRequestId: runId },
  { authorityGeneration: null },
  { authorityGeneration: campaignRequestId },
  { authorityGeneration: runId },
  { authorizedBy: null },
  { authorizedBy: 0 },
  { authorizedBy: -1 },
  { authorizedBy: "1" },
  { authorizedBy: 2147483648 },
  { repliesEnabled: 1 },
  { notificationsEnabled: "true" },
  { authorizedAfter: null },
  { authorizedAfter: 0 },
  { expiresAt: null },
  { expiresAt: authorizedAfter },
  { expiresAt: Math.floor(now / 1000) }
]) {
  test("invalid campaign scope: " + JSON.stringify(patch), async () => {
    const f = fixture({
      page: makePage({
        scope: Object.freeze({
          ...scope,
          ...patch
        })
      })
    });

    await assert.rejects(() => f.run());

    assert.equal(f.events.includes("commit"), false);
  });
}

test("campaign cannot be selected before authorization starts", async () => {
  const f = fixture({
    now: authorizedAfter * 1000 - 1
  });

  await assert.rejects(() => f.run());

  assert.equal(f.events.includes("commit"), false);
});

test("campaign expiry after transaction prevents receipt", async () => {
  const f = fixture({
    hook(stage, controls) {
      if (stage === "commit") {
        controls.setTime(expiresAt * 1000);
      }
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_SELECTION_SCOPE_EXPIRED/
  );

  assert.equal(f.events.includes("commit"), true);
});

test("campaign start boundary is inclusive", async () => {
  const f = fixture({
    now: authorizedAfter * 1000
  });

  const result = await f.run();

  assertRestricted(result);
  assert.equal(result.commitConfirmed, true);
});

for (const patch of [
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { authorizedBy: 2 },
  { reservationId: null },
  { reservationId: "invalid" },
  { reservationId: first.reservationId.toUpperCase() },
  { memberId: null },
  { memberId: "101" },
  { memberId: 0 },
  { memberId: -1 },
  { providerThreadId: null },
  { providerThreadId: "" },
  { providerThreadId: "bad/thread" },
  { providerThreadId: "x".repeat(192) }
]) {
  test("substituted thread rejected: " + JSON.stringify(patch), async () => {
    const f = fixture({
      page: makePage({
        threads: Object.freeze([
          Object.freeze({
            ...first,
            ...patch
          })
        ])
      })
    });

    await assert.rejects(() => f.run());

    assert.equal(f.events.includes("commit"), false);
  });
}

test("mutable thread cannot become committed evidence", async () => {
  const f = fixture({
    page: makePage({
      threads: Object.freeze([
        { ...first }
      ])
    })
  });

  await assert.rejects(() => f.run());
});

test("duplicate reservation is rejected", async () => {
  const f = fixture({
    page: makePage({
      threads: Object.freeze([
        first,
        first
      ])
    })
  });

  await assert.rejects(() => f.run());
});

for (const field of [
  "memberId",
  "providerThreadId"
]) {
  test("duplicate conversation ownership: " + field, async () => {
    const threads = sortedThreads(2);

    threads[1] = Object.freeze({
      ...threads[1],
      [field]: threads[0][field]
    });

    const f = fixture({
      page: makePage({
        threads: Object.freeze(threads)
      })
    });

    await assert.rejects(() => f.run());
  });
}

test("unordered conversation page is rejected", async () => {
  const f = fixture({
    page: makePage({
      threads: Object.freeze(
        sortedThreads(3).reverse()
      )
    })
  });

  await assert.rejects(() => f.run());
});

for (const continuation of [
  "",
  123,
  true,
  [],
  {},
  cursor("invalid"),
  cursor(first.reservationId.toUpperCase()),
  {
    ...cursor(first.reservationId),
    unexpected: true
  },
  {
    ...cursor(first.reservationId),
    campaignRequestId: null
  },
  {
    ...cursor(first.reservationId),
    authorityGeneration: campaignRequestId
  }
]) {
  test("invalid cursor prevents database connection", async () => {
    const f = fixture();

    await assert.rejects(() =>
      f.run(runId, continuation)
    );

    assert.equal(f.events.length, 0);
  });
}

test("cursor accessor is rejected without invocation", async () => {
  const f = fixture();

  const value = cursor(first.reservationId);

  let invoked = false;

  Object.defineProperty(
    value,
    "afterReservationId",
    {
      enumerable: true,

      get() {
        invoked = true;
        return first.reservationId;
      }
    }
  );

  await assert.rejects(() =>
    f.run(runId, value)
  );

  assert.equal(invoked, false);
  assert.equal(f.events.length, 0);
});

test("disabled execution cannot resume previous cursor", async () => {
  const f = fixture({ enabled: false });

  await assert.rejects(() =>
    f.run(runId, cursor(first.reservationId))
  );

  assert.equal(f.events.length, 0);
});

test("cursor is snapshotted before connection", async () => {
  const threads = sortedThreads(2);

  const continuation = cursor(
    threads[0].reservationId
  );

  const expected =
    continuation.afterReservationId;

  const f = fixture({
    page: makePage({
      threads: Object.freeze([threads[1]])
    }),

    hook(stage) {
      if (stage === "connection") {
        continuation.afterReservationId =
          "skipper-" + "f".repeat(64);
      }
    }
  });

  const result = await f.run(
    runId,
    continuation
  );

  assertRestricted(result);

  assert.equal(
    f.selections[0][2].afterReservationId,
    expected
  );

  assert.equal(
    Object.isFrozen(f.selections[0][2]),
    true
  );
});

for (const field of [
  "campaignRequestId",
  "authorityGeneration"
]) {
  test("foreign continuation scope rejected: " + field, async () => {
    const f = fixture();

    await assert.rejects(() =>
      f.run(runId, {
        ...cursor("skipper-" + "0".repeat(64)),
        [field]: otherId
      })
    );

    assert.equal(f.events.includes("commit"), false);
  });
}

test("cursor cannot repeat its last conversation", async () => {
  const f = fixture();

  await assert.rejects(() =>
    f.run(runId, cursor(first.reservationId))
  );
});

test("full page preserves verified continuation", async () => {
  const threads = Object.freeze(sortedThreads(10));

  const nextCursor = Object.freeze(
    cursor(threads[9].reservationId)
  );

  const f = fixture({
    page: makePage({
      threads,
      nextCursor
    })
  });

  const result = await f.run();

  assertRestricted(result);
  assert.equal(result.page.nextCursor, nextCursor);
  assert.equal(result.page.threads.length, 10);
});

test("partial page cannot advertise continuation", async () => {
  const f = fixture({
    page: makePage({
      nextCursor: Object.freeze(
        cursor(first.reservationId)
      )
    })
  });

  await assert.rejects(() => f.run());
});

for (const patch of [
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { afterReservationId: "skipper-" + "0".repeat(64) }
]) {
  test("invalid continuation evidence rejected", async () => {
    const threads = Object.freeze(sortedThreads(10));

    const f = fixture({
      page: makePage({
        threads,

        nextCursor: Object.freeze({
          ...cursor(threads[9].reservationId),
          ...patch
        })
      })
    });

    await assert.rejects(() => f.run());
  });
}

test("unconfirmed transaction callback cannot return receipt", async () => {
  const f = fixture({
    skipCallback: true
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_SELECTION_COMMIT_UNCONFIRMED/
  );

  assert.equal(f.selections.length, 0);
});

for (const replaceCommit of [
  () => null,
  () => undefined,
  () => true,
  value => Object.freeze({ ...value }),
  () => emptyPage("none")
]) {
  test("substituted committed result cannot authorize receipt", async () => {
    const f = fixture({ replaceCommit });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_COMMIT_UNCONFIRMED/
    );

    assert.equal(f.selections.length, 1);
  });
}

for (const field of [
  "connectionError",
  "transactionError",
  "selectionError",
  "commitError"
]) {
  test("storage failure is not retried: " + field, async () => {
    const f = fixture({
      [field]: new Error("Storage unavailable")
    });

    await assert.rejects(
      () => f.run(),
      /Storage unavailable/
    );

    assert.equal(f.connections.length, 1);
    assert.ok(f.selections.length <= 1);
  });
}

for (const stage of [
  "connection",
  "transaction",
  "selection",
  "commit"
]) {
  test("cancellation at " + stage + " denies receipt", async () => {
    const controller = new AbortController();

    const f = fixture({
      hook(current) {
        if (current === stage) {
          controller.abort();
        }
      }
    });

    await assert.rejects(() =>
      f.run(runId, null, controller.signal)
    );
  });

  test("disablement at " + stage + " denies receipt", async () => {
    const f = fixture({
      hook(current, controls) {
        if (current === stage) {
          controls.disable();
        }
      }
    });

    await assert.rejects(() => f.run());
  });

  for (const flag of [
    "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
    "SKIPPER_CORRESPONDENCE_SYNC_ENABLED"
  ]) {
    test("flag change at " + stage + ": " + flag, async () => {
      const f = fixture({
        hook(current, controls) {
          if (current === stage) {
            controls.env[flag] = "false";
          }
        }
      });

      await assert.rejects(() => f.run());
    });
  }

  test("executive substitution at " + stage + " denies receipt", async () => {
    const f = fixture({
      hook(current, controls) {
        if (current === stage) {
          controls.env.ADMIN_USERNAME =
            "different-executive";
        }
      }
    });

    await assert.rejects(() => f.run());
  });
}

test("pre-cancelled operation performs no storage access", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(runId, null, controller.signal)
  );

  assert.equal(f.events.length, 0);
});

test("shared bounded signal reaches connection and selector", async () => {
  const controller = new AbortController();

  const f = fixture();

  await f.run(
    runId,
    null,
    controller.signal
  );

  const signal = f.connections[0];

  assert.ok(signal instanceof AbortSignal);

  assert.equal(
    f.selections[0][3],
    signal
  );

  controller.abort();

  assert.equal(signal.aborted, true);
});

test("gateway has no independent provider or mutation capability", () => {
  assert.doesNotMatch(
    source,
    /\bfetch\s*\(|gmail\.googleapis\.com|getValidSkipperGoogleAccessToken/
  );

  assert.doesNotMatch(
    source,
    /\.execute\s*\(|\.insert\s*\(|\.update\s*\(|\.delete\s*\(/
  );
});
