const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/skipper-campaign-reply-queue-preparation.ts"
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
  "SKIPPER_CAMPAIGN_REPLY_QUEUE_PREPARATION_ENABLED",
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
const MAILBOX = "b".repeat(64);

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

function uuid(value) {
  return typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
      .test(value);
}

function rowFor(status = "queued") {
  const claimed =
    status === "processing" ||
    status === "sent";

  const completed =
    status !== "queued" &&
    status !== "processing";

  return {
    incomingId: INCOMING,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    mailboxKey: MAILBOX,
    agentId: "skipper",
    memberId: 101,
    authorizedBy: 1,
    providerMessageId: "incoming-message",
    providerThreadId: "campaign-thread",
    status,
    claimId: claimed ? CLAIM : null,
    executionRunId: claimed ? RUN : null,
    claimedAt: claimed
      ? "2026-12-27 10:00:00.000000"
      : null,
    completedAt: completed
      ? "2026-12-27 10:01:00.000000"
      : null,
  };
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

  let rows = options.rows ?? [];
  let inspections = 0;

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
    mailboxKey: MAILBOX,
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

    replyScope: Object.freeze({
      campaignRunId: RUN,
      replyPermissionVerified: true,
      scope,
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
      const insert =
        /^\s*INSERT\b/i.test(query.text);

      const stage = insert
        ? "insert"
        : ++inspections === 1
          ? "inspect"
          : "confirm";

      calls.push({ stage, query });
      boundary(stage);

      if (insert) {
        if (options.insertResult) {
          return options.insertResult();
        }

        rows = [rowFor()];

        return [{ affectedRows: 1 }, []];
      }

      if (
        stage === "confirm" &&
        options.confirmResult
      ) {
        return options.confirmResult();
      }

      if (
        stage === "inspect" &&
        options.inspectResult
      ) {
        return options.inspectResult();
      }

      return [rows, []];
    },
  };

  function restrictedRequire(id) {
    if (id === "server-only") return {};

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
        isSkipperAuthorityGeneration: uuid,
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
        .prepareLockedSkipperCampaignReplyQueueEntry(
          transaction,
          runId,
          incoming,
          controller.signal
        );
    },
  };
}

test("eligible incoming message creates one queue entry", async () => {
  const h = harness();
  const result = await h.run();

  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.created, true);
  assert.equal(result.status, "queued");
  assert.equal(result.incomingId, INCOMING);
  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.campaignRequestId, REQUEST);
  assert.equal(result.authorityGeneration, GENERATION);
  assert.equal(result.memberId, 101);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.queueEntryVerified, true);
  assert.equal(result.recipientVerified, true);
  assert.equal(result.messageOwnershipVerified, true);
  assert.equal(result.checkedInTransaction, true);

  for (const field of Object.keys(restricted)) {
    assert.equal(result[field], false, field);
  }

  assert.deepEqual(
    h.calls.map(c => c.stage),
    [
      "recipient",
      "reconciliation",
      "inspect",
      "insert",
      "confirm",
    ]
  );
});

for (const status of [
  "queued",
  "processing",
  "review",
  "sent",
  "suppressed",
  "expired",
]) {
  test("existing state preserved: " + status, async () => {
    const row = Object.freeze(rowFor(status));

    const h = harness({
      rows: [row],
    });

    const result = await h.run();

    assert.equal(result.created, false);
    assert.equal(result.status, status);

    assert.equal(
      h.calls.some(c => c.stage === "insert"),
      false
    );
  });
}

test("repeated preparation never duplicates queue entry", async () => {
  const h = harness();

  assert.equal((await h.run()).created, true);
  assert.equal((await h.run()).created, false);

  assert.equal(
    h.calls.filter(c => c.stage === "insert").length,
    1
  );
});

