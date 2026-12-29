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

const outreachRunId =
  "44444444-4444-4444-8444-444444444444";

const otherId =
  "77777777-7777-4777-8777-777777777777";

const authorizedAfter =
  Math.floor(Date.now() / 1000) - 3600;

const expiresAt =
  authorizedAfter + 72 * 3600;

const consentVersion = "test-consent-v1";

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

const reconciliation = Object.freeze({
  runId,
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  unresolvedAttemptsPresent: false,
  transmissionAuthorized: false,
  automaticRetryAllowed: false,
  ownershipReleaseAllowed: false
});

function uuid(prefix, number) {
  return (
    prefix.repeat(8) + "-" +
    prefix.repeat(4) + "-4" +
    prefix.repeat(3) + "-8" +
    prefix.repeat(3) + "-" +
    number.toString(16).padStart(12, "0")
  );
}

function reservationId(memberId) {
  return "skipper-" + crypto
    .createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

function makeRow(number = 1) {
  const memberId = 100 + number;

  return {
    reservationId: reservationId(memberId),
    registrationAttemptId: uuid("a", number),
    registrationClaimId: uuid("b", number),
    outreachRunId,
    campaignRequestId,
    authorityGeneration: generation,
    authorizedBy: 1,
    memberId,
    recipientEmail: `member${number}@example.test`,
    providerMessageId: `message${number}`,
    providerThreadId: `thread${number}`,
    providerAcceptedAtMs:
      authorizedAfter * 1000 + 1000
  };
}

const first = Object.freeze(makeRow());

function makeRows(count) {
  return Array.from(
    { length: count },
    (_, index) => makeRow(index + 1)
  ).sort((a, b) =>
    a.reservationId < b.reservationId ? -1 : 1
  );
}

function makeCursor(afterReservationId) {
  return {
    campaignRequestId,
    authorityGeneration: generation,
    afterReservationId
  };
}

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-conversation-threads.ts"
  ),
  "utf8"
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function parseInteger(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value)
      ? value
      : NaN;
  }

  if (
    typeof value === "string" &&
    /^(0|[1-9][0-9]*)$/.test(value)
  ) {
    const number = Number(value);

    if (Number.isSafeInteger(number)) {
      return number;
    }
  }

  return NaN;
}

function fixture(options = {}) {
  const events = [];
  const queries = [];
  const scopeCalls = [];
  const reconciliationCalls = [];

  let enabled = options.enabled !== false;

  const env = {
    ADMIN_USERNAME: "executive",
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: "true",
    SKIPPER_CORRESPONDENCE_SYNC_ENABLED: "true",
    SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED: "true",
    ...options.env
  };

  const controls = {
    env,
    disable() {
      enabled = false;
    }
  };

  function hook(stage) {
    if (options.hook) {
      options.hook(stage, controls);
    }
  }

  const transaction = {
    async execute(query) {
      events.push("threads");
      queries.push(query);

      if (options.queryError) {
        throw options.queryError;
      }

      hook("threads");

      return [
        Object.hasOwn(options, "rows")
          ? options.rows
          : [first]
      ];
    }
  };

  const deps = {
    "server-only": {},
    "node:crypto": crypto,

    "drizzle-orm": {
      sql(strings, ...values) {
        return {
          text: strings.join("?"),
          values
        };
      }
    },

    "./skipper-database-integer": {
      parseSkipperDatabaseInteger: parseInteger
    },

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    },

    "@/lib/marketplace/skipper-email-verification-store": {
      SKIPPER_EMAIL_CONSENT_VERSION: consentVersion
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-incoming-scope": {
      async inspectLockedSkipperCampaignIncomingScope(
        ...args
      ) {
        events.push("scope");
        scopeCalls.push(args);

        if (options.scopeError) {
          throw options.scopeError;
        }

        hook("scope");

        if (Object.hasOwn(options, "scope")) {
          return options.scope;
        }

        if (!enabled) {
          return Object.freeze({
            status: "disabled"
          });
        }

        return scope;
      }
    },

    "./skipper-campaign-attempt-reconciliation": {
      async inspectLockedSkipperCampaignAttemptReconciliation(
        ...args
      ) {
        events.push("reconciliation");
        reconciliationCalls.push(args);

        if (options.reconciliationError) {
          throw options.reconciliationError;
        }

        hook("reconciliation");

        return Object.hasOwn(options, "reconciliation")
          ? options.reconciliation
          : reconciliation;
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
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
    queries,
    scopeCalls,
    reconciliationCalls,
    transaction,

    run(identity = runId, cursor = null, signal) {
      return module.exports
        .inspectLockedSkipperCampaignConversationThreads(
          transaction,
          identity,
          cursor,
          signal
        );
    }
  };
}

test("verified conversation returns restricted frozen evidence", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.status, "selected");
  assert.equal(result.threads.length, 1);
  assert.equal(result.nextCursor, null);
  assert.equal(result.mailboxReadAuthorized, false);
  assert.equal(result.replyAuthorized, false);
  assert.equal(result.notificationAuthorized, false);
  assert.equal(result.transmissionAuthorized, false);

  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.threads), true);
  assert.equal(Object.isFrozen(result.threads[0]), true);

  for (const [key, value] of Object.entries(first)) {
    assert.equal(result.threads[0][key], value);
  }

  assert.deepEqual(f.events, [
    "scope",
    "reconciliation",
    "threads"
  ]);

  assert.equal(f.scopeCalls[0][0], f.transaction);
  assert.equal(f.scopeCalls[0][1], runId);
  assert.equal(f.scopeCalls[0][2], "incoming_sync");

  assert.equal(f.reconciliationCalls[0][0], f.transaction);
  assert.equal(f.reconciliationCalls[0][1], runId);
});

