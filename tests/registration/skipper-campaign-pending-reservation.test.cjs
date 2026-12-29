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

const reservationId =
  "skipper-" + crypto.createHash("sha256")
    .update(JSON.stringify([7, "initial"]))
    .digest("hex");

const template = Object.freeze({
  purpose: "initial_outreach",
  subject: "Approved registration subject",
  bodyText: "Approved registration message."
});

const metadata = Object.freeze({
  approvalId: authority.approvalId,
  purpose: "initial_outreach",
  authorizationMode: "campaign_registration",
  registrationClaimId: authority.registrationClaimId,
  authorizedBy: authority.adminUserId,
  campaignRequestId: authority.campaignRequestId,
  authorityGeneration: authority.authorityGeneration,
  campaignRunId: authority.campaignRunId,
  campaignMetadataVersion: 2,
  reconciliationRequired: true
});

const persisted = Object.freeze({
  memberId: authority.memberId,
  campaignRunId: authority.campaignRunId,
  campaignRequestId: authority.campaignRequestId,
  authorityGeneration: authority.authorityGeneration,
  claimId: authority.registrationClaimId,
  reservationId,
  queueStatus: "processing",
  recipientEmail: authority.recipientEmail,
  authorizedBy: authority.adminUserId,

  notificationId: reservationId,
  notificationUserId: authority.memberId,
  notificationRecipient: authority.recipientEmail,
  notificationType: "SKIPPER_OUTREACH",
  notificationStatus: "PENDING",
  notificationSentAt: null,

  reservationSubject: template.subject,
  reservationBody: template.bodyText,

  reservationMetadata: JSON.stringify(metadata)
});

const fence = Object.freeze({
  runId: authority.campaignRunId,
  stage: "registration_outreach",
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  transmissionAuthorized: false,
  recoveryAuthorized: false,
  ownershipReleaseAllowed: false,
  commitConfirmed: false
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-pending-reservation.ts"
  ),
  "utf8"
);

const templateModule = source.match(
  /import\s*\{\s*SKIPPER_REGISTRATION_TEMPLATE,\s*\}\s*from\s*["']([^"']+)["']/
)?.[1];

assert.ok(templateModule);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function fixture(options = {}) {
  const events = [];
  const queries = [];
  const fenceCalls = [];

  let enabled = options.enabled !== false;

  const disable = () => {
    enabled = false;
  };

  const transaction = {
    async execute(query) {
      events.push("pending-read");
      queries.push(query);

      if (options.readError) {
        throw options.readError;
      }

      options.afterRead?.(disable);

      return [
        Object.hasOwn(options, "rows")
          ? options.rows
          : [persisted]
      ];
    }
  };

  const deps = {
    "server-only": {},

    "node:crypto": crypto,

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
    },

    "./skipper-campaign-execution-fence": {
      async inspectLockedSkipperCampaignExecutionFence(
        ...args
      ) {
        events.push("fence");
        fenceCalls.push(args);

        if (options.fenceError) {
          throw options.fenceError;
        }

        options.afterFence?.(disable);

        return Object.hasOwn(options, "fence")
          ? options.fence
          : fence;
      }
    },

    "./skipper-campaign-active-transmission-authority": {
      normalizeSkipperCampaignActiveTransmissionAuthority(
        input
      ) {
        events.push("normalize");

        return Object.hasOwn(options, "normalized")
          ? options.normalized
          : input === authority
            ? authority
            : null;
      }
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "@/lib/marketplace/skipper-email-verification-store": {
      SKIPPER_EMAIL_CONSENT_VERSION:
        "skipper-email-consent-v1"
    },

    [templateModule]: {
      SKIPPER_REGISTRATION_TEMPLATE: {
        ...template,
        ...options.template
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,

    process: {
      env: {
        ADMIN_USERNAME: "executive-test",
        ...options.env
      }
    },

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
    fenceCalls,
    transaction,

    run(input = authority, id = reservationId, signal) {
      return module.exports
        .inspectLockedSkipperCampaignPendingReservation(
          transaction,
          input,
          id,
          signal
        );
    }
  };
}

test("valid pending reservation returns frozen restricted evidence", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);

  for (const key of Object.keys(authority)) {
    assert.equal(result[key], authority[key]);
  }

  assert.equal(result.reservationId, reservationId);
  assert.equal(result.reservationStatus, "PENDING");
  assert.equal(result.campaignMetadataVersion, 2);
  assert.equal(result.schedulerLockedInTransaction, true);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(result.commitConfirmed, false);

  assert.deepEqual(f.events, [
    "normalize",
    "fence",
    "pending-read"
  ]);

  assert.equal(f.fenceCalls[0][0], f.transaction);

  assert.equal(
    f.fenceCalls[0][1],
    authority.campaignRunId
  );
});

