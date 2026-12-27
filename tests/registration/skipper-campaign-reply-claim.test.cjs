const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/skipper-campaign-reply-claim.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  },
}).outputText;

const FLAGS = [
  "SKIPPER_CAMPAIGN_REPLY_CLAIM_ENABLED",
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

const CLAIM =
  "44444444-4444-4444-8444-444444444444";

const INCOMING = "a".repeat(64);

const restricted = Object.freeze({
  decryptionAuthorized: false,
  draftAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
  commitConfirmed: false,
});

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

  const scope = Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 1,
    stage: "incoming_replies",
    repliesEnabled: true,
    schedulerLockedInTransaction: true,
    expiresAt:
      Math.floor(Date.now() / 1000) + 3600,
    ...options.scope,
  });

  const ownership = Object.freeze({
    ownerKind: "campaign",
    ownerRecordId: INCOMING,
    campaignRequestId: REQUEST,
    mailboxKey: "b".repeat(64),
    agentId: "skipper",
    providerMessageId: "incoming-message",
    providerThreadId: "campaign-thread",
    ...options.ownership,
  });

  const recipient = Object.freeze({
    incomingId: INCOMING,
    memberId: 101,
    recipientVerified: true,
    messageOwnershipVerified: true,
    checkedInTransaction: true,
    queueClaimAuthorized: false,

    replyScope: Object.freeze({
      campaignRunId: RUN,
      replyPermissionVerified: true,
      scope,
      ...options.replyScope,
    }),

    ownership: Object.freeze({
      ownership,
    }),

    ...restricted,
    ...options.recipient,
  });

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
      let stage;

      if (/^\s*UPDATE skipper_campaign_reply_queue\b/i.test(query.text)) {
        stage = "update";
      } else if (query.text.includes("FROM marketplace_users")) {
        stage = "member";
      } else if (query.text.includes("FROM skipper_incoming_reply_queue")) {
        stage = "legacy";
      } else if (query.text.includes("FROM skipper_campaign_reply_queue")) {
        stage = "active";
      } else {
        throw new Error("UNEXPECTED_SQL: " + query.text);
      }

      calls.push({ stage, query });
      boundary(stage);

      if (stage === "member") {
        return options.memberResult
          ? options.memberResult()
          : [[{ id: 101 }], []];
      }

      if (stage === "legacy") {
        return options.legacyResult
          ? options.legacyResult()
          : [[], []];
      }

      if (stage === "active") {
        return options.activeResult
          ? options.activeResult()
          : [[], []];
      }

      return options.updateResult
        ? options.updateResult()
        : [{ affectedRows: 1 }, []];
    },
  };

  function restrictedRequire(id) {
    if (id === "server-only") return {};

    if (id === "node:crypto") {
      return {
        randomUUID() {
          return options.claimId ?? CLAIM;
        },
      };
    }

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
            /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
              .test(value);
        },
      };
    }

    if (
      id === "./skipper-campaign-reply-recipient"
    ) {
      return {
        async inspectLockedSkipperCampaignReplyRecipient(
          tx, run, incoming, signal
        ) {
          assert.equal(tx, transaction);
          assert.equal(run, RUN);
          assert.equal(incoming, INCOMING);
          assert.equal(signal, controller.signal);

          calls.push({ stage: "recipient" });
          boundary("recipient");

          if (options.noRecipient) return null;

          return options.mutableRecipient
            ? { ...recipient }
            : recipient;
        },
      };
    }

    if (
      id === "./skipper-campaign-attempt-reconciliation"
    ) {
      return {
        async inspectLockedSkipperCampaignAttemptReconciliation(
          tx, run, signal
        ) {
          assert.equal(tx, transaction);
          assert.equal(run, RUN);
          assert.equal(signal, controller.signal);

          calls.push({
            stage: "reconciliation",
          });

          boundary("reconciliation");

          const receipt = {
            runId: RUN,
            ownershipVerified: true,
            schedulerLockedInTransaction: true,
            unresolvedAttemptsPresent: false,
            ownershipReleaseAllowed: false,
            automaticRetryAllowed: false,
            transmissionAuthorized: false,
            ...options.reconciliation,
          };

          return options.mutableReconciliation
            ? receipt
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
    controller,

    run(incoming = INCOMING, runId = RUN) {
      return mod.exports
        .claimLockedSkipperCampaignReply(
          transaction,
          runId,
          incoming,
          controller.signal
        );
    },
  };
}

test("valid claim returns restricted uncommitted evidence", async () => {
  const h = harness();
  const result = await h.run();

  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.incomingId, INCOMING);
  assert.equal(result.claimId, CLAIM);
  assert.equal(result.executionRunId, RUN);
  assert.equal(result.campaignRequestId, REQUEST);
  assert.equal(result.authorityGeneration, GENERATION);
  assert.equal(result.memberId, 101);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.claimWrittenInTransaction, true);
  assert.equal(result.recipientVerified, true);
  assert.equal(result.messageOwnershipVerified, true);
  assert.equal(result.schedulerLockedInTransaction, true);

  for (const field of Object.keys(restricted)) {
    assert.equal(result[field], false, field);
  }

  assert.deepEqual(
    h.calls.map(call => call.stage),
    [
      "recipient",
      "reconciliation",
      "member",
      "legacy",
      "active",
      "update"
    ]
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

test("invalid incoming identity denies", async () => {
  const h = harness();

  for (const value of [
    null, "", "invalid", "A".repeat(64),
  ]) {
    assert.equal(await h.run(value), null);
  }

  assert.equal(h.calls.length, 0);
});

test("invalid scheduler identity denies", async () => {
  const h = harness();

  assert.equal(
    await h.run(INCOMING, "invalid"),
    null
  );

  assert.equal(h.calls.length, 0);
});

test("missing recipient evidence denies claim", async () => {
  const h = harness({ noRecipient: true });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 1);
});

test("mutable recipient evidence rejected", async () => {
  const h = harness({
    mutableRecipient: true,
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CLAIM_EVIDENCE_INVALID/
  );
});

for (const [field, value] of [
  ["incomingId", "c".repeat(64)],
  ["recipientVerified", false],
  ["messageOwnershipVerified", false],
  ["checkedInTransaction", false],
  ["queueClaimAuthorized", true],
  ...Object.keys(restricted).map(
    field => [field, true]
  ),
]) {
  test("invalid recipient evidence: " + field, async () => {
    const h = harness({
      recipient: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CLAIM_EVIDENCE_INVALID/
    );

    assert.equal(h.calls.length, 1);
  });
}

for (const [field, value] of [
  ["campaignRunId", REQUEST],
  ["stage", "incoming_sync"],
  ["repliesEnabled", false],
  ["schedulerLockedInTransaction", false],
]) {
  test("invalid scheduler scope: " + field, async () => {
    const h = harness({
      scope: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CLAIM_EVIDENCE_INVALID/
    );
  });
}

test("expired campaign authorization rejects claim", async () => {
  const h = harness({
    scope: {
      expiresAt:
        Math.floor(Date.now() / 1000) - 1,
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CLAIM_AUTHORITY_LOST/
  );
});

for (const [field, value] of [
  ["ownerKind", "legacy"],
  ["ownerRecordId", "c".repeat(64)],
  ["campaignRequestId", GENERATION],
]) {
  test("ownership substitution rejected: " + field, async () => {
    const h = harness({
      ownership: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CLAIM_EVIDENCE_INVALID/
    );
  });
}

test("unresolved initial transmission blocks claim", async () => {
  const h = harness({
    reconciliation: {
      unresolvedAttemptsPresent: true,
    },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 2);
});

for (const [field, value] of [
  ["runId", REQUEST],
  ["ownershipVerified", false],
  ["schedulerLockedInTransaction", false],
  ["ownershipReleaseAllowed", true],
  ["automaticRetryAllowed", true],
  ["transmissionAuthorized", true],
  ["unresolvedAttemptsPresent", "false"],
]) {
  test("invalid reconciliation evidence: " + field, async () => {
    const h = harness({
      reconciliation: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CLAIM_RECONCILIATION_INVALID/
    );
  });
}

test("mutable reconciliation receipt rejected", async () => {
  const h = harness({
    mutableReconciliation: true,
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CLAIM_RECONCILIATION_INVALID/
  );
});

test("existing member claim blocks further processing", async () => {
  const h = harness({
    activeResult: () => [[{
      incomingId: "c".repeat(64),
    }], []],
  });

  assert.equal(await h.run(), null);

  assert.equal(
    h.calls.some(c => c.stage === "update"),
    false
  );
});

test("malformed active state rejected", async () => {
  const h = harness({
    activeResult: () => [null, []],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CLAIM_ACTIVE_STATE_INVALID/
  );
});

test("multiple active rows rejected", async () => {
  const h = harness({
    activeResult: () => [[{}, {}], []],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CLAIM_ACTIVE_STATE_INVALID/
  );
});

for (const claimId of [
  RUN, REQUEST, GENERATION, "invalid",
]) {
  test("invalid claim identity: " + claimId, async () => {
    const h = harness({ claimId });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CLAIM_IDENTITY_COLLISION/
    );

    assert.equal(
      h.calls.some(c => c.stage === "update"),
      false
    );
  });
}

test("zero affected rows returns no claim", async () => {
  const h = harness({
    updateResult: () => [{
      affectedRows: 0,
    }, []],
  });

  assert.equal(await h.run(), null);
});

for (const affectedRows of [
  2, -1, "1", null, undefined, NaN,
]) {
  test("unconfirmed mutation outcome: " + affectedRows, async () => {
    const h = harness({
      updateResult: () => [{
        affectedRows,
      }, []],
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CLAIM_OUTCOME_UNCONFIRMED/
    );
  });
}

test("inherited mutation outcome rejected", async () => {
  const h = harness({
    updateResult: () => [
      Object.create({ affectedRows: 1 }),
      [],
    ],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CLAIM_OUTCOME_UNCONFIRMED/
  );
});

test("mutation outcome accessor is never invoked", async () => {
  let invoked = false;

  const h = harness({
    updateResult() {
      return [{
        get affectedRows() {
          invoked = true;
          return 1;
        },
      }, []];
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CLAIM_OUTCOME_UNCONFIRMED/
  );

  assert.equal(invoked, false);
});

for (const stage of [
  "recipient",
  "reconciliation",
  "member",
  "legacy",
  "active",
  "update",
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
      /CAMPAIGN_REPLY_CLAIM_AUTHORITY_LOST/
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
        /CAMPAIGN_REPLY_CLAIM_AUTHORITY_LOST/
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

test("active claim inspection locks member queue state", async () => {
  const h = harness();
  await h.run();

  const query = h.calls.find(
    c => c.stage === "active"
  ).query;

  assert.match(
    query.text,
    /status IN \('processing', 'review'\)/
  );

  assert.match(query.text, /FOR UPDATE/);
  assert.ok(query.values.includes(101));
});

test("mutation is bound to exact queued message", async () => {
  const h = harness();
  await h.run();

  const query = h.calls.find(
    c => c.stage === "update"
  ).query;

  for (const condition of [
    "UPDATE skipper_campaign_reply_queue",
    "SET status = 'processing'",
    "AND status = 'queued'",
    "AND claimId IS NULL",
    "AND executionRunId IS NULL",
    "AND claimedAt IS NULL",
    "AND completedAt IS NULL",
    "BINARY incomingId",
    "BINARY campaignRequestId",
    "BINARY authorityGeneration",
    "BINARY mailboxKey",
    "BINARY agentId",
    "BINARY providerMessageId",
    "BINARY providerThreadId",
    "FROM_UNIXTIME",
  ]) {
    assert.ok(
      query.text.includes(condition),
      condition
    );
  }

  for (const value of [
    INCOMING,
    CLAIM,
    RUN,
    REQUEST,
    GENERATION,
    "b".repeat(64),
    "skipper",
    "incoming-message",
    "campaign-thread",
    101,
    1,
  ]) {
    assert.ok(
      query.values.includes(value),
      String(value)
    );
  }

  assert.doesNotMatch(
    query.text,
    /INSERT INTO|DELETE FROM|contentEncrypted/i
  );
});


test("shared member lock precedes both queue inspections", async () => {
  const h = harness();

  assert.ok(await h.run());

  const queries = h.calls
    .filter(c => c.query)
    .map(c => c.query);

  assert.equal(queries.length, 4);

  assert.match(
    queries[0].text,
    /FROM marketplace_users/
  );

  assert.match(
    queries[1].text,
    /FROM skipper_incoming_reply_queue/
  );

  assert.match(
    queries[2].text,
    /FROM skipper_campaign_reply_queue/
  );

  for (const query of queries.slice(0, 3)) {
    assert.match(query.text, /FOR UPDATE/);
    assert.ok(query.values.includes(101));
  }

  for (const query of queries.slice(1, 3)) {
    assert.match(
      query.text,
      /status IN \('processing', 'review'\)/
    );
  }

  assert.match(
    queries[3].text,
    /UPDATE skipper_campaign_reply_queue/
  );
});

test("missing member prevents campaign claim", async () => {
  const h = harness({
    memberResult: () => [[], []]
  });

  assert.equal(await h.run(), null);

  assert.deepEqual(
    h.calls.map(c => c.stage),
    ["recipient", "reconciliation", "member"]
  );
});

test("canonical numeric string member identity accepted", async () => {
  const h = harness({
    memberResult: () => [[{ id: "101" }], []]
  });

  assert.ok(await h.run());
});

for (const [label, rows] of [
  ["null", null],
  ["undefined", undefined],
  ["object", {}],
  ["string", "invalid"],
  ["multiple members", [{ id: 101 }, { id: 101 }]],
  ["null member", [null]],
  ["array member", [[]]],
  ["missing identity", [{}]],
  ["different member", [{ id: 102 }]],
  ["noncanonical identity", [{ id: "0101" }]],
  ["inherited identity", [Object.create({ id: 101 })]]
]) {
  test("invalid member lock rejected: " + label, async () => {
    const h = harness({
      memberResult: () => [rows, []]
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_MEMBER_LOCK_INVALID/
    );

    assert.equal(
      h.calls.some(c => c.stage === "update"),
      false
    );
  });
}

test("member identity accessor is never invoked", async () => {
  let invoked = false;

  const h = harness({
    memberResult: () => [[{
      get id() {
        invoked = true;
        return 101;
      }
    }], []]
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_MEMBER_LOCK_INVALID/
  );

  assert.equal(invoked, false);
});

for (const status of ["processing", "review"]) {
  test("campaign claim blocked by legacy " + status, async () => {
    const h = harness({
      legacyResult: () => [[{
        incomingId: "legacy-message",
        status
      }], []]
    });

    assert.equal(await h.run(), null);

    assert.deepEqual(
      h.calls.map(c => c.stage),
      ["recipient", "reconciliation", "member", "legacy"]
    );
  });
}

for (const [label, rows] of [
  ["null", null],
  ["undefined", undefined],
  ["object", {}],
  ["string", "invalid"],
  ["multiple rows", [{}, {}]]
]) {
  test("invalid legacy queue state rejected: " + label, async () => {
    const h = harness({
      legacyResult: () => [rows, []]
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_LEGACY_STATE_INVALID/
    );

    assert.equal(
      h.calls.some(c => c.stage === "update"),
      false
    );
  });
}
