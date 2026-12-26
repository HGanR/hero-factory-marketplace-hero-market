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

const attemptId =
  "66666666-6666-4666-8666-666666666666";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const template = Object.freeze({
  subject: "Welcome — meet SKIPPER",
  bodyText:
    "Hello,\n\nThis is the approved message.\n\n" +
    "Best regards,\nSKIPPER",
  purpose: "initial_outreach"
});

function digestFor(
  message = template,
  email = authority.recipientEmail
) {
  return crypto.createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-message-v1",
      email,
      message.subject,
      message.bodyText,
      message.purpose
    ]), "utf8")
    .digest("hex");
}

const reservationId =
  "skipper-" + crypto.createHash("sha256")
    .update(JSON.stringify([
      authority.memberId,
      "initial"
    ]))
    .digest("hex");

const messageDigest = digestFor();

const attempt = Object.freeze({
  reservationId,
  attemptId,
  campaignRunId: authority.campaignRunId,
  campaignRequestId: authority.campaignRequestId,
  authorityGeneration: authority.authorityGeneration,
  registrationClaimId: authority.registrationClaimId,
  memberId: authority.memberId,
  messageDigest,
  journalVersion: 1,
  campaignMetadataVersion: 2,
  status: "intent_recorded",
  commitConfirmed: true,
  transmissionAuthorized: false,
  automaticRetryAllowed: false
});

const pending = Object.freeze({
  ...authority,
  reservationId,
  reservationStatus: "PENDING",
  campaignMetadataVersion: 2,
  messageDigest,
  schedulerLockedInTransaction: true,
  transmissionAuthorized: false,
  commitConfirmed: false
});

const persisted = Object.freeze({
  reservationId,
  attemptId,
  campaignRunId: authority.campaignRunId,
  campaignRequestId: authority.campaignRequestId,
  authorityGeneration: authority.authorityGeneration,
  registrationClaimId: authority.registrationClaimId,
  approvalId: authority.approvalId,
  memberId: authority.memberId,
  authorizedBy: authority.adminUserId,
  messageDigest,
  journalVersion: 1,
  campaignMetadataVersion: 2,
  attemptStatus: "intent_recorded",
  recordedAt: "2026-12-26 10:00:00.123456",
  providerAcceptedAt: null,
  providerMessageId: null,
  providerThreadId: null,
  reviewedAt: null,
  outcomeCode: null
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-dispatch-evidence.ts"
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
  const pendingCalls = [];
  const events = [];

  let enabled = options.enabled !== false;

  const disable = () => {
    enabled = false;
  };

  const transaction = {
    async execute(query) {
      calls.push(query);
      events.push("journal");

      if (options.journalError) {
        throw options.journalError;
      }

      options.afterJournal?.(disable);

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
    "node:buffer": require("node:buffer"),

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
    },

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-active-transmission-authority": {
      normalizeSkipperCampaignActiveTransmissionAuthority(
        input
      ) {
        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input)
        ) return null;

        for (
          const [key, value] of
            Object.entries(authority)
        ) {
          if (input[key] !== value) return null;
        }

        return Object.freeze({
          ...authority
        });
      }
    },

    "./skipper-registration-outreach-template": {
      SKIPPER_REGISTRATION_TEMPLATE:
        options.template || template
    },

    "./skipper-campaign-pending-reservation": {
      async inspectLockedSkipperCampaignPendingReservation(
        ...args
      ) {
        events.push("pending");
        pendingCalls.push(args);

        if (options.pendingError) {
          throw options.pendingError;
        }

        options.afterPending?.(disable);

        return Object.hasOwn(options, "pending")
          ? options.pending
          : pending;
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,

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
    calls,
    pendingCalls,
    events,
    transaction,

    run(
      reviewed = authority,
      receipt = attempt,
      signal
    ) {
      return module.exports
        .inspectLockedSkipperCampaignDispatchEvidence(
          transaction,
          reviewed,
          receipt,
          signal
        );
    }
  };
}

test("verified dispatch returns frozen restricted evidence", async () => {
  const f = fixture();
  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);

  for (
    const [key, value] of
      Object.entries(authority)
  ) {
    assert.equal(result[key], value);
  }

  assert.equal(result.reservationId, reservationId);
  assert.equal(result.attemptId, attemptId);
  assert.equal(result.messageDigest, messageDigest);
  assert.equal(result.journalVersion, 1);
  assert.equal(result.campaignMetadataVersion, 2);
  assert.equal(result.attemptStatus, "intent_recorded");
  assert.equal(result.schedulerLockedInTransaction, true);
  assert.equal(result.commitConfirmed, false);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.ownershipReleaseAllowed, false);

  assert.deepEqual(f.events, [
    "pending",
    "journal"
  ]);

  assert.equal(f.pendingCalls.length, 1);
  assert.equal(f.calls.length, 1);
});