test("disabled execution performs no queries", async () => {
  const f = fixture({ enabled: false });

  assert.equal(await f.run(), null);
  assert.deepEqual(f.events, []);
});

test("invalid authority prevents scheduler access", async () => {
  const f = fixture({ normalized: null });

  assert.equal(await f.run(), null);
  assert.equal(f.fenceCalls.length, 0);
});

test("missing administrator prevents scheduler access", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: "" }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.fenceCalls.length, 0);
});

for (const id of [
  null,
  "",
  123,
  true,
  {},
  [],
  reservationId.toUpperCase(),
  reservationId + "\n",
  "skipper-" + "a".repeat(64)
]) {
  test(
    "invalid deterministic reservation identity: " + String(id),
    async () => {
      const f = fixture();

      assert.equal(
        await f.run(authority, id),
        null
      );

      assert.equal(f.fenceCalls.length, 0);
      assert.equal(f.queries.length, 0);
    }
  );
}

for (const patch of [
  { purpose: "follow_up" },
  { subject: "" },
  { subject: null },
  { bodyText: "" },
  { bodyText: null }
]) {
  test(
    "invalid approved template: " + JSON.stringify(patch),
    async () => {
      const f = fixture({ template: patch });

      assert.equal(await f.run(), null);
      assert.equal(f.fenceCalls.length, 0);
    }
  );
}

for (const [label, value] of [
  ["missing fence", null],
  ["undefined fence", undefined],
  ["wrong run", { ...fence, runId: otherId }],
  ["wrong stage", {
    ...fence, stage: "incoming_replies"
  }],
  ["unverified owner", {
    ...fence, ownershipVerified: false
  }],
  ["unlocked scheduler", {
    ...fence, schedulerLockedInTransaction: false
  }],
  ["missing fields", {}]
]) {
  test("reject execution fence: " + label, async () => {
    const f = fixture({ fence: value });

    assert.equal(await f.run(), null);
    assert.equal(f.queries.length, 0);
  });
}

for (const [label, rows] of [
  ["missing reservation", []],
  ["multiple reservations", [persisted, persisted]],
  ["null result", null],
  ["undefined result", undefined],
  ["object result", {}],
  ["null row", [null]],
  ["array row", [[]]],
  ["primitive row", [123]]
]) {
  test("reject persisted result: " + label, async () => {
    const f = fixture({ rows });

    assert.equal(await f.run(), null);
    assert.equal(f.queries.length, 1);
  });
}

for (const [field, value] of [
  ["campaignRunId", otherId],
  ["campaignRequestId", otherId],
  ["authorityGeneration", otherId],
  ["claimId", otherId],
  ["memberId", 8],
  ["memberId", "07"],
  ["authorizedBy", 2],
  ["authorizedBy", "01"],
  ["recipientEmail", "other@example.test"],
  ["queueStatus", "sent"],
  ["queueStatus", "review"],
  ["queueStatus", "queued"],
  ["reservationId", null],
  ["reservationId", "skipper-" + "b".repeat(64)],
  ["notificationId", "skipper-" + "c".repeat(64)],
  ["notificationUserId", 8],
  ["notificationUserId", "07"],
  ["notificationRecipient", "other@example.test"],
  ["notificationRecipient", "Member@example.test"],
  ["notificationType", "OTHER"],
  ["notificationStatus", "SENT"],
  ["notificationStatus", "BOUNCED"],
  ["notificationStatus", "FAILED"],
  ["notificationSentAt", new Date()],
  ["notificationSentAt", undefined],
  ["reservationSubject", "Substituted subject"],
  ["reservationBody", "Substituted message"],
  ["reservationBody", template.bodyText + "\n"]
]) {
  test(
    "reject persisted substitution: " + field + "=" +
      String(value),
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          [field]: value
        }]
      });

      assert.equal(await f.run(), null);
    }
  );
}

