const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { createHash } = require("node:crypto");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/skipper-campaign-reply-candidates.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  },
}).outputText;

const mailboxCompiled = ts.transpileModule(fs.readFileSync(
  path.resolve(__dirname, "../../src/lib/executive-agent/skipper-campaign-reply-mailbox.ts"),
  "utf8"
), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;

const FLAGS = [
  "SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_CANDIDATES_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_RECIPIENT_ENABLED",
  "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED",
];

const RUN =
  "11111111-1111-4111-8111-111111111111";

const REQUEST =
  "22222222-2222-4222-8222-222222222222";

const GENERATION =
  "33333333-3333-4333-8333-333333333333";

const MAILBOX_ADDRESS = "skipper@example.test";
const MAILBOX = createHash("sha256").update(MAILBOX_ADDRESS, "utf8").digest("hex");

const NOW = Math.floor(Date.now() / 1000);
const AUTHORIZED = NOW - 3600;
const EXPIRES = NOW + 3600;

const restricted = Object.freeze({
  recipientVerified: false,
  messageOwnershipVerified: false,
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

function deriveId(mailbox, message) {
  return createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-incoming-v1",
      mailbox,
      message,
    ]))
    .digest("hex");
}

function rowFor(index = 0) {
  const providerMessageId =
    "incoming-message-" + index;

  return {
    incomingId: deriveId(
      MAILBOX,
      providerMessageId
    ),
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 1,
    memberId: 101 + index,
    mailboxKey: MAILBOX,
    agentId: "skipper",
    providerMessageId,
    providerThreadId: "thread-" + index,
    providerAcceptedAtMs:
      AUTHORIZED * 1000 + 1000,
    receivedAtMs:
      AUTHORIZED * 1000 + 2000 + index,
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
  const mailboxConfig = {
    clientId: "synthetic-client",
    clientSecret: "synthetic-secret",
    agentId: "skipper",
    mailbox: MAILBOX_ADDRESS,
    redirectUri: "https://example.test/api/agent-plugins/oauth/google/callback",
    scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.compose"],
    ...options.mailboxConfig,
  };
  const mailboxModule = { exports: {} };
  new Function("require", "module", "exports", "process", mailboxCompiled)(
    id => {
      if (id === "server-only") return {};
      if (id === "node:crypto") return require(id);
      if (id === "./skipper-google-config") return { getSkipperGoogleConfig: () => mailboxConfig };
      if (id === "./skipper-correspondence-identity") return {
        normalizeCorrespondenceAddress: value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value.trim().toLowerCase() : null,
      };
      throw new Error("UNEXPECTED_MAILBOX_DEPENDENCY: " + id);
    }, mailboxModule, mailboxModule.exports, { env }
  );

  const scope = Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 1,
    authorizedAfter: AUTHORIZED,
    expiresAt: EXPIRES,
    stage: "incoming_replies",
    repliesEnabled: true,
    scopeVerified: true,
    schedulerLockedInTransaction: true,
    ...options.scope,
  });

  const receipt = Object.freeze({
    scope,
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 1,
    replyPermissionVerified: true,
    schedulerLockedInTransaction: true,
    ...restricted,
    ...options.receipt,
  });

  function boundary(stage) {
    options.onBoundary?.({
      stage,
      env,
      controller,
      mailboxConfig,
    });

    if (options.failAt === stage) {
      throw new Error("SIMULATED_FAILURE");
    }
  }

  const transaction = {
    async execute(query) {
      calls.push({
        stage: "selection",
        query,
      });

      boundary("selection");

      return options.result
        ? options.result()
        : [options.rows ?? [rowFor()], []];
    },
  };

  function restrictedRequire(id) {
    if (id === "server-only") return {};
    if (id === "./skipper-campaign-reply-mailbox") return mailboxModule.exports;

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
      id === "./skipper-incoming-message-ownership"
    ) {
      return {
        deriveSkipperCampaignIncomingId:
          deriveId,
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

          if (options.noScope) return null;

          return options.mutableScope
            ? { ...receipt }
            : receipt;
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

          const evidence = {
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
            ? evidence
            : Object.freeze(evidence);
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

    run(runId = RUN) {
      return mod.exports
        .inspectLockedSkipperCampaignReplyCandidates(
          transaction,
          runId,
          controller.signal
        );
    },
  };
}

test("valid candidate returns restricted immutable evidence", async () => {
  const h = harness();
  const result = await h.run();

  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.candidates), true);
  assert.equal(Object.isFrozen(result.candidates[0]), true);

  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.campaignRequestId, REQUEST);
  assert.equal(result.authorityGeneration, GENERATION);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.hasMore, false);
  assert.equal(result.mailboxKey, MAILBOX);
  assert.equal(result.agentId, "skipper");
  assert.equal(result.mailboxConfigurationBound, true);
  assert.equal(result.providerIdentityVerified, false);

  assert.equal(
    result.candidateSelectionVerified,
    true
  );

  assert.equal(
    result.schedulerLockedInTransaction,
    true
  );

  assert.equal(
    result.queuePreparationAuthorized,
    false
  );

  for (const field of Object.keys(restricted)) {
    assert.equal(result[field], false, field);
  }

  assert.deepEqual(
    h.calls.map(c => c.stage),
    ["scope", "reconciliation", "selection"]
  );

  const candidate = result.candidates[0];

  assert.equal(
    candidate.incomingId,
    rowFor().incomingId
  );

  assert.equal(candidate.memberId, 101);

  assert.equal(
    Object.hasOwn(candidate, "contentEncrypted"),
    false
  );
});