test("prepared MIME contains exact approved message", async () => {
  const f = fixture();
  const result = await f.run();

  assert.match(
    result.raw,
    /^[A-Za-z0-9_-]+$/
  );

  const decoded = Buffer.from(
    result.raw,
    "base64url"
  ).toString("utf8");

  const [header, body] =
    decoded.split("\r\n\r\n");

  const lines = header.split("\r\n");

  assert.equal(lines.length, 5);

  assert.equal(
    lines[0],
    "To: " + authority.recipientEmail
  );

  const encodedSubject =
    lines[1].match(
      /^Subject: =\?UTF-8\?B\?(.+)\?=$/
    );

  assert.ok(encodedSubject);

  assert.equal(
    Buffer.from(
      encodedSubject[1], "base64"
    ).toString("utf8"),
    template.subject
  );

  assert.equal(
    lines[2], "MIME-Version: 1.0"
  );

  assert.equal(
    lines[3],
    "Content-Type: text/plain; charset=UTF-8"
  );

  assert.equal(
    lines[4],
    "Content-Transfer-Encoding: base64"
  );

  assert.equal(
    Buffer.from(body, "base64").toString("utf8"),
    template.bodyText
  );

  assert.doesNotMatch(header, /(?:Cc|Bcc):/);

  for (const line of body.split("\r\n")) {
    assert.ok(line.length <= 76);
  }
});

test("disabled execution prevents inspection", async () => {
  const f = fixture({
    enabled: false
  });

  assert.equal(await f.run(), null);
  assert.equal(f.pendingCalls.length, 0);
  assert.equal(f.calls.length, 0);
});

test("invalid authority prevents inspection", async () => {
  const f = fixture();

  assert.equal(await f.run(null), null);
  assert.equal(f.pendingCalls.length, 0);
  assert.equal(f.calls.length, 0);
});

for (const value of [
  null, false, 123, "", [], {}
]) {
  test(
    "malformed attempt: " + String(value),
    async () => {
      const f = fixture();

      assert.equal(
        await f.run(authority, value),
        null
      );

      assert.equal(f.pendingCalls.length, 0);
      assert.equal(f.calls.length, 0);
    }
  );
}

for (const field of Object.keys(attempt)) {
  test(
    "missing committed attempt field: " + field,
    async () => {
      const f = fixture();
      const value = { ...attempt };

      delete value[field];

      assert.equal(
        await f.run(authority, value),
        null
      );

      assert.equal(f.pendingCalls.length, 0);
    }
  );
}

for (const patch of [
  { reservationId: "invalid" },
  { reservationId: "skipper-" + "a".repeat(64) },
  { attemptId: null },
  { attemptId: "invalid" },
  {
    attemptId:
      "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  },
  { attemptId: authority.campaignRunId },
  { attemptId: authority.campaignRequestId },
  { attemptId: authority.authorityGeneration },
  { attemptId: authority.registrationClaimId },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { memberId: 8 },
  { memberId: "7" },
  { messageDigest: null },
  { messageDigest: "a".repeat(64) },
  { messageDigest: "A".repeat(64) },
  { messageDigest: "a".repeat(63) },
  { journalVersion: 2 },
  { journalVersion: "1" },
  { campaignMetadataVersion: 1 },
  { status: "provider_accepted" },
  { status: "review" },
  { commitConfirmed: false },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true }
]) {
  test(
    "reject attempt substitution: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture();

      assert.equal(
        await f.run(
          authority,
          { ...attempt, ...patch }
        ),
        null
      );

      assert.equal(f.pendingCalls.length, 0);
      assert.equal(f.calls.length, 0);
    }
  );
}

test("unexpected attempt properties prevent inspection", async () => {
  const f = fixture();

  assert.equal(
    await f.run(
      authority,
      { ...attempt, unexpected: true }
    ),
    null
  );

  assert.equal(f.pendingCalls.length, 0);
});

test("attempt accessor is rejected without invocation", async () => {
  const f = fixture();

  let invoked = false;

  const value = { ...attempt };

  Object.defineProperty(value, "attemptId", {
    enumerable: true,

    get() {
      invoked = true;
      return attemptId;
    }
  });

  assert.equal(
    await f.run(authority, value),
    null
  );

  assert.equal(invoked, false);
  assert.equal(f.pendingCalls.length, 0);
});