for (const field of Object.keys(persisted)) {
  test("reject missing persisted field: " + field, async () => {
    const row = { ...persisted };

    delete row[field];

    const f = fixture({ rows: [row] });

    assert.equal(await f.run(), null);
  });
}

test("canonical integer string readbacks are accepted", async () => {
  const f = fixture({
    rows: [{
      ...persisted,
      memberId: "7",
      authorizedBy: "1",
      notificationUserId: "7"
    }]
  });

  assert.ok(await f.run());
});

for (const value of [
  null,
  undefined,
  true,
  123,
  {},
  "",
  "invalid json",
  "null",
  "[]",
  "{}",
  "true",
  "123",
  " ".repeat(8193)
]) {
  test(
    "reject malformed metadata: " + typeof value +
      " length=" + String(value).length,
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          reservationMetadata: value
        }]
      });

      assert.equal(await f.run(), null);
    }
  );
}

for (const field of Object.keys(metadata)) {
  test("reject missing metadata field: " + field, async () => {
    const incomplete = { ...metadata };

    delete incomplete[field];

    const f = fixture({
      rows: [{
        ...persisted,
        reservationMetadata:
          JSON.stringify(incomplete)
      }]
    });

    assert.equal(await f.run(), null);
  });
}

for (const patch of [
  { campaignRunId: otherId },
  { campaignRunId: null },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { approvalId: "standing-" + otherId },
  { authorizedBy: 2 },
  { authorizedBy: "1" },
  { authorizedBy: true },
  { purpose: "follow_up" },
  { authorizationMode: "standing_registration" },
  { campaignMetadataVersion: 1 },
  { campaignMetadataVersion: 3 },
  { campaignMetadataVersion: "2" },
  { reconciliationRequired: false },
  { reconciliationRequired: "true" },
  { gmailMessageId: "unexpected" },
  { unexpectedField: true }
]) {
  test(
    "reject metadata substitution: " + JSON.stringify(patch),
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          reservationMetadata: JSON.stringify({
            ...metadata,
            ...patch
          })
        }]
      });

      assert.equal(await f.run(), null);
    }
  );
}

test("metadata property ordering does not alter exact evidence", async () => {
  const reordered = Object.fromEntries(
    Object.entries(metadata).reverse()
  );

  const f = fixture({
    rows: [{
      ...persisted,
      reservationMetadata: JSON.stringify(reordered)
    }]
  });

  assert.ok(await f.run());
});

test("disablement during fence prevents pending read", async () => {
  const f = fixture({
    afterFence(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.queries.length, 0);
});

test("disablement during pending read denies evidence", async () => {
  const f = fixture({
    afterRead(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.queries.length, 1);
});

test("scheduler failure is propagated without retry", async () => {
  const failure = new Error("Scheduler unavailable");

  const f = fixture({
    fenceError: failure
  });

  await assert.rejects(
    () => f.run(),
    error => error === failure
  );

  assert.equal(f.fenceCalls.length, 1);
  assert.equal(f.queries.length, 0);
});

test("database failure is propagated without retry", async () => {
  const failure = new Error("Reservation read unavailable");

  const f = fixture({
    readError: failure
  });

  await assert.rejects(
    () => f.run(),
    error => error === failure
  );

  assert.equal(f.queries.length, 1);
});

test("pre-cancelled operation performs no inspection", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(authority, reservationId, controller.signal)
  );

  assert.deepEqual(f.events, []);
});

test("cancellation during fence prevents reservation read", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterFence() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(authority, reservationId, controller.signal)
  );

  assert.equal(f.queries.length, 0);
});

test("cancellation during reservation read denies evidence", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterRead() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(authority, reservationId, controller.signal)
  );

  assert.equal(f.queries.length, 1);
});

test("cancellation signal reaches scheduler fence", async () => {
  const controller = new AbortController();
  const f = fixture();

  await f.run(
    authority,
    reservationId,
    controller.signal
  );

  assert.equal(
    f.fenceCalls[0][2],
    controller.signal
  );
});