for (const status of ["disabled", "none"]) {
  test("inactive scope prevents conversation reads: " + status, async () => {
    const f = fixture({
      scope: Object.freeze({ status })
    });

    const result = await f.run();

    assert.equal(result.status, status);
    assert.equal(result.threads.length, 0);
    assert.equal(result.nextCursor, null);
    assert.equal(result.mailboxReadAuthorized, false);
    assert.equal(f.queries.length, 0);
    assert.equal(f.reconciliationCalls.length, 0);
  });
}

test("empty confirmed conversation page is valid", async () => {
  const f = fixture({ rows: [] });
  const result = await f.run();

  assert.equal(result.status, "selected");
  assert.equal(result.threads.length, 0);
  assert.equal(result.nextCursor, null);
  assert.equal(result.mailboxReadAuthorized, false);
});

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

for (const patch of [
  { campaignRunId: otherId },
  { stage: "incoming_replies" },
  { scopeVerified: false },
  { schedulerLockedInTransaction: false },
  { incomingReadAuthorized: true },
  { replyAuthorized: true },
  { notificationAuthorized: true },
  { transmissionAuthorized: true },
  { ownershipReleaseAllowed: true }
]) {
  test("invalid selected scope: " + JSON.stringify(patch), async () => {
    const f = fixture({
      scope: { ...scope, ...patch }
    });

    await assert.rejects(() => f.run());
    assert.equal(f.queries.length, 0);
  });
}

for (const patch of [
  { runId: otherId },
  { ownershipVerified: false },
  { schedulerLockedInTransaction: false },
  { unresolvedAttemptsPresent: true },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true },
  { ownershipReleaseAllowed: true }
]) {
  test("invalid reconciliation: " + JSON.stringify(patch), async () => {
    const f = fixture({
      reconciliation: {
        ...reconciliation,
        ...patch
      }
    });

    await assert.rejects(() => f.run());

    assert.equal(f.queries.length, 0);
    assert.equal(f.reconciliationCalls.length, 1);
  });
}

test("missing reconciliation denies conversation access", async () => {
  const f = fixture({ reconciliation: null });

  await assert.rejects(() => f.run());
  assert.equal(f.queries.length, 0);
});

