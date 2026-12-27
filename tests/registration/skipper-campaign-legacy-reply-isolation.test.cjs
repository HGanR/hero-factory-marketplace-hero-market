const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const root = path.join(
  __dirname,
  "../../src/lib/executive-agent"
);

const incomingId = "a".repeat(64);

const claimId =
  "33333333-3333-4333-8333-333333333333";

const candidate = Object.freeze({
  id: incomingId,
  memberId: 7,
  senderEmail: "member@example.test"
});

const target = Object.freeze({
  memberId: 7,
  agentId: "test-agent",
  gmailThreadId: "test-thread"
});

function read(name) {
  return fs.readFileSync(
    path.join(root, name),
    "utf8"
  );
}

// Expand nested SQL fragments without connecting to a database.

function sql(strings, ...values) {
  let text = strings[0];
  const parameters = [];

  for (let index = 0; index < values.length; index++) {
    const value = values[index];

    if (
      value &&
      typeof value === "object" &&
      typeof value.text === "string" &&
      Array.isArray(value.values)
    ) {
      text += value.text;
      parameters.push(...value.values);
    } else {
      text += "?";
      parameters.push(value);
    }

    text += strings[index + 1];
  }

  return {
    text,
    values: parameters
  };
}

function load(name, dependencies = {}, env = {}) {
  const code = ts.transpileModule(read(name), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  const deps = {
    "server-only": {},
    "drizzle-orm": { sql },
    "node:crypto": crypto,
    ...dependencies
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    process: { env },

    fetch() {
      throw new Error("Unexpected network request");
    },

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  return module.exports;
}

const origin = load(
  "skipper-legacy-incoming-reply-origin.ts"
);

const predicate =
  origin.skipperLegacyIncomingReplyOriginSql();

function assertGuard(query) {
  assert.match(
    query.text,
    /e\.id = i\.outboundNotificationId/
  );

  assert.match(
    query.text,
    /FROM email_notifications history/
  );

  assert.match(
    query.text,
    /FROM skipper_campaign_transmission_attempts campaignAttempt/
  );

  assert.match(
    query.text,
    /campaignAttempt\.providerThreadId\s*=\s*BINARY i\.gmailThreadId/
  );

  assert.match(
    query.text,
    /JSON_CONTAINS_PATH/
  );
}

function fixture(responses = []) {
  const queries = [];
  const authorizationCalls = [];
  const events = [];

  const env = {
    ADMIN_USERNAME: "test-executive",
    SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED: "true",
    SKIPPER_CORRESPONDENCE_SYNC_ENABLED: "true",
    SKIPPER_OUTREACH_SEND_ENABLED: "true"
  };

  const db = {
    async execute(query) {
      const index = queries.length;
      queries.push(query);

      if (index >= responses.length) {
        throw new Error("Unexpected database query");
      }

      const result = responses[index];

      if (result instanceof Error) {
        throw result;
      }

      return [result];
    },

    async transaction(fn) {
      events.push("begin");

      try {
        const result = await fn(db);
        events.push("commit");
        return result;

      } catch (error) {
        events.push("reject");
        throw error;
      }
    }
  };

  const api = load(
    "skipper-incoming-reply-queue.ts",
    {
      "./skipper-commercial-db": {
        async withSkipperCommercialDb(fn) {
          return fn(db);
        }
      },

      "./skipper-google-config": {
        getSkipperGoogleConfig() {
          return { agentId: "test-agent" };
        }
      },

      "./skipper-legacy-incoming-reply-origin":
        origin,

      "./skipper-automatic-correspondence-authorization": {
        async getActiveSkipperPilotAuthorization(
          ...args
        ) {
          authorizationCalls.push(args);
          return { authorizedBy: 1 };
        }
      }
    },
    env
  );

  return {
    api,
    queries,
    authorizationCalls,
    events
  };
}

test("legacy origin binds the exact associated notification", () => {
  assertGuard(predicate);

  assert.match(
    predicate.text,
    /e\.userId = i\.memberId/
  );

  assert.match(
    predicate.text,
    /BINARY LOWER\(TRIM\(e\.recipientEmail\)\)\s*=\s*BINARY i\.senderEmail/
  );

  assert.match(
    predicate.text,
    /e\.emailType = 'SKIPPER_OUTREACH'/
  );

  assert.match(
    predicate.text,
    /e\.status = 'SENT'/
  );

  assert.match(
    predicate.text,
    /END\s*\)\s*=\s*BINARY i\.gmailThreadId/
  );
});

for (const mode of [
  "standing_registration",
  "individual_approval",
  "standing_incoming_reply"
]) {
  test("recognized legacy metadata: " + mode, () => {
    assert.ok(
      predicate.text.includes("'" + mode + "'")
    );
  });
}

test("campaign authorization mode is not in legacy allowlist", () => {
  assert.doesNotMatch(
    predicate.text,
    /'campaign_registration'/
  );
});

for (const key of [
  "campaignRequestId",
  "authorityGeneration",
  "campaignRunId",
  "campaignMetadataVersion",
  "transmissionAttemptId"
]) {
  test("campaign marker forbidden: " + key, () => {
    const matches = predicate.text.split(
      "'$." + key + "'"
    ).length - 1;

    assert.equal(matches, 2);
  });
}

test("malformed or missing origin metadata fails closed", () => {
  assert.match(
    predicate.text,
    /WHEN JSON_VALID\(e\.metadata\)/
  );

  assert.match(
    predicate.text,
    /WHEN JSON_VALID\(history\.metadata\)/
  );

  assert.match(
    predicate.text,
    /COALESCE\(/
  );

  assert.match(
    predicate.text,
    /ELSE 0\s+END,\s+0\s+\) = 1/
  );
});

test("mixed-thread history is checked independently", () => {
  assert.match(
    predicate.text,
    /NOT EXISTS\s*\(\s*SELECT 1\s+FROM email_notifications history/
  );

  assert.match(
    predicate.text,
    /history\.status = 'SENT'/
  );

  assert.match(
    predicate.text,
    /AND NOT \(\s*COALESCE\(/
  );
});

test("campaign journal exclusion does not depend on activation flags", () => {
  const source = read(
    "skipper-legacy-incoming-reply-origin.ts"
  );

  assert.doesNotMatch(
    source,
    /process\.env/
  );

  assert.match(
    predicate.text,
    /NOT EXISTS\s*\(\s*SELECT 1\s+FROM skipper_campaign_transmission_attempts/
  );
});

test("empty guarded enqueue discovery performs no mutation", async () => {
  const f = fixture([[]]);

  const result =
    await f.api.enqueueEligibleSkipperIncomingReplies();

  assert.equal(result.queued, 0);
  assert.equal(f.queries.length, 1);
  assert.equal(f.authorizationCalls.length, 0);

  assertGuard(f.queries[0]);
});

test("enqueue mutation repeats origin guard", async () => {
  const f = fixture([
    [candidate],
    { affectedRows: 1 }
  ]);

  const result =
    await f.api.enqueueEligibleSkipperIncomingReplies();

  assert.equal(result.queued, 1);
  assert.equal(f.queries.length, 2);

  assertGuard(f.queries[0]);
  assertGuard(f.queries[1]);

  assert.match(
    f.queries[1].text,
    /INSERT INTO skipper_incoming_reply_queue/
  );
});

test("rejected enqueue mutation cannot count queued work", async () => {
  const f = fixture([
    [candidate],
    { affectedRows: 0 }
  ]);

  const result =
    await f.api.enqueueEligibleSkipperIncomingReplies();

  assert.equal(result.queued, 0);
  assertGuard(f.queries[1]);
});

test("excluded origin cannot enter claim ownership", async () => {
  const f = fixture([[]]);

  assert.equal(
    await f.api.claimSkipperIncomingReply(incomingId),
    null
  );

  assert.equal(f.queries.length, 1);
  assertGuard(f.queries[0]);
});

test("legacy claim repeats origin guard in atomic mutation", async () => {
  const f = fixture([
    [target],
    [{ id: 7 }],
    [],
    [],
    { affectedRows: 1 }
  ]);

  const result =
    await f.api.claimSkipperIncomingReply(incomingId);

  assert.match(
    result,
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
  );

  assert.equal(f.queries.length, 5);

  assertGuard(f.queries[0]);
  assertGuard(f.queries[4]);

  assert.match(
    f.queries[4].text,
    /SET q\.status = 'processing'/
  );
});

test("rejected atomic mutation cannot return a claim", async () => {
  const f = fixture([
    [target],
    [{ id: 7 }],
    [],
    [],
    { affectedRows: 0 }
  ]);

  assert.equal(
    await f.api.claimSkipperIncomingReply(incomingId),
    null
  );

  assertGuard(f.queries[4]);
});

test("existing active reply still prevents another claim", async () => {
  const f = fixture([
    [target],
    [{ id: 7 }],
    [{ incomingId }]
  ]);

  assert.equal(
    await f.api.claimSkipperIncomingReply(incomingId),
    null
  );

  assert.equal(f.queries.length, 3);
});

test("unavailable journal prevents enqueue without retry", async () => {
  const f = fixture([
    new Error("Journal unavailable")
  ]);

  await assert.rejects(
    () => f.api.enqueueEligibleSkipperIncomingReplies(),
    /Journal unavailable/
  );

  assert.equal(f.queries.length, 1);
});

test("unavailable journal prevents claim without retry", async () => {
  const f = fixture([
    new Error("Journal unavailable")
  ]);

  await assert.rejects(
    () => f.api.claimSkipperIncomingReply(incomingId),
    /Journal unavailable/
  );

  assert.equal(f.queries.length, 1);
});

test("excluded claimed origin cannot expose encrypted body", async () => {
  const f = fixture([[]]);

  const result =
    await f.api.loadClaimedSkipperIncomingReply(
      incomingId,
      claimId
    );

  assert.equal(result, null);
  assert.equal(f.authorizationCalls.length, 0);

  assertGuard(f.queries[0]);
});

test("verified legacy origin still requires pilot authorization", async () => {
  const f = fixture([[
    {
      ...candidate,
      gmailMessageId: "provider-message",
      gmailThreadId: "test-thread",
      bodyEncrypted: "test-encrypted-content",
      outboundNotificationId: "test-notification"
    }
  ]]);

  const result =
    await f.api.loadClaimedSkipperIncomingReply(
      incomingId,
      claimId
    );

  assert.ok(result);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.memberId, 7);

  assert.equal(f.authorizationCalls.length, 1);

  assertGuard(f.queries[0]);
});

test("pilot worker discovery includes origin guard", async () => {
  const queries = [];
  let enqueueCalls = 0;
  let claimCalls = 0;
  let deliveryCalls = 0;

  const api = load(
    "skipper-incoming-reply-worker.ts",
    {
      "./skipper-commercial-db": {
        async withSkipperCommercialDb(fn) {
          return fn({
            async execute(query) {
              queries.push(query);
              return [[]];
            }
          });
        }
      },

      "./skipper-google-config": {
        getSkipperGoogleConfig() {
          return { agentId: "test-agent" };
        }
      },

      "./skipper-legacy-incoming-reply-origin":
        origin,

      "./skipper-incoming-reply-queue": {
        async enqueueEligibleSkipperIncomingReplies() {
          enqueueCalls++;
          return { queued: 0 };
        },
        async claimSkipperIncomingReply() {
          claimCalls++;
          return null;
        }
      },

      "./skipper-incoming-reply-delivery": {
        async deliverClaimedSkipperIncomingReply() {
          deliveryCalls++;
          throw new Error("Unexpected delivery");
        }
      }
    },
    {
      ADMIN_USERNAME: "test-executive",
      SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED: "true",
      SKIPPER_CORRESPONDENCE_SYNC_ENABLED: "true",
      SKIPPER_OUTREACH_SEND_ENABLED: "true",
      SKIPPER_LIVE_REPLY_DRAFT_ENABLED: "true",
      SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED: "true",
      SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED: "true"
    }
  );

  const result =
    await api.runSkipperIncomingReplyWorker();

  assert.equal(result.mode, "automatic_pilot");
  assert.equal(result.discovered, 0);
  assert.equal(result.sent, 0);
  assert.equal(enqueueCalls, 1);
  assert.equal(claimCalls, 0);
  assert.equal(deliveryCalls, 0);

  assertGuard(queries[0]);
});

test("reservation linkage repeats the origin guard", () => {
  const source = read(
    "skipper-incoming-reply-delivery.ts"
  );

  const pending = source.indexOf(
    "const pendingId = await reserveSkipperSend("
  );

  const linkage = source.indexOf(
    "SET q.reservationId ="
  );

  const guard = source.indexOf(
    "${skipperLegacyIncomingReplyOriginSql()}"
  );

  const rejection = source.indexOf(
    'throw new Error("Delivery reservation not linked.")'
  );

  assert.ok(pending >= 0);
  assert.ok(linkage > pending);
  assert.ok(guard > linkage);
  assert.ok(rejection > guard);
});

test("final provider request follows guarded authorization loader", () => {
  const source = read(
    "skipper-incoming-reply-delivery.ts"
  );

  const finalGrant = source.indexOf(
    "const finalGrant = await loadClaimedSkipperIncomingReply("
  );

  const provider = source.indexOf(
    "const response = await fetch("
  );

  assert.ok(finalGrant >= 0);
  assert.ok(provider > finalGrant);

  const boundary = source.slice(
    finalGrant,
    provider
  );

  assert.match(boundary, /!finalGrant/);
  assert.match(boundary, /Transmission authorization withdrawn/);
});

test("all seven integration points remain guarded", () => {
  const files = [
    ["skipper-incoming-reply-queue.ts", 5],
    ["skipper-incoming-reply-worker.ts", 1],
    ["skipper-incoming-reply-delivery.ts", 1]
  ];

  for (const [name, expected] of files) {
    const source = read(name);

    const matches = source.match(
      /\$\{skipperLegacyIncomingReplyOriginSql\(\)\}/g
    ) || [];

    assert.equal(matches.length, expected);
  }
});

test("origin guard has no database mutation or provider capability", () => {
  const source = read(
    "skipper-legacy-incoming-reply-origin.ts"
  );

  assert.doesNotMatch(
    source,
    /fetch\(|withSkipperCommercialDb\(|INSERT INTO|UPDATE skipper_|DELETE FROM/
  );
});


test("legacy claim checks campaign queue under member lock", async () => {
  const f = fixture([
    [target],
    [{ id: 7 }],
    [],
    [],
    { affectedRows: 1 }
  ]);

  assert.ok(
    await f.api.claimSkipperIncomingReply(incomingId)
  );

  assert.equal(f.queries.length, 5);

  assert.match(
    f.queries[1].text,
    /FROM marketplace_users/
  );

  assert.match(
    f.queries[2].text,
    /FROM skipper_incoming_reply_queue/
  );

  assert.match(
    f.queries[3].text,
    /FROM skipper_campaign_reply_queue/
  );

  for (const index of [1, 2, 3]) {
    assert.match(
      f.queries[index].text,
      /FOR UPDATE/
    );
  }

  assert.match(
    f.queries[3].text,
    /status IN \('processing', 'review'\)/
  );

  assert.deepEqual(
    f.queries[3].values,
    [7]
  );

  assert.match(
    f.queries[4].text,
    /UPDATE skipper_incoming_reply_queue/
  );

  assertGuard(f.queries[4]);
});

for (const status of ["processing", "review"]) {
  test(
    "legacy claim blocked by campaign " + status,
    async () => {
      const f = fixture([
        [target],
        [{ id: 7 }],
        [],
        [{ incomingId, status }]
      ]);

      assert.equal(
        await f.api.claimSkipperIncomingReply(incomingId),
        null
      );

      assert.equal(f.queries.length, 4);

      assert.ok(
        f.queries.every(
          q => !/UPDATE skipper_/.test(q.text)
        )
      );
    }
  );
}

for (const malformed of [
  null,
  undefined,
  {},
  "invalid",
  1
]) {
  test(
    "malformed campaign queue result fails closed: " +
      String(malformed),
    async () => {
      const f = fixture([
        [target],
        [{ id: 7 }],
        [],
        malformed
      ]);

      assert.equal(
        await f.api.claimSkipperIncomingReply(incomingId),
        null
      );

      assert.equal(f.queries.length, 4);
    }
  );
}

test("missing campaign queue fails closed without retry", async () => {
  const f = fixture([
    [target],
    [{ id: 7 }],
    [],
    new Error("Campaign queue unavailable")
  ]);

  await assert.rejects(
    () => f.api.claimSkipperIncomingReply(incomingId),
    /Campaign queue unavailable/
  );

  assert.equal(f.queries.length, 4);

  assert.deepEqual(
    f.events,
    ["begin", "reject"]
  );
});

test("legacy campaign exclusion is independent of campaign flags", () => {
  const source = read(
    "skipper-incoming-reply-queue.ts"
  );

  const start = source.indexOf(
    "export async function claimSkipperIncomingReply("
  );

  const end = source.indexOf(
    "UPDATE skipper_incoming_reply_queue",
    start
  );

  assert.ok(start >= 0);
  assert.ok(end > start);

  const boundary = source.slice(start, end);

  assert.match(
    boundary,
    /FROM skipper_campaign_reply_queue/
  );

  assert.doesNotMatch(
    boundary,
    /process\.env\.SKIPPER_CAMPAIGN_/
  );
});