test("symbol attempt properties are rejected", async () => {
  const f = fixture();

  assert.equal(
    await f.run(authority, {
      ...attempt,
      [Symbol("extra")]: true
    }),
    null
  );

  assert.equal(f.pendingCalls.length, 0);
});

test("hidden attempt field is rejected", async () => {
  const f = fixture();

  const value = { ...attempt };

  Object.defineProperty(value, "attemptId", {
    enumerable: false,
    value: attemptId
  });

  assert.equal(
    await f.run(authority, value),
    null
  );
});

for (const patch of [
  { subject: "Changed subject" },
  { bodyText: "Changed body" }
]) {
  test(
    "changed approved content rejects old attempt digest",
    async () => {
      const f = fixture({
        template: {
          ...template,
          ...patch
        }
      });

      assert.equal(await f.run(), null);
      assert.equal(f.pendingCalls.length, 0);
      assert.equal(f.calls.length, 0);
    }
  );
}

for (const patch of [
  { purpose: "follow_up" },
  { subject: "" },
  { subject: " " },
  { subject: "Hello\r\nBcc: other@example.test" },
  { subject: "a".repeat(80) },
  { bodyText: "" },
  { bodyText: "\x00" },
  { bodyText: "a".repeat(65537) }
]) {
  test(
    "invalid approved template denies dispatch evidence: " +
      Object.keys(patch)[0],
    async () => {
      const reviewedTemplate = {
        ...template,
        ...patch
      };

      const f = fixture({
        template: reviewedTemplate
      });

      assert.equal(
        await f.run(authority, {
          ...attempt,
          messageDigest: digestFor(reviewedTemplate)
        }),
        null
      );

      assert.equal(f.pendingCalls.length, 0);
      assert.equal(f.calls.length, 0);
    }
  );
}

test("missing pending reservation prevents journal access", async () => {
  const f = fixture({
    pending: null
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

for (const patch of [
  { reservationId: "invalid" },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { adminUserId: 2 },
  { approvalId: "standing-" + otherId },
  { memberId: 8 },
  { recipientEmail: "other@example.test" },
  { reservationStatus: "SENT" },
  { campaignMetadataVersion: 1 },
  { messageDigest: "a".repeat(64) },
  { schedulerLockedInTransaction: false },
  { transmissionAuthorized: true },
  { commitConfirmed: true }
]) {
  test(
    "reject pending evidence: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        pending: {
          ...pending,
          ...patch
        }
      });

      assert.equal(await f.run(), null);
      assert.equal(f.pendingCalls.length, 1);
      assert.equal(f.calls.length, 0);
    }
  );
}

for (const rows of [
  [],
  [persisted, persisted],
  null,
  undefined,
  {},
  [null],
  [[]],
  [123]
]) {
  test("invalid journal row shape denies dispatch", async () => {
    const f = fixture({ rows });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 1);
  });
}

for (const patch of [
  { reservationId: "invalid" },
  { attemptId: otherId },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { approvalId: "standing-" + otherId },
  { memberId: 8 },
  { memberId: "07" },
  { authorizedBy: 2 },
  { authorizedBy: true },
  { messageDigest: "a".repeat(64) },
  { journalVersion: 2 },
  { campaignMetadataVersion: 1 },
  { attemptStatus: "provider_accepted" },
  { attemptStatus: "review" },
  { recordedAt: null },
  { providerAcceptedAt: "already accepted" },
  { providerMessageId: "gmail-message" },
  { providerThreadId: "gmail-thread" },
  { reviewedAt: "already reviewed" },
  { outcomeCode: "RECONCILIATION_REQUIRED" }
]) {
  test(
    "reject journal substitution: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          ...patch
        }]
      });

      assert.equal(await f.run(), null);
      assert.equal(f.calls.length, 1);
    }
  );
}

test("canonical database integers are accepted", async () => {
  const f = fixture({
    rows: [{
      ...persisted,
      memberId: "7",
      authorizedBy: "1",
      journalVersion: "1",
      campaignMetadataVersion: "2"
    }]
  });

  assert.ok(await f.run());
});