for (const cursor of [
  "",
  true,
  123,
  [],
  {},
  {
    ...makeCursor(first.reservationId),
    unexpected: true
  },
  makeCursor("invalid"),
  makeCursor(first.reservationId.toUpperCase()),
  {
    ...makeCursor(first.reservationId),
    campaignRequestId: generation
  },
  {
    ...makeCursor(first.reservationId),
    authorityGeneration: null
  }
]) {
  test("malformed pagination cursor is rejected", async () => {
    const f = fixture();

    await assert.rejects(() => f.run(runId, cursor));
    assert.equal(f.queries.length, 0);
  });
}

test("cursor accessor is rejected without invocation", async () => {
  const f = fixture();

  let invoked = false;

  const cursor = makeCursor(first.reservationId);

  Object.defineProperty(cursor, "afterReservationId", {
    enumerable: true,
    get() {
      invoked = true;
      return first.reservationId;
    }
  });

  await assert.rejects(() => f.run(runId, cursor));

  assert.equal(invoked, false);
  assert.equal(f.queries.length, 0);
});

for (const patch of [
  { campaignRequestId: otherId },
  { authorityGeneration: otherId }
]) {
  test("stale campaign cursor prevents thread discovery", async () => {
    const f = fixture();

    await assert.rejects(() =>
      f.run(runId, {
        ...makeCursor(first.reservationId),
        ...patch
      })
    );

    assert.equal(f.queries.length, 0);
  });
}

test("bounded page returns ten threads and exact frozen continuation cursor", async () => {
  const rows = makeRows(11);
  const f = fixture({ rows });
  const result = await f.run();

  assert.equal(result.threads.length, 10);
  assert.ok(result.nextCursor);

  assert.equal(
    result.nextCursor.afterReservationId,
    rows[9].reservationId
  );

  assert.equal(
    result.nextCursor.campaignRequestId,
    campaignRequestId
  );

  assert.equal(
    result.nextCursor.authorityGeneration,
    generation
  );

  assert.equal(Object.isFrozen(result.nextCursor), true);
});

test("exactly ten threads need no continuation", async () => {
  const f = fixture({ rows: makeRows(10) });
  const result = await f.run();

  assert.equal(result.threads.length, 10);
  assert.equal(result.nextCursor, null);
});

test("next page strictly advances campaign cursor", async () => {
  const rows = makeRows(11);

  const f = fixture({
    rows: [rows[10]]
  });

  const result = await f.run(
    runId,
    makeCursor(rows[9].reservationId)
  );

  assert.equal(result.threads.length, 1);

  assert.equal(
    result.threads[0].reservationId,
    rows[10].reservationId
  );

  assert.equal(result.nextCursor, null);

  assert.ok(
    f.queries[0].values.includes(rows[9].reservationId)
  );
});

test("cursor mutation cannot substitute reviewed pagination boundary", async () => {
  const rows = makeRows(11);

  const cursor = makeCursor(rows[9].reservationId);

  const original = cursor.afterReservationId;

  const f = fixture({
    rows: [rows[10]],

    hook(stage) {
      if (stage === "scope") {
        cursor.afterReservationId = "skipper-" + "0".repeat(64);
      }
    }
  });

  const result = await f.run(runId, cursor);

  assert.equal(result.threads.length, 1);
  assert.ok(f.queries[0].values.includes(original));
});

test("cursor cannot return its own previous reservation", async () => {
  const f = fixture();

  await assert.rejects(() =>
    f.run(runId, makeCursor(first.reservationId))
  );
});

test("unordered page is rejected", async () => {
  const f = fixture({
    rows: makeRows(3).reverse()
  });

  await assert.rejects(() => f.run());
});

test("lookahead row must be valid before returning continuation", async () => {
  const rows = makeRows(11);

  rows[10].providerThreadId = "invalid/thread";

  const f = fixture({ rows });

  await assert.rejects(() => f.run());
});

for (const rows of [
  null,
  undefined,
  {},
  "invalid",
  [null],
  [[]],
  [7],
  makeRows(12)
]) {
  test("malformed or oversized thread result is rejected", async () => {
    const f = fixture({ rows });

    await assert.rejects(() => f.run());

    assert.equal(f.queries.length, 1);
  });
}