const contracts = [
  ["execution identity", /BINARY q\.campaignRunId\s*=\s*BINARY \?/],
  ["campaign identity", /BINARY q\.campaignRequestId\s*=\s*BINARY \?/],
  ["authority generation", /BINARY q\.authorityGeneration\s*=\s*BINARY \?/],
  ["claim identity", /BINARY q\.claimId\s*=\s*BINARY \?/],
  ["exact reservation", /BINARY q\.reservationId\s*=\s*BINARY \?/],
  ["linked notification", /BINARY notification\.id\s*=\s*BINARY q\.reservationId/],
  ["processing queue", /q\.status = 'processing'/],
  ["running execution", /execution\.status = 'running'/],
  ["registration stage", /execution\.stage = 'registration_outreach'/],
  ["active authority", /a\.expiresAt > UTC_TIMESTAMP\(\)/],
  ["pending account", /member\.isApproved = 0/],
  ["current consent", /p\.consentRecordedAt IS NOT NULL/],
  ["recipient suppression", /p\.suppressedAt IS NULL/],
  ["consent before snapshot", /p\.consentRecordedAt <= r\.selectedAt/],
  ["pending notification", /notification\.status = 'PENDING'/],
  ["unsent notification", /notification\.sentAt IS NULL/],
  ["approved subject", /BINARY notification\.subject\s*=\s*BINARY \?/],
  ["approved body", /BINARY notification\.body\s*=\s*BINARY \?/],
  ["execution metadata", /\$\.campaignRunId/],
  ["version two metadata", /\$\.campaignMetadataVersion[\s\S]*?= '2'/],
  ["reconciliation required", /\$\.reconciliationRequired[\s\S]*?= 'true'/],
  ["duplicate recipient protection", /duplicateMember\.id <> member\.id/],
  ["other outreach exclusion", /history\.emailType = 'SKIPPER_OUTREACH'/],
  ["own pending reservation exception", /BINARY history\.id <>\s*BINARY \?\s*OR history\.status <> 'PENDING'/],
  ["unconditional bounce exclusion", /history\.status = 'BOUNCED'\s*OR \(/],
  ["bounded locking query", /LIMIT 2\s+FOR UPDATE\s*$/]
];

for (const [label, predicate] of contracts) {
  test("Pending reservation SQL: " + label, async () => {
    const f = fixture();

    assert.ok(await f.run());

    assert.match(
      f.queries[0].text,
      predicate
    );
  });
}

test("pending inspection SQL is read-only", async () => {
  const f = fixture();

  await f.run();

  const query = f.queries[0].text.trim();

  assert.match(query, /^SELECT\b/);
  assert.match(query, /FOR UPDATE$/);

  assert.doesNotMatch(
    query.replace(/FOR UPDATE$/, ""),
    /\b(INSERT|DELETE|UPDATE|ALTER|DROP|COMMIT)\b/i
  );
});

test("module cannot independently connect or transmit", () => {
  assert.doesNotMatch(
    source,
    /withSkipperCommercialDb|fetch\s*\(|messages\/send|reserveSkipperSend/
  );
});

test("pending evidence binds exact approved message digest", async () => {
  const f = fixture();

  const result = await f.run();

  const expected = crypto.createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-message-v1",
      authority.recipientEmail,
      template.subject,
      template.bodyText,
      template.purpose
    ]), "utf8")
    .digest("hex");

  assert.equal(result.messageDigest, expected);
});

for (const [field, rowField] of [
  ["subject", "reservationSubject"],
  ["bodyText", "reservationBody"]
]) {
  test("message digest changes with approved " + field, async () => {
    const first = fixture();

    const changed = template[field] + " revised";

    const second = fixture({
      template: {
        [field]: changed
      },

      rows: [{
        ...persisted,
        [rowField]: changed
      }]
    });

    const original = await first.run();
    const revised = await second.run();

    assert.ok(original);
    assert.ok(revised);

    assert.notEqual(
      original.messageDigest,
      revised.messageDigest
    );
  });
}

test("message digest binds the verified recipient", async () => {
  const first = fixture();

  const alternate = Object.freeze({
    ...authority,
    recipientEmail: "alternate@example.test"
  });

  const second = fixture({
    normalized: alternate,

    rows: [{
      ...persisted,
      recipientEmail: alternate.recipientEmail,
      notificationRecipient: alternate.recipientEmail
    }]
  });

  const original = await first.run();

  const revised = await second.run(
    alternate,
    reservationId
  );

  assert.ok(original);
  assert.ok(revised);

  assert.notEqual(
    original.messageDigest,
    revised.messageDigest
  );
});
