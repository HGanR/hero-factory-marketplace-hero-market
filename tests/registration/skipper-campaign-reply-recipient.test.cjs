const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");

const DIR = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const SOURCE = fs.readFileSync(
  path.join(
    DIR,
    "skipper-campaign-reply-recipient.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(
  SOURCE,
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

const FLAGS = [
  "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
];

const RUN =
  "11111111-1111-4111-8111-111111111111";

const REQUEST =
  "22222222-2222-4222-8222-222222222222";

const GENERATION =
  "33333333-3333-4333-8333-333333333333";

const ATTEMPT =
  "44444444-4444-4444-8444-444444444444";

const restricted = Object.freeze({
  queueClaimAuthorized: false,
  decryptionAuthorized: false,
  draftAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
  commitConfirmed: false,
});

function hash(value) {
  return crypto.createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

function deriveId(mailboxKey, messageId) {
  return hash([
    "skipper-campaign-incoming-v1",
    mailboxKey,
    messageId,
  ]);
}

function harness(options = {}) {
  const env = {
    ADMIN_USERNAME: "executive",
    ...Object.fromEntries(
      FLAGS.map(flag => [flag, "true"])
    ),
    ...options.env,
  };

  const controller = new AbortController();
  const calls = [];
  const now = Math.floor(Date.now() / 1000);

  const scope = Object.freeze({
    status: "selected",
    campaignRunId: RUN,
    stage: "incoming_replies",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    initialAuthorityGeneration: GENERATION,
    authorizedBy: 1,
    authorizedAfter: now - 600,
    expiresAt: now + 258600,
    durationHours: 72,
    repliesEnabled: true,
    notificationsEnabled: true,
    scopeVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    ...restricted,
  });

  const replyScope = Object.freeze({
    scope,
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 1,
    expiresAt: scope.expiresAt,
    replyPermissionVerified: true,
    notificationsEnabled: true,
    schedulerLockedInTransaction: true,
    recipientVerified: false,
    messageOwnershipVerified: false,
    ...restricted,
  });

  const mailboxKey = "a".repeat(64);
  const providerMessageId = "incoming-message";

  const incomingId = deriveId(
    mailboxKey,
    providerMessageId
  );

  const row = {
    incomingId,
    mailboxKey,
    agentId: "skipper",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    incomingRunId: RUN,
    outboundReservationId:
      "skipper-" + hash([101, "initial"]),
    registrationAttemptId: ATTEMPT,
    authorizedBy: 1,
    memberId: 101,
    providerMessageId,
    providerThreadId: "campaign-thread",
    originalProviderMessageId: "original-message",
    receivedAtMs: (now - 100) * 1000,
    providerAcceptedAtMs: (now - 300) * 1000,
    recipientEmail: "member@example.test",
  };

  function boundary(stage) {
    options.onBoundary?.({
      stage,
      env,
      controller,
    });

    if (options.failAt === stage) {
      throw new Error("SIMULATED_FAILURE");
    }
  }

  const transaction = {
    async execute(query) {
      calls.push({
        stage: "recipient",
        query,
      });

      boundary("recipient");

      return options.result
        ? options.result({ ...row })
        : [[{ ...row }], []];
    },
  };

  function restrictedRequire(id) {
    if (id === "server-only") return {};
    if (id === "node:crypto") return crypto;

    if (id === "drizzle-orm") {
      return {
        sql(strings, ...values) {
          return {
            text: strings.join("?"),
            values,
          };
        },
      };
    }

    if (
      id === "./skipper-authority-generation"
    ) {
      return {
        isSkipperAuthorityGeneration(value) {
          return typeof value === "string" &&
            /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
              .test(value);
        },
      };
    }

    if (
      id === "./skipper-database-integer"
    ) {
      return {
        parseSkipperDatabaseInteger(value) {
          if (
            typeof value === "number" &&
            Number.isSafeInteger(value)
          ) return value;

          if (
            typeof value === "string" &&
            /^(0|[1-9][0-9]*)$/.test(value) &&
            Number.isSafeInteger(Number(value))
          ) return Number(value);

          return NaN;
        },
      };
    }

    if (
      id === "./skipper-incoming-message-ownership"
    ) {
      return {
        deriveSkipperCampaignIncomingId: deriveId,
      };
    }

    if (
      id === "@/lib/marketplace/skipper-email-verification-store"
    ) {
      return {
        SKIPPER_EMAIL_CONSENT_VERSION:
          "test-consent-version",
      };
    }

    if (
      id === "./skipper-campaign-reply-scope"
    ) {
      return {
        async inspectLockedSkipperCampaignReplyScope(
          tx, run, signal
        ) {
          assert.equal(tx, transaction);
          assert.equal(run, RUN);
          assert.equal(signal, controller.signal);

          calls.push({ stage: "scope" });
          boundary("scope");

          return options.noScope
            ? null
            : replyScope;
        },
      };
    }

    if (
      id === "./skipper-campaign-reply-ownership"
    ) {
      return {
        async inspectLockedSkipperCampaignReplyOwnership(
          tx, input, signal
        ) {
          assert.equal(tx, transaction);
          assert.equal(signal, controller.signal);

          calls.push({
            stage: "ownership",
            input,
          });

          boundary("ownership");

          const receipt = {
            ownership: Object.freeze({
              ...input,
            }),
            existingOwnershipVerified: true,
            historicalLegacyConflictExcluded: true,
            checkedInTransaction: true,
            recipientVerified: false,
            ...restricted,
          };

          return options.ownershipReceipt
            ? options.ownershipReceipt(receipt)
            : Object.freeze(receipt);
        },
      };
    }

    throw new Error(
      "UNEXPECTED_DEPENDENCY: " + id
    );
  }

  const mod = { exports: {} };

  new Function(
    "require",
    "module",
    "exports",
    "process",
    compiled
  )(
    restrictedRequire,
    mod,
    mod.exports,
    { env }
  );

  return {
    calls,
    row,
    scope,
    controller,

    run(id = incomingId, runId = RUN) {
      return mod.exports
        .inspectLockedSkipperCampaignReplyRecipient(
          transaction,
          runId,
          id,
          controller.signal
        );
    },
  };
}

test("valid recipient returns restricted evidence", async () => {
  const h = harness();
  const result = await h.run();

  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.recipientVerified, true);
  assert.equal(result.messageOwnershipVerified, true);
  assert.equal(result.checkedInTransaction, true);
  assert.equal(result.memberId, 101);
  assert.equal(result.incomingId, h.row.incomingId);
  assert.equal(
    result.recipientEmail,
    h.row.recipientEmail
  );

  for (const field of Object.keys(restricted)) {
    assert.equal(result[field], false, field);
  }

  assert.deepEqual(
    h.calls.map(call => call.stage),
    ["scope", "recipient", "ownership"]
  );

  assert.deepEqual(
    h.calls[2].input,
    {
      mailboxKey: h.row.mailboxKey,
      agentId: h.row.agentId,
      providerMessageId: h.row.providerMessageId,
      providerThreadId: h.row.providerThreadId,
      ownerKind: "campaign",
      ownerRecordId: h.row.incomingId,
      campaignRequestId: REQUEST,
    }
  );
});

for (const flag of FLAGS) {
  test("disabled flag denies: " + flag, async () => {
    const h = harness({
      env: { [flag]: "false" },
    });

    assert.equal(await h.run(), null);
    assert.equal(h.calls.length, 0);
  });
}

test("missing executive identity denies", async () => {
  const h = harness({
    env: { ADMIN_USERNAME: "" },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 0);
});

test("invalid incoming identifier denies", async () => {
  const h = harness();

  for (const id of [
    null, "", "invalid", "A".repeat(64),
  ]) {
    assert.equal(await h.run(id), null);
  }

  assert.equal(h.calls.length, 0);
});

test("invalid scheduler identity denies", async () => {
  const h = harness();

  assert.equal(
    await h.run(h.row.incomingId, "invalid"),
    null
  );

  assert.equal(h.calls.length, 0);
});

test("missing reply scope denies recipient query", async () => {
  const h = harness({ noScope: true });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 1);
});

test("ineligible recipient returns no evidence", async () => {
  const h = harness({
    result: () => [[], []],
  });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 2);
});

test("duplicate recipient evidence fails closed", async () => {
  const h = harness({
    result: row => [[row, row], []],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_RECIPIENT_AMBIGUOUS/
  );
});

test("malformed database result fails closed", async () => {
  const h = harness({
    result: () => null,
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_RECIPIENT_UNCONFIRMED/
  );
});

for (const [field, value] of [
  ["incomingId", "b".repeat(64)],
  ["campaignRequestId", ATTEMPT],
  ["authorityGeneration", ATTEMPT],
  ["incomingRunId", "invalid"],
  ["incomingRunId", REQUEST],
  ["registrationAttemptId", RUN],
  ["registrationAttemptId", GENERATION],
  ["authorizedBy", 2],
  ["memberId", 0],
  ["memberId", "0101"],
  ["outboundReservationId", "invalid"],
  ["recipientEmail", "Member@example.test"],
  ["recipientEmail", "invalid"],
  ["recipientEmail", "a,b@example.test"],
  ["originalProviderMessageId", "incoming-message"],
  ["originalProviderMessageId", "invalid/id"],
  ["receivedAtMs", 1],
  ["receivedAtMs", Number.MAX_SAFE_INTEGER],
  ["providerAcceptedAtMs", 1],
]) {
  test("invalid recipient field: " + field + "/" + value, async () => {
    const h = harness({
      result: row => [[{
        ...row,
        [field]: value,
      }], []],
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_RECIPIENT_INVALID/
    );

    assert.equal(h.calls.length, 2);
  });
}

for (const field of [
  "mailboxKey",
  "providerMessageId",
]) {
  test("derived identity mismatch: " + field, async () => {
    const h = harness({
      result: row => [[{
        ...row,
        [field]: "b".repeat(64),
      }], []],
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_RECIPIENT_IDENTITY_MISMATCH/
    );

    assert.equal(h.calls.length, 2);
  });
}

test("inherited database fields are rejected", async () => {
  const h = harness({
    result: row => [[Object.create(row)], []],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_RECIPIENT_INVALID/
  );
});

test("database accessors are never invoked", async () => {
  let invoked = false;

  const h = harness({
    result(row) {
      Object.defineProperty(row, "recipientEmail", {
        get() {
          invoked = true;
          return "member@example.test";
        },
      });

      return [[row], []];
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_RECIPIENT_INVALID/
  );

  assert.equal(invoked, false);
});

for (const field of [
  "mailboxKey",
  "agentId",
  "providerMessageId",
  "providerThreadId",
  "ownerKind",
  "ownerRecordId",
  "campaignRequestId",
]) {
  test("ownership substitution rejected: " + field, async () => {
    const h = harness({
      ownershipReceipt(receipt) {
        return Object.freeze({
          ...receipt,
          ownership: Object.freeze({
            ...receipt.ownership,
            [field]: "substituted",
          }),
        });
      },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_RECIPIENT_OWNERSHIP_UNVERIFIED/
    );
  });
}

for (const field of [
  "recipientVerified",
  ...Object.keys(restricted),
]) {
  test("unexpected ownership permission: " + field, async () => {
    const h = harness({
      ownershipReceipt(receipt) {
        return Object.freeze({
          ...receipt,
          [field]: true,
        });
      },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_RECIPIENT_OWNERSHIP_UNVERIFIED/
    );
  });
}

test("mutable ownership receipt is rejected", async () => {
  const h = harness({
    ownershipReceipt: receipt => receipt,
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_RECIPIENT_OWNERSHIP_UNVERIFIED/
  );
});

for (const stage of [
  "scope", "recipient", "ownership",
]) {
  test("cancellation during " + stage, async () => {
    const h = harness({
      onBoundary(context) {
        if (context.stage === stage) {
          context.controller.abort();
        }
      },
    });

    await assert.rejects(
      h.run(),
      { name: "AbortError" }
    );
  });

  test("executive substitution during " + stage, async () => {
    const h = harness({
      onBoundary(context) {
        if (context.stage === stage) {
          context.env.ADMIN_USERNAME = "other";
        }
      },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_RECIPIENT_AUTHORITY_LOST/
    );
  });

  test("failure propagates without retry: " + stage, async () => {
    const h = harness({ failAt: stage });

    await assert.rejects(
      h.run(),
      /SIMULATED_FAILURE/
    );

    assert.equal(
      h.calls.filter(c => c.stage === stage).length,
      1
    );
  });

  for (const flag of FLAGS) {
    test("revocation during " + stage + ": " + flag, async () => {
      const h = harness({
        onBoundary(context) {
          if (context.stage === stage) {
            context.env[flag] = "false";
          }
        },
      });

      await assert.rejects(
        h.run(),
        /CAMPAIGN_REPLY_RECIPIENT_AUTHORITY_LOST/
      );
    });
  }
}

test("pre-cancelled execution performs no work", async () => {
  const h = harness();
  h.controller.abort();

  await assert.rejects(
    h.run(),
    { name: "AbortError" }
  );

  assert.equal(h.calls.length, 0);
});

test("canonical database integer strings are accepted", async () => {
  const h = harness({
    result(row) {
      for (const field of [
        "memberId",
        "authorizedBy",
        "receivedAtMs",
        "providerAcceptedAtMs",
      ]) {
        row[field] = String(row[field]);
      }

      return [[row], []];
    },
  });

  const result = await h.run();

  assert.equal(result.memberId, 101);
  assert.equal(result.recipientVerified, true);
});

test("recipient SQL preserves existing eligibility predicates", async () => {
  const h = harness();
  await h.run();

  const query = h.calls[1].query;

  for (const condition of [
    "skipper_campaign_transmission_attempts",
    "skipper_registration_outreach_queue",
    "skipper_campaign_recipients",
    "skipper_campaign_incoming_correspondence",
    "skipper_autonomous_correspondence_enrollments",
    "skipper_correspondence_preferences",
    "j.status = 'provider_accepted'",
    "q.status = 'sent'",
    "outbound.status = 'SENT'",
    "revoked.revokedAt IS NOT NULL",
    "preferences.suppressedAt IS NULL",
    "preferences.consentRecordedAt <= r.selectedAt",
    "duplicateMember",
    "otherAttempt",
    "history.metadata",
    "i.senderAddressMatched = 1",
    "i.cryptographicAuthenticationVerified = 0",
    "i.untrustedContent = 1",
    "LIMIT 2",
    "FOR UPDATE",
  ]) {
    assert.ok(
      query.text.includes(condition),
      condition
    );
  }

  assert.match(query.text, /^\s*SELECT\b/i);

  assert.doesNotMatch(
    query.text,
    /\b(INSERT|DELETE|REPLACE)\b|contentEncrypted/i
  );

  assert.ok(query.values.includes(REQUEST));
  assert.ok(query.values.includes(GENERATION));
  assert.ok(query.values.includes(h.row.incomingId));
  assert.ok(!query.values.includes("test-consent-version"));
  assert.doesNotMatch(query.text, /skipper_email_verifications/);
});