const invalidFields = [
  ["reservationId", null],
  ["reservationId", "skipper-" + "a".repeat(64)],
  ["reservationId", first.reservationId.toUpperCase()],
  ["registrationAttemptId", null],
  ["registrationAttemptId", "invalid"],
  ["registrationAttemptId", runId],
  ["registrationAttemptId", first.registrationClaimId],
  ["registrationClaimId", null],
  ["registrationClaimId", generation],
  ["outreachRunId", null],
  ["outreachRunId", runId],
  ["outreachRunId", campaignRequestId],
  ["campaignRequestId", otherId],
  ["authorityGeneration", otherId],
  ["authorizedBy", null],
  ["authorizedBy", 2],
  ["authorizedBy", "01"],
  ["memberId", null],
  ["memberId", true],
  ["memberId", 0],
  ["memberId", 101.5],
  ["memberId", "0101"],
  ["recipientEmail", null],
  ["recipientEmail", ""],
  ["recipientEmail", "invalid"],
  ["recipientEmail", "Member@example.test"],
  ["recipientEmail", "member@example.test\n"],
  ["recipientEmail", "member,other@example.test"],
  ["providerMessageId", null],
  ["providerMessageId", ""],
  ["providerMessageId", "invalid/id"],
  ["providerThreadId", null],
  ["providerThreadId", ""],
  ["providerThreadId", "invalid thread"],
  ["providerThreadId", "x".repeat(192)],
  ["providerAcceptedAtMs", null],
  ["providerAcceptedAtMs", NaN],
  ["providerAcceptedAtMs", Infinity],
  ["providerAcceptedAtMs", authorizedAfter * 1000 - 1],
  ["providerAcceptedAtMs", expiresAt * 1000]
];

for (const [field, value] of invalidFields) {
  test("reject persisted thread field: " + field + "=" + String(value), async () => {
    const f = fixture({
      rows: [{ ...first, [field]: value }]
    });

    await assert.rejects(() => f.run());
    assert.equal(f.queries.length, 1);
  });
}

for (const field of Object.keys(first)) {
  test("missing conversation field: " + field, async () => {
    const row = { ...first };
    delete row[field];

    const f = fixture({ rows: [row] });

    await assert.rejects(() => f.run());
  });
}

test("canonical database integer strings are accepted", async () => {
  const f = fixture({
    rows: [{
      ...first,
      memberId: String(first.memberId),
      authorizedBy: String(first.authorizedBy),
      providerAcceptedAtMs: String(first.providerAcceptedAtMs)
    }]
  });

  const result = await f.run();

  assert.equal(result.threads.length, 1);
  assert.equal(result.threads[0].memberId, first.memberId);
  assert.equal(result.threads[0].authorizedBy, first.authorizedBy);
});

test("campaign start boundary is inclusive", async () => {
  const f = fixture({
    rows: [{
      ...first,
      providerAcceptedAtMs: authorizedAfter * 1000
    }]
  });

  const result = await f.run();

  assert.equal(result.threads.length, 1);
});

test("duplicate reservation cannot be selected twice", async () => {
  const f = fixture({
    rows: [first, first]
  });

  await assert.rejects(() => f.run());
});

for (const field of [
  "recipientEmail",
  "providerThreadId",
  "registrationAttemptId",
  "registrationClaimId"
]) {
  test("duplicate conversation ownership field: " + field, async () => {
    const rows = makeRows(2);

    rows[1][field] = rows[0][field];

    const f = fixture({ rows });

    await assert.rejects(() => f.run());
  });
}