for (const count of [0, 1, 5, 10, 11]) {
  test("bounded page size: " + count, async () => {
    const h = harness({
      rows: Array.from(
        { length: count },
        (_, i) => rowFor(i)
      ),
    });

    const result = await h.run();

    assert.equal(
      result.candidates.length,
      Math.min(count, 10)
    );

    assert.equal(
      result.hasMore,
      count > 10
    );
  });
}

test("oversized database page rejected", async () => {
  const h = harness({
    rows: Array.from(
      { length: 12 },
      (_, i) => rowFor(i)
    ),
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CANDIDATES_RESULT_INVALID/
  );
});

test("lookahead candidate must also be valid", async () => {
  const rows = Array.from(
    { length: 11 },
    (_, i) => rowFor(i)
  );

  rows[10].memberId = -1;

  await assert.rejects(
    harness({ rows }).run(),
    /CAMPAIGN_REPLY_CANDIDATE_INVALID/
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

test("invalid scheduler identity denies", async () => {
  const h = harness();

  assert.equal(await h.run("invalid"), null);
  assert.equal(h.calls.length, 0);
});

test("missing reply scope denies", async () => {
  const h = harness({ noScope: true });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 1);
});

test("mutable reply scope rejected", async () => {
  await assert.rejects(
    harness({ mutableScope: true }).run(),
    /CAMPAIGN_REPLY_CANDIDATES_SCOPE_INVALID/
  );
});

for (const [field, value] of [
  ["campaignRunId", REQUEST],
  ["campaignRequestId", GENERATION],
  ["authorityGeneration", REQUEST],
  ["authorizedBy", 2],
  ["replyPermissionVerified", false],
  ["schedulerLockedInTransaction", false],
  ...Object.keys(restricted).map(
    field => [field, true]
  ),
]) {
  test("scope evidence rejected: " + field, async () => {
    const h = harness({
      receipt: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CANDIDATES_SCOPE_INVALID/
    );

    assert.equal(h.calls.length, 1);
  });
}

for (const [field, value] of [
  ["campaignRunId", REQUEST],
  ["stage", "incoming_sync"],
  ["repliesEnabled", false],
  ["scopeVerified", false],
  ["schedulerLockedInTransaction", false],
]) {
  test("underlying scope rejected: " + field, async () => {
    const h = harness({
      scope: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CANDIDATES_SCOPE_INVALID/
    );
  });
}

test("expired authorization rejected", async () => {
  const h = harness({
    scope: { expiresAt: NOW - 1 },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CANDIDATES_AUTHORITY_LOST/
  );
});

test("unresolved transmission prevents selection", async () => {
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
  test("reconciliation rejected: " + field, async () => {
    const h = harness({
      reconciliation: { [field]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CANDIDATES_RECONCILIATION_INVALID/
    );
  });
}

test("mutable reconciliation rejected", async () => {
  await assert.rejects(
    harness({
      mutableReconciliation: true,
    }).run(),
    /CAMPAIGN_REPLY_CANDIDATES_RECONCILIATION_INVALID/
  );
});

test("malformed database result rejected", async () => {
  await assert.rejects(
    harness({
      result: () => [null, []],
    }).run(),
    /CAMPAIGN_REPLY_CANDIDATES_RESULT_INVALID/
  );
});

for (const [field, value] of [
  ["incomingId", "invalid"],
  ["campaignRequestId", GENERATION],
  ["authorityGeneration", REQUEST],
  ["authorizedBy", 2],
  ["memberId", 0],
  ["memberId", -1],
  ["memberId", 1.5],
  ["memberId", Number.MAX_SAFE_INTEGER + 1],
  ["mailboxKey", "invalid"],
  ["agentId", ""],
  ["agentId", "invalid agent"],
  ["providerMessageId", ""],
  ["providerThreadId", "invalid thread"],
  ["receivedAtMs", NaN],
  ["providerAcceptedAtMs", NaN],
  ["providerAcceptedAtMs", AUTHORIZED * 1000 - 1],
  ["receivedAtMs", AUTHORIZED * 1000 + 1000],
  ["receivedAtMs", EXPIRES * 1000],
  ["receivedAtMs", Date.now() + 60000],
]) {
  test("invalid candidate: " + field + ":" + value, async () => {
    const h = harness({
      rows: [{
        ...rowFor(),
        [field]: value,
      }],
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_CANDIDATE_INVALID/
    );
  });
}

test("derived incoming identity mismatch rejected", async () => {
  const h = harness({
    rows: [{
      ...rowFor(),
      incomingId: "c".repeat(64),
    }],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CANDIDATE_IDENTITY_MISMATCH/
  );
});

test("inherited candidate fields rejected", async () => {
  const h = harness({
    rows: [Object.create(rowFor())],
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_CANDIDATE_INVALID/
  );
});

test("candidate accessor never invoked", async () => {
  let invoked = false;
  const row = rowFor();

  Object.defineProperty(row, "memberId", {
    get() {
      invoked = true;
      return 101;
    },
  });

  await assert.rejects(
    harness({ rows: [row] }).run(),
    /CAMPAIGN_REPLY_CANDIDATE_INVALID/
  );

  assert.equal(invoked, false);
});

test("canonical database integer strings accepted", async () => {
  const row = rowFor();

  for (const field of [
    "memberId",
    "authorizedBy",
    "receivedAtMs",
    "providerAcceptedAtMs",
  ]) {
    row[field] = String(row[field]);
  }

  const result = await harness({
    rows: [row],
  }).run();

  assert.equal(result.candidates[0].memberId, 101);
});

test("descending receipt order rejected", async () => {
  await assert.rejects(
    harness({
      rows: [rowFor(1), rowFor(0)],
    }).run(),
    /CAMPAIGN_REPLY_CANDIDATE_ORDER_INVALID/
  );
});

test("equal receipt times use deterministic identity order", async () => {
  const rows = [rowFor(0), rowFor(1)];

  rows[1].receivedAtMs =
    rows[0].receivedAtMs;

  rows.sort((a, b) =>
    a.incomingId < b.incomingId ? -1 : 1
  );

  const result = await harness({
    rows,
  }).run();

  assert.equal(result.candidates.length, 2);

  await assert.rejects(
    harness({
      rows: [...rows].reverse(),
    }).run(),
    /CAMPAIGN_REPLY_CANDIDATE_ORDER_INVALID/
  );
});

test("duplicate incoming candidate rejected", async () => {
  const row = rowFor();

  await assert.rejects(
    harness({
      rows: [
        row,
        {
          ...row,
          receivedAtMs: row.receivedAtMs + 1,
        },
      ],
    }).run(),
    /CAMPAIGN_REPLY_CANDIDATE_DUPLICATE/
  );
});

test("foreign mailbox rejected even with valid derived identity", async () => {
  const first = rowFor();
  const second = {
    ...first,
    mailboxKey: "c".repeat(64),
    receivedAtMs: first.receivedAtMs + 1,
  };

  second.incomingId = deriveId(
    second.mailboxKey,
    second.providerMessageId
  );

  await assert.rejects(
    harness({
      rows: [first, second],
    }).run(),
    /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
  );
});

for (const stage of [
  "scope",
  "reconciliation",
  "selection",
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
      /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
    );
  });

  test("failure propagates without retry: " + stage, async () => {
    const h = harness({
      failAt: stage,
    });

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
        flag === "SKIPPER_CAMPAIGN_REPLY_MAILBOX_ENABLED"
          ? /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/
          : /CAMPAIGN_REPLY_CANDIDATES_AUTHORITY_LOST/
      );
    });
  }
}

test("pre-cancelled selection performs no work", async () => {
  const h = harness();

  h.controller.abort();

  await assert.rejects(
    h.run(),
    { name: "AbortError" }
  );

  assert.equal(h.calls.length, 0);
});

test("selection SQL preserves campaign and time boundaries", async () => {
  const h = harness();
  await h.run();

  const query = h.calls.find(
    c => c.stage === "selection"
  ).query;

  for (const condition of [
    "BINARY i.campaignRequestId",
    "BINARY i.authorityGeneration",
    "BINARY i.mailboxKey",
    "BINARY i.agentId",
    "i.authorizedBy",
    "i.encryptionBindingVersion = 1",
    "i.contentVersion = 1",
    "i.senderAddressMatched = 1",
    "i.cryptographicAuthenticationVerified = 0",
    "i.untrustedContent = 1",
    "i.originalProviderMessageId",
    "i.receivedAtMs > i.providerAcceptedAtMs",
    "FROM_UNIXTIME",
    "FOR UPDATE",
  ]) {
    assert.ok(
      query.text.includes(condition),
      condition
    );
  }

  for (const value of [
    REQUEST,
    GENERATION,
    1,
    AUTHORIZED * 1000,
    MAILBOX,
    "skipper",
    EXPIRES * 1000,
    EXPIRES,
  ]) {
    assert.ok(
      query.values.includes(value),
      String(value)
    );
  }
});

test("selection SQL excludes completed and actively claimed work", async () => {
  const h = harness();
  await h.run();

  const query = h.calls.find(
    c => c.stage === "selection"
  ).query;

  for (const condition of [
    "q.status <> 'queued'",
    "q.claimId IS NOT NULL",
    "q.executionRunId IS NOT NULL",
    "q.claimedAt IS NOT NULL",
    "q.completedAt IS NOT NULL",
    "active.memberId = i.memberId",
    "'processing', 'review'",
    "ORDER BY i.receivedAtMs ASC, i.id ASC",
    "LIMIT 11",
  ]) {
    assert.ok(
      query.text.includes(condition),
      condition
    );
  }

  assert.doesNotMatch(
    query.text,
    /INSERT INTO|UPDATE skipper_|DELETE FROM|REPLACE INTO|contentEncrypted/i
  );
});

test("foreign agent rejected", async () => {
  await assert.rejects(harness({ rows: [{ ...rowFor(), agentId: "other-agent" }] }).run(),
    /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/);
});

for (const stage of ["scope", "reconciliation", "selection"]) {
  for (const [field, value] of [
    ["clientId", "other-client"], ["clientSecret", "other-secret"],
    ["agentId", "other-agent"], ["mailbox", "other@example.test"],
    ["redirectUri", "https://other.example.test/callback"], ["scopes", []],
  ]) {
    test("mailbox configuration substitution: " + stage + " " + field, async () => {
      await assert.rejects(harness({
        onBoundary(context) {
          if (context.stage === stage) context.mailboxConfig[field] = value;
        },
      }).run(), /CAMPAIGN_REPLY_MAILBOX_UNCONFIRMED/);
    });
  }
}

test("suppressed or missing preferences cannot consume the bounded candidate page",async()=>{
  const h=harness();
  await h.run();
  const query=h.calls.find(c=>c.stage==="selection").query.text;
  for(const condition of [
    "FROM skipper_campaign_recipients r",
    "INNER JOIN skipper_correspondence_preferences p",
    "p.memberId = r.memberId",
    "BINARY p.recipientEmail = BINARY r.recipientEmail",
    "BINARY r.requestId = BINARY i.campaignRequestId",
    "r.memberId = i.memberId",
    "p.suppressedAt IS NULL",
    "p.consentRecordedAt IS NOT NULL",
  ])assert.ok(query.indexOf(condition)>=0&&query.indexOf(condition)<query.indexOf("LIMIT 11"),condition);
});