for (const flag of FLAGS) {
  test("disabled feature denies: " + flag, async () => {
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

test("missing recipient evidence denies", async () => {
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
    /CAMPAIGN_REPLY_QUEUE_EVIDENCE_INVALID/
  );
});

for (const [field, value] of [
  ["incomingId", "c".repeat(64)],
  ["recipientVerified", false],
  ["messageOwnershipVerified", false],
  ["checkedInTransaction", false],
  ...Object.keys(restricted).map(
    field => [field, true]
  ),
]) {
  test("recipient evidence rejected: " + field, async () => {
    const h = harness({
      recipient: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_QUEUE_EVIDENCE_INVALID/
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
  test("scope substitution rejected: " + field, async () => {
    const h = harness({
      scope: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_QUEUE_EVIDENCE_INVALID/
    );
  });
}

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
      /CAMPAIGN_REPLY_QUEUE_EVIDENCE_INVALID/
    );
  });
}

test("expired authorization rejected", async () => {
  const h = harness({
    scope: {
      expiresAt:
        Math.floor(Date.now() / 1000) - 1,
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_AUTHORITY_LOST/
  );
});

test("unresolved transmission blocks preparation", async () => {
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
      /CAMPAIGN_REPLY_QUEUE_RECONCILIATION_INVALID/
    );
  });
}

test("mutable reconciliation rejected", async () => {
  const h = harness({
    mutableReconciliation: true,
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_RECONCILIATION_INVALID/
  );
});

test("ambiguous queue identity rejected", async () => {
  const h = harness({
    rows: [rowFor(), rowFor()],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_STATE_AMBIGUOUS/
  );
});

test("malformed queue result rejected", async () => {
  const h = harness({
    inspectResult: () => [null, []],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_STATE_AMBIGUOUS/
  );
});

for (const [field, value] of [
  ["incomingId", "c".repeat(64)],
  ["campaignRequestId", GENERATION],
  ["authorityGeneration", REQUEST],
  ["mailboxKey", "c".repeat(64)],
  ["agentId", "other-agent"],
  ["memberId", 102],
  ["authorizedBy", 2],
  ["providerMessageId", "other-message"],
  ["providerThreadId", "other-thread"],
]) {
  test("queue identity conflict: " + field, async () => {
    const h = harness({
      rows: [{
        ...rowFor(),
        [field]: value,
      }],
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_QUEUE_IDENTITY_CONFLICT/
    );

    assert.equal(
      h.calls.some(c => c.stage === "insert"),
      false
    );
  });
}

test("canonical database integer strings accepted", async () => {
  const h = harness({
    rows: [{
      ...rowFor(),
      memberId: "101",
      authorizedBy: "1",
    }],
  });

  assert.equal((await h.run()).created, false);
});

test("unknown queue status rejected", async () => {
  const h = harness({
    rows: [{
      ...rowFor(),
      status: "unknown",
    }],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_STATUS_INVALID/
  );
});

for (const [name, row] of [
  [
    "queued with claim",
    { ...rowFor(), claimId: CLAIM },
  ],
  [
    "processing without claim",
    { ...rowFor(), status: "processing" },
  ],
  [
    "sent without claim",
    {
      ...rowFor("sent"),
      claimId: null,
      executionRunId: null,
      claimedAt: null,
    },
  ],
  [
    "processing already completed",
    {
      ...rowFor("processing"),
      completedAt: "2026-12-27 10:01:00",
    },
  ],
  [
    "review without completion",
    {
      ...rowFor("review"),
      completedAt: null,
    },
  ],
  [
    "claim identity collision",
    {
      ...rowFor("processing"),
      claimId: RUN,
    },
  ],
  [
    "claim generation collision",
    {
      ...rowFor("processing"),
      claimId: GENERATION,
    },
  ],
  [
    "partial claim metadata",
    {
      ...rowFor("processing"),
      claimedAt: null,
    },
  ],
]) {
  test("invalid queue state: " + name, async () => {
    const h = harness({ rows: [row] });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_QUEUE_STATE_INVALID/
    );
  });
}

test("inherited queue fields rejected", async () => {
  const h = harness({
    rows: [Object.create(rowFor())],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_STATE_INVALID/
  );
});

test("queue field accessor is never invoked", async () => {
  let invoked = false;
  const row = rowFor();

  Object.defineProperty(row, "memberId", {
    get() {
      invoked = true;
      return 101;
    },
  });

  const h = harness({ rows: [row] });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_STATE_INVALID/
  );

  assert.equal(invoked, false);
});

for (const affectedRows of [
  0, 2, -1, "1", null, undefined, NaN,
]) {
  test("unconfirmed insertion: " + affectedRows, async () => {
    const h = harness({
      insertResult: () => [{
        affectedRows,
      }, []],
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_QUEUE_INSERT_UNCONFIRMED/
    );
  });
}

test("inherited insertion outcome rejected", async () => {
  const h = harness({
    insertResult: () => [
      Object.create({ affectedRows: 1 }),
      [],
    ],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_INSERT_UNCONFIRMED/
  );
});

test("insertion outcome accessor never invoked", async () => {
  let invoked = false;

  const h = harness({
    insertResult: () => [{
      get affectedRows() {
        invoked = true;
        return 1;
      },
    }, []],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_INSERT_UNCONFIRMED/
  );

  assert.equal(invoked, false);
});

test("missing post-insert confirmation rejected", async () => {
  const h = harness({
    confirmResult: () => [[], []],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_CONFIRMATION_FAILED/
  );
});

test("unexpected post-insert status rejected", async () => {
  const h = harness({
    confirmResult: () => [
      [rowFor("processing")], [],
    ],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_CONFIRMATION_FAILED/
  );
});

test("existing queue state substitution rejected", async () => {
  const h = harness({
    rows: [rowFor("queued")],
    confirmResult: () => [
      [rowFor("sent")], [],
    ],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_QUEUE_CONFIRMATION_FAILED/
  );
});

for (const stage of [
  "recipient",
  "reconciliation",
  "inspect",
  "insert",
  "confirm",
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
      /CAMPAIGN_REPLY_QUEUE_AUTHORITY_LOST/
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
        /CAMPAIGN_REPLY_QUEUE_AUTHORITY_LOST/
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

test("identity inspection locks all unique message bindings", async () => {
  const h = harness();
  await h.run();

  const query = h.calls.find(
    c => c.stage === "inspect"
  ).query;

  for (const condition of [
    "BINARY incomingId",
    "BINARY mailboxKey",
    "BINARY agentId",
    "BINARY providerMessageId",
    "LIMIT 2",
    "FOR UPDATE",
  ]) {
    assert.ok(
      query.text.includes(condition),
      condition
    );
  }

  for (const value of [
    INCOMING,
    MAILBOX,
    "skipper",
    "incoming-message",
  ]) {
    assert.ok(query.values.includes(value));
  }
});

test("insertion is bound to exact authorized identity", async () => {
  const h = harness();
  await h.run();

  const query = h.calls.find(
    c => c.stage === "insert"
  ).query;

  assert.match(
    query.text,
    /INSERT INTO skipper_campaign_reply_queue/
  );

  assert.match(query.text, /'queued'/);
  assert.match(query.text, /FROM_UNIXTIME/);

  for (const value of [
    INCOMING,
    REQUEST,
    GENERATION,
    MAILBOX,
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
    /UPDATE skipper_|DELETE FROM|REPLACE INTO|ON DUPLICATE KEY UPDATE|contentEncrypted/i
  );
});