for (const stage of [
  "scope",
  "reconciliation",
  "threads"
]) {
  test("cancellation during " + stage + " prevents receipt", async () => {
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

  test("disablement during " + stage + " prevents receipt", async () => {
    const f = fixture({
      hook(current, controls) {
        if (current === stage) {
          controls.disable();
        }
      },

      scope
    });

    await assert.rejects(() => f.run());
  });

  test("provider disablement during " + stage + " prevents receipt", async () => {
    const f = fixture({
      hook(current, controls) {
        if (current === stage) {
          controls.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED =
            "false";
        }
      }
    });

    await assert.rejects(() => f.run());
  });

  test("sync disablement during " + stage + " prevents receipt", async () => {
    const f = fixture({
      hook(current, controls) {
        if (current === stage) {
          controls.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED =
            "false";
        }
      }
    });

    await assert.rejects(() => f.run());
  });

  test("administrator substitution during " + stage + " prevents receipt", async () => {
    const f = fixture({
      hook(current, controls) {
        if (current === stage) {
          controls.env.ADMIN_USERNAME = "different-executive";
        }
      }
    });

    await assert.rejects(() => f.run());
  });
}

for (const stage of [
  "scopeError",
  "reconciliationError",
  "queryError"
]) {
  test("storage failure is propagated without retry: " + stage, async () => {
    const f = fixture({
      [stage]: new Error("Storage unavailable")
    });

    await assert.rejects(
      () => f.run(),
      /Storage unavailable/
    );

    assert.ok(f.scopeCalls.length <= 1);
    assert.ok(f.reconciliationCalls.length <= 1);
    assert.ok(f.queries.length <= 1);
  });
}

test("pre-cancelled inspection performs no queries", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(runId, null, controller.signal)
  );

  assert.equal(f.events.length, 0);
});

test("original cancellation signal reaches both guards", async () => {
  const controller = new AbortController();
  const f = fixture();

  await f.run(runId, null, controller.signal);

  assert.equal(f.scopeCalls[0][3], controller.signal);

  assert.equal(
    f.reconciliationCalls[0][2],
    controller.signal
  );
});

const contracts = [
  ["confirmed attempt journal",
    /skipper_campaign_transmission_attempts/i],

  ["provider acceptance",
    /provider_accepted/],

  ["registration queue ownership",
    /skipper_registration_outreach_queue/],

  ["immutable recipient snapshot",
    /skipper_campaign_recipients/],

  ["current marketplace identity",
    /marketplace_users/],

  ["confirmed notification",
    /email_notifications/],

  ["sent notification",
    /'SENT'/],

  ["campaign ownership",
    /j\.campaignRequestId/],

  ["authority generation",
    /j\.authorityGeneration/],

  ["registration claim",
    /j\.registrationClaimId/],

  ["provider message identity",
    /j\.providerMessageId/],

  ["provider thread identity",
    /j\.providerThreadId/],

  ["current enrollment",
    /skipper_autonomous_correspondence_enrollments/],

  ["current correspondence preferences",
    /skipper_correspondence_preferences/],

  ["consent before recipient selection", /preferences\.consentRecordedAt <= r\.selectedAt/],

  ["exclusive origin checks",
    /NOT EXISTS\s*\(/i],

  ["bounded continuation",
    /ORDER BY[\s\S]*reservationId[\s\S]*LIMIT\s+11/i],

  ["transaction locking",
    /FOR UPDATE/i]
];

for (const [label, predicate] of contracts) {
  test("Conversation SQL: " + label, async () => {
    const f = fixture();

    await f.run();

    assert.equal(f.queries.length, 1);
    assert.match(f.queries[0].text, predicate);
  });
}

test("campaign scope is parameterized without a mailbox-verification requirement", async () => {
  const f = fixture();

  await f.run();

  const values = f.queries[0].values;

  for (const expected of [
    campaignRequestId,
    generation,
    1,
    authorizedAfter,
    expiresAt
  ]) {
    assert.ok(values.includes(expected));
  }
});

test("conversation inspection performs read-only locking SQL", async () => {
  const f = fixture();

  await f.run();

  for (const query of f.queries) {
    assert.match(query.text.trim(), /^SELECT\b/i);

    assert.doesNotMatch(
      query.text,
      /\b(INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i
    );

    assert.doesNotMatch(
      query.text,
      /\bUPDATE\s+\w+\s+SET\b/i
    );

    assert.match(query.text, /FOR UPDATE/i);
  }
});

test("selector cannot independently connect to mailbox or provider", () => {
  assert.doesNotMatch(
    source,
    /\bfetch\s*\(|gmail\.googleapis\.com|withSkipperCommercialDb|getValidSkipperGoogleAccessToken|getActiveSkipperPilotAuthorization/
  );
});