test("disablement during pending verification prevents journal access", async () => {
  const f = fixture({
    afterPending(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("disablement during journal inspection denies evidence", async () => {
  const f = fixture({
    afterJournal(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("pending storage failure is propagated without retry", async () => {
  const f = fixture({
    pendingError: new Error(
      "Pending unavailable"
    )
  });

  await assert.rejects(
    () => f.run(),
    /Pending unavailable/
  );

  assert.equal(f.pendingCalls.length, 1);
  assert.equal(f.calls.length, 0);
});

test("journal storage failure is propagated without retry", async () => {
  const f = fixture({
    journalError: new Error(
      "Journal unavailable"
    )
  });

  await assert.rejects(
    () => f.run(),
    /Journal unavailable/
  );

  assert.equal(f.calls.length, 1);
});

test("pre-cancelled operation performs no inspection", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(
      authority,
      attempt,
      controller.signal
    )
  );

  assert.equal(f.pendingCalls.length, 0);
  assert.equal(f.calls.length, 0);
});

test("cancellation during pending inspection prevents journal read", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterPending() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(
      authority,
      attempt,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
});

test("cancelled journal inspection returns no evidence", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterJournal() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(
      authority,
      attempt,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 1);
});

test("pending verification shares transaction and signal", async () => {
  const controller = new AbortController();

  const f = fixture();

  assert.ok(await f.run(
    authority,
    attempt,
    controller.signal
  ));

  const args = f.pendingCalls[0];

  assert.equal(args[0], f.transaction);
  assert.equal(args[2], reservationId);
  assert.equal(args[3], controller.signal);
});

test("caller mutation cannot substitute prepared message evidence", async () => {
  const mutableAuthority = { ...authority };
  const mutableAttempt = { ...attempt };

  const f = fixture({
    afterPending() {
      mutableAuthority.recipientEmail =
        "other@example.test";

      mutableAttempt.attemptId = otherId;
      mutableAttempt.messageDigest = "a".repeat(64);
    }
  });

  const result = await f.run(
    mutableAuthority,
    mutableAttempt
  );

  assert.ok(result);

  assert.equal(
    result.recipientEmail,
    authority.recipientEmail
  );

  assert.equal(result.attemptId, attemptId);
  assert.equal(result.messageDigest, messageDigest);
});

const contracts = [
  [
    "exact attempt identity",
    /BINARY j\.attemptId\s*=\s*BINARY \?/
  ],
  [
    "exact reservation identity",
    /BINARY j\.reservationId\s*=\s*BINARY \?/
  ],
  [
    "exact scheduler identity",
    /BINARY j\.campaignRunId\s*=\s*BINARY \?/
  ],
  [
    "exact campaign identity",
    /BINARY j\.campaignRequestId\s*=\s*BINARY \?/
  ],
  [
    "exact authority generation",
    /BINARY j\.authorityGeneration\s*=\s*BINARY \?/
  ],
  [
    "exact registration claim",
    /BINARY j\.registrationClaimId\s*=\s*BINARY \?/
  ],
  [
    "exact message digest",
    /BINARY j\.messageDigest\s*=\s*BINARY \?/
  ],
  [
    "committed journal version",
    /j\.journalVersion = 1/
  ],
  [
    "version-two campaign metadata",
    /j\.campaignMetadataVersion = 2/
  ],
  [
    "unresolved transmission intent",
    /j\.status = 'intent_recorded'/
  ],
  [
    "no prior provider acceptance",
    /j\.providerAcceptedAt IS NULL/
  ],
  [
    "no provider message identifier",
    /j\.providerMessageId IS NULL/
  ],
  [
    "no provider thread identifier",
    /j\.providerThreadId IS NULL/
  ],
  [
    "no prior reconciliation review",
    /j\.reviewedAt IS NULL/
  ],
  [
    "claim remains processing",
    /q\.status = 'processing'/
  ],
  [
    "claim chronology",
    /q\.claimedAt <= j\.recordedAt/
  ],
  [
    "claim remains incomplete",
    /q\.completedAt IS NULL/
  ],
  [
    "bounded locking inspection",
    /LIMIT 2\s+FOR UPDATE/
  ]
];

for (const [
  name,
  predicate
] of contracts) {
  test("Dispatch SQL: " + name, async () => {
    const f = fixture();

    assert.ok(await f.run());

    assert.match(
      f.calls[0].text,
      predicate
    );
  });
}

test("dispatch inspection contains no mutation", async () => {
  const f = fixture();

  await f.run();

  for (const query of f.calls) {
    assert.match(query.text.trim(), /^SELECT\b/);

    const statement = query.text.replace(
      /FOR UPDATE/g,
      ""
    );

    assert.doesNotMatch(
      statement,
      /\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i
    );
  }
});

test("dispatch evidence cannot independently send or release ownership", () => {
  assert.doesNotMatch(
    source,
    /fetch\(|withSkipperCommercialDb|gmail\.googleapis\.com|SET ownerId/
  );

  assert.match(
    source,
    /transmissionAuthorized: false/
  );

  assert.match(
    source,
    /automaticRetryAllowed: false/
  );

  assert.match(
    source,
    /ownershipReleaseAllowed: false/
  );
});
