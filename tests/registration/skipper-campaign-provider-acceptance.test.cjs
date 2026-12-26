const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const campaignRunId =
  "55555555-5555-4555-8555-555555555555";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const authorityGeneration =
  "11111111-1111-4111-8111-111111111111";

const registrationClaimId =
  "33333333-3333-4333-8333-333333333333";

const attemptId =
  "66666666-6666-4666-8666-666666666666";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const memberId = 7;
const adminUserId = 1;
const recipientEmail = "member@example.test";

const approvalId =
  "standing-" + registrationClaimId;

const subject = "Registration outreach";
const bodyText = "Approved registration message";
const purpose = "initial_outreach";

const reservationId =
  "skipper-" + crypto.createHash("sha256")
    .update(JSON.stringify([
      memberId,
      "initial"
    ]))
    .digest("hex");

const messageDigest =
  crypto.createHash("sha256")
    .update(JSON.stringify([
      "skipper-campaign-message-v1",
      recipientEmail,
      subject,
      bodyText,
      purpose
    ]), "utf8")
    .digest("hex");

const authority = Object.freeze({
  campaignRunId,
  campaignRequestId,
  authorityGeneration,
  registrationClaimId,
  adminUserId,
  approvalId,
  memberId,
  recipientEmail
});

const attempt = Object.freeze({
  reservationId,
  attemptId,
  campaignRunId,
  campaignRequestId,
  authorityGeneration,
  registrationClaimId,
  memberId,
  messageDigest,
  journalVersion: 1,
  campaignMetadataVersion: 2,
  status: "intent_recorded",
  commitConfirmed: true,
  transmissionAuthorized: false,
  automaticRetryAllowed: false
});

const provider = Object.freeze({
  id: "gmail-message-123",
  threadId: "gmail-thread-456"
});

const pendingMetadata = Object.freeze({
  approvalId,
  purpose,
  authorizationMode: "campaign_registration",
  registrationClaimId,
  authorizedBy: adminUserId,
  campaignRequestId,
  authorityGeneration,
  campaignRunId,
  campaignMetadataVersion: 2,
  reconciliationRequired: true
});

const persisted = Object.freeze({
  reservationId,
  attemptId,
  campaignRunId,
  campaignRequestId,
  authorityGeneration,
  registrationClaimId,
  approvalId,
  memberId,
  authorizedBy: adminUserId,
  messageDigest,
  journalVersion: 1,
  campaignMetadataVersion: 2,

  attemptStatus: "intent_recorded",
  recordedAt: "2026-12-26 10:00:00.123456",
  providerAcceptedAt: null,
  providerMessageId: null,
  providerThreadId: null,

  queueStatus: "processing",
  claimedAt: "2026-12-26 09:59:00",
  completedAt: null,

  recipientEmail,

  notificationId: reservationId,
  notificationUserId: memberId,
  notificationRecipient: recipientEmail,
  notificationType: "SKIPPER_OUTREACH",
  notificationStatus: "PENDING",
  notificationSentAt: null,

  reservationSubject: subject,
  reservationBody: bodyText,
  reservationMetadata: JSON.stringify(
    pendingMetadata
  )
});

const fence = Object.freeze({
  runId: campaignRunId,
  stage: "registration_outreach",
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  transmissionAuthorized: false,
  recoveryAuthorized: false,
  ownershipReleaseAllowed: false,
  commitConfirmed: false
});

const heldState = Object.freeze({
  attemptStatus: "intent_recorded",
  notificationStatus: "PENDING",
  queueStatus: "processing"
});

const completedState = Object.freeze({
  attemptStatus: "provider_accepted",
  notificationStatus: "SENT",
  queueStatus: "sent"
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-provider-acceptance.ts"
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
  const events = [];
  const signals = [];
  const state = { ...heldState };

  const deps = {
    "server-only": {},

    "node:crypto": crypto,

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

    "./skipper-campaign-active-transmission-authority": {
      normalizeSkipperCampaignActiveTransmissionAuthority:
        value => {
          if (
            !value ||
            typeof value !== "object" ||
            Array.isArray(value)
          ) return null;

          for (
            const [key, expected] of
              Object.entries(authority)
          ) {
            if (value[key] !== expected) {
              return null;
            }
          }

          return Object.freeze({
            ...authority
          });
        }
    },

    "./skipper-campaign-execution-fence": {
      inspectLockedSkipperCampaignExecutionFence:
        async (transaction, runId, signal) => {
          events.push("fence");
          signals.push(signal);

          assert.equal(runId, campaignRunId);
          assert.equal(
            typeof transaction.execute,
            "function"
          );

          if (options.fenceError) {
            throw options.fenceError;
          }

          options.afterFence?.();

          return Object.hasOwn(options, "fence")
            ? options.fence
            : fence;
        }
    },

    "./skipper-commercial-db": {
      withSkipperCommercialDb:
        async (fn, signal) => {
          events.push("connect");
          signals.push(signal);

          if (options.connectionError) {
            throw options.connectionError;
          }

          return fn({
            transaction: async callback => {
              events.push("begin");

              const staged = { ...state };

              let transactionQueryIndex = 0;

              const execute = async query => {
                const index = transactionQueryIndex++;

                calls.push(query);

                const names = [
                  "inspect",
                  "journal",
                  "notification",
                  "queue"
                ];

                events.push(names[index]);

                if (options.errorAt === index) {
                  throw new Error(
                    "Simulated storage failure"
                  );
                }

                if (index === 0) {
                  const rows = Object.hasOwn(
                    options, "rows"
                  )
                    ? options.rows
                    : state.attemptStatus === "intent_recorded"
                      ? [persisted]
                      : [];

                  options.afterQuery?.(index);

                  return [rows];
                }

                if (index === 1) {
                  staged.attemptStatus =
                    "provider_accepted";
                } else if (index === 2) {
                  staged.notificationStatus =
                    "SENT";
                } else if (index === 3) {
                  staged.queueStatus = "sent";
                } else {
                  throw new Error(
                    "Unexpected additional query"
                  );
                }

                options.afterQuery?.(index);

                return [
                  options.responseAt?.index === index
                    ? options.responseAt.value
                    : { affectedRows: 1 }
                ];
              };

              let result;

              try {
                result = await callback({
                  execute
                });
              } catch (error) {
                events.push("rollback");
                throw error;
              }

              if (
                options.commitFailure === "before"
              ) {
                events.push("commit-unconfirmed");

                throw new Error(
                  "Commit outcome unconfirmed"
                );
              }

              Object.assign(state, staged);
              events.push("commit");

              if (
                options.commitFailure === "after"
              ) {
                throw new Error(
                  "Commit outcome unconfirmed"
                );
              }

              options.afterCommit?.();

              return result;
            }
          });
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
    events,
    signals,
    state,

    run(
      reviewed = authority,
      receipt = attempt,
      response = provider,
      signal
    ) {
      return module.exports
        .accountSkipperCampaignProviderAcceptance(
          reviewed,
          receipt,
          response,
          signal
        );
    }
  };
}

test("acceptance commits all three records together", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);

  for (const field of [
    "reservationId",
    "attemptId",
    "campaignRunId",
    "campaignRequestId",
    "authorityGeneration",
    "registrationClaimId",
    "memberId",
    "messageDigest",
    "journalVersion",
    "campaignMetadataVersion"
  ]) {
    assert.equal(result[field], attempt[field]);
  }

  assert.equal(result.providerMessageId, provider.id);
  assert.equal(result.providerThreadId, provider.threadId);

  assert.equal(result.attemptStatus, "provider_accepted");
  assert.equal(result.notificationStatus, "SENT");
  assert.equal(result.queueStatus, "sent");

  assert.equal(result.commitConfirmed, true);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.ownershipReleaseAllowed, false);

  assert.deepEqual(f.state, completedState);

  assert.deepEqual(f.events, [
    "connect",
    "begin",
    "fence",
    "inspect",
    "journal",
    "notification",
    "queue",
    "commit"
  ]);

  assert.equal(f.calls.length, 4);
});

test("invalid authority performs no database access", async () => {
  const f = fixture();

  assert.equal(await f.run(null), null);
  assert.equal(f.events.length, 0);
});

for (const value of [
  null, false, true, 123, "", [], {}
]) {
  test(
    "malformed attempt: " + String(value),
    async () => {
      const f = fixture();

      assert.equal(
        await f.run(authority, value),
        null
      );

      assert.equal(f.events.length, 0);
    }
  );
}

for (const field of Object.keys(attempt)) {
  test(
    "missing attempt field: " + field,
    async () => {
      const f = fixture();
      const value = { ...attempt };

      delete value[field];

      assert.equal(
        await f.run(authority, value),
        null
      );

      assert.equal(f.events.length, 0);
    }
  );
}

const invalidAttempts = [
  { reservationId: "invalid" },
  { reservationId: "skipper-" + "a".repeat(64) },
  { attemptId: null },
  { attemptId: "invalid" },
  { attemptId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" },
  { attemptId: campaignRunId },
  { attemptId: campaignRequestId },
  { attemptId: authorityGeneration },
  { attemptId: registrationClaimId },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { memberId: 8 },
  { memberId: "7" },
  { messageDigest: null },
  { messageDigest: "A".repeat(64) },
  { messageDigest: "a".repeat(63) },
  { messageDigest: "a".repeat(65) },
  { journalVersion: 2 },
  { journalVersion: "1" },
  { campaignMetadataVersion: 1 },
  { campaignMetadataVersion: "2" },
  { status: "provider_accepted" },
  { status: "review" },
  { commitConfirmed: false },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true }
];

for (const patch of invalidAttempts) {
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

      assert.equal(f.events.length, 0);
    }
  );
}

test("unexpected attempt fields are rejected", async () => {
  const f = fixture();

  assert.equal(
    await f.run(
      authority,
      { ...attempt, unexpected: true }
    ),
    null
  );

  assert.equal(f.events.length, 0);
});

test("attempt accessor is not invoked", async () => {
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
  assert.equal(f.events.length, 0);
});

test("symbol attempt properties are rejected", async () => {
  const f = fixture();

  const value = {
    ...attempt,
    [Symbol("extra")]: true
  };

  assert.equal(
    await f.run(authority, value),
    null
  );

  assert.equal(f.events.length, 0);
});

for (const value of [
  null,
  false,
  123,
  "",
  [],
  {},
  { id: provider.id },
  { threadId: provider.threadId },
  { ...provider, unexpected: true },
  { ...provider, id: null },
  { ...provider, id: "" },
  { ...provider, id: "bad id" },
  { ...provider, id: "a".repeat(192) },
  { ...provider, id: "bad/id" },
  { ...provider, threadId: null },
  { ...provider, threadId: "" },
  { ...provider, threadId: "bad thread" },
  { ...provider, threadId: "a".repeat(192) }
]) {
  test(
    "reject malformed provider evidence: " +
      JSON.stringify(value),
    async () => {
      const f = fixture();

      assert.equal(
        await f.run(authority, attempt, value),
        null
      );

      assert.equal(f.events.length, 0);
    }
  );
}

test("provider accessor is not invoked", async () => {
  const f = fixture();

  let invoked = false;

  const response = {
    threadId: provider.threadId
  };

  Object.defineProperty(response, "id", {
    enumerable: true,

    get() {
      invoked = true;
      return provider.id;
    }
  });

  assert.equal(
    await f.run(
      authority,
      attempt,
      response
    ),
    null
  );

  assert.equal(invoked, false);
});

for (const value of [
  null,
  undefined,
  { ...fence, runId: otherId },
  { ...fence, stage: "incoming_replies" },
  { ...fence, ownershipVerified: false },
  { ...fence, schedulerLockedInTransaction: false },
  { ...fence, transmissionAuthorized: true },
  { ...fence, recoveryAuthorized: true },
  { ...fence, ownershipReleaseAllowed: true },
  { ...fence, commitConfirmed: true }
]) {
  test(
    "invalid fence blocks accounting: " +
      JSON.stringify(value),
    async () => {
      const f = fixture({ fence: value });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ACCEPTANCE_FENCE_UNAVAILABLE/
      );

      assert.equal(f.calls.length, 0);
      assert.deepEqual(f.state, heldState);
      assert.ok(f.events.includes("rollback"));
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
  test(
    "reject invalid persisted row shape",
    async () => {
      const f = fixture({ rows });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ACCEPTANCE_EVIDENCE_/
      );

      assert.equal(f.calls.length, 1);
      assert.deepEqual(f.state, heldState);
    }
  );
}

const invalidRows = [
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
  { providerMessageId: provider.id },
  { providerThreadId: provider.threadId },
  { queueStatus: "sent" },
  { queueStatus: "review" },
  { claimedAt: null },
  { completedAt: "already completed" },
  { recipientEmail: "other@example.test" },
  { notificationId: "invalid" },
  { notificationUserId: 8 },
  { notificationRecipient: "other@example.test" },
  { notificationType: "OTHER" },
  { notificationStatus: "SENT" },
  { notificationStatus: "FAILED" },
  { notificationSentAt: "already sent" },
  { reservationSubject: null },
  { reservationSubject: "" },
  { reservationBody: null },
  { reservationBody: "" },
  { reservationMetadata: null },
  { reservationMetadata: "x".repeat(8193) }
];

for (const patch of invalidRows) {
  test(
    "reject persisted substitution: " +
      JSON.stringify(patch).slice(0, 150),
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          ...patch
        }]
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ACCEPTANCE_EVIDENCE_MISMATCH/
      );

      assert.equal(f.calls.length, 1);
      assert.deepEqual(f.state, heldState);
    }
  );
}

test("canonical database integer strings are accepted", async () => {
  const f = fixture({
    rows: [{
      ...persisted,
      memberId: "7",
      authorizedBy: "1",
      journalVersion: "1",
      campaignMetadataVersion: "2",
      notificationUserId: "7"
    }]
  });

  assert.ok(await f.run());

  assert.deepEqual(f.state, completedState);
});

for (const patch of [
  { reservationSubject: "Substituted subject" },
  { reservationBody: "Substituted body" }
]) {
  test(
    "message digest rejects altered content: " +
      Object.keys(patch)[0],
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          ...patch
        }]
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ACCEPTANCE_MESSAGE_DIGEST_MISMATCH/
      );

      assert.equal(f.calls.length, 1);
      assert.deepEqual(f.state, heldState);
    }
  );
}

for (const value of [
  "{invalid",
  "null",
  "false",
  "[]",
  "{}",
  JSON.stringify({
    ...pendingMetadata,
    unexpected: true
  })
]) {
  test("invalid pending metadata blocks mutations", async () => {
    const f = fixture({
      rows: [{
        ...persisted,
        reservationMetadata: value
      }]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_ACCEPTANCE_METADATA_INVALID/
    );

    assert.equal(f.calls.length, 1);
    assert.deepEqual(f.state, heldState);
  });
}

for (const patch of [
  { approvalId: "standing-" + otherId },
  { purpose: "follow_up" },
  { authorizationMode: "individual_approval" },
  { registrationClaimId: otherId },
  { authorizedBy: "1" },
  { authorizedBy: 2 },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { campaignRunId: otherId },
  { campaignMetadataVersion: 1 },
  { campaignMetadataVersion: "2" },
  { reconciliationRequired: false },
  { reconciliationRequired: "true" }
]) {
  test(
    "pending metadata substitution: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          reservationMetadata: JSON.stringify({
            ...pendingMetadata,
            ...patch
          })
        }]
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ACCEPTANCE_METADATA_MISMATCH/
      );

      assert.equal(f.calls.length, 1);
      assert.deepEqual(f.state, heldState);
    }
  );
}

for (const index of [1, 2, 3]) {
  for (const value of [
    undefined,
    null,
    {},
    { affectedRows: 0 },
    { affectedRows: 2 },
    { affectedRows: -1 },
    { affectedRows: "1" },
    { affectedRows: true },
    { affectedRows: 1.5 },
    { affectedRows: NaN }
  ]) {
    test(
      "ambiguous mutation rolls back: " +
        index + " " + JSON.stringify(value),
      async () => {
        const f = fixture({
          responseAt: {
            index,
            value
          }
        });

        await assert.rejects(
          () => f.run(),
          /CAMPAIGN_ACCEPTANCE_.*_UNCONFIRMED/
        );

        assert.equal(f.calls.length, index + 1);
        assert.deepEqual(f.state, heldState);

        assert.ok(f.events.includes("rollback"));
        assert.ok(!f.events.includes("commit"));
      }
    );
  }
}

for (const index of [0, 1, 2, 3]) {
  test(
    "storage failure rolls back without retry: " +
      index,
    async () => {
      const f = fixture({
        errorAt: index
      });

      await assert.rejects(
        () => f.run(),
        /Simulated storage failure/
      );

      assert.equal(f.calls.length, index + 1);
      assert.deepEqual(f.state, heldState);
      assert.ok(f.events.includes("rollback"));
    }
  );
}

test("scheduler failure performs no mutation", async () => {
  const f = fixture({
    fenceError: new Error(
      "Scheduler unavailable"
    )
  });

  await assert.rejects(
    () => f.run(),
    /Scheduler unavailable/
  );

  assert.deepEqual(f.state, heldState);
  assert.equal(f.calls.length, 0);
});

test("connection failure performs no mutation", async () => {
  const f = fixture({
    connectionError: new Error(
      "Connection unavailable"
    )
  });

  await assert.rejects(
    () => f.run(),
    /Connection unavailable/
  );

  assert.deepEqual(f.state, heldState);
  assert.equal(f.calls.length, 0);
});

for (const commitFailure of [
  "before",
  "after"
]) {
  test(
    "uncertain commit returns no receipt: " +
      commitFailure,
    async () => {
      const f = fixture({
        commitFailure
      });

      await assert.rejects(
        () => f.run(),
        /Commit outcome unconfirmed/
      );

      assert.equal(f.calls.length, 4);

      assert.deepEqual(
        f.state,
        commitFailure === "after"
          ? completedState
          : heldState
      );

      assert.equal(
        f.events.filter(
          event => event === "begin"
        ).length,
        1
      );
    }
  );
}

test("completed attempt cannot be accounted twice", async () => {
  const f = fixture();

  assert.ok(await f.run());

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_ACCEPTANCE_EVIDENCE_UNAVAILABLE/
  );

  assert.deepEqual(f.state, completedState);
  assert.equal(f.calls.length, 5);
});

test("pre-cancellation performs no storage access", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(
      authority,
      attempt,
      provider,
      controller.signal
    )
  );

  assert.equal(f.events.length, 0);
});

test("cancellation during fence prevents inspection", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterFence() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(
      authority,
      attempt,
      provider,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.state, heldState);
});

for (const index of [0, 1, 2, 3]) {
  test(
    "cancellation rolls back transaction: " +
      index,
    async () => {
      const controller = new AbortController();

      const f = fixture({
        afterQuery(current) {
          if (current === index) {
            controller.abort();
          }
        }
      });

      await assert.rejects(() =>
        f.run(
          authority,
          attempt,
          provider,
          controller.signal
        )
      );

      assert.equal(f.calls.length, index + 1);
      assert.deepEqual(f.state, heldState);
      assert.ok(f.events.includes("rollback"));
    }
  );
}

test("cancellation after commit returns no receipt", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterCommit() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(
      authority,
      attempt,
      provider,
      controller.signal
    )
  );

  assert.deepEqual(f.state, completedState);
  assert.equal(f.calls.length, 4);
});

test("cancellation reaches connection and fence", async () => {
  const controller = new AbortController();

  const f = fixture();

  assert.ok(await f.run(
    authority,
    attempt,
    provider,
    controller.signal
  ));

  assert.deepEqual(f.signals, [
    controller.signal,
    controller.signal
  ]);
});

test("caller mutation cannot substitute reviewed evidence", async () => {
  const mutableAuthority = { ...authority };
  const mutableAttempt = { ...attempt };
  const mutableProvider = { ...provider };

  const f = fixture({
    afterFence() {
      mutableAuthority.memberId = 99;
      mutableAttempt.attemptId = otherId;
      mutableAttempt.messageDigest = "a".repeat(64);
      mutableProvider.id = "substituted-message";
    }
  });

  const result = await f.run(
    mutableAuthority,
    mutableAttempt,
    mutableProvider
  );

  assert.ok(result);

  assert.equal(result.memberId, memberId);
  assert.equal(result.attemptId, attemptId);
  assert.equal(result.messageDigest, messageDigest);
  assert.equal(result.providerMessageId, provider.id);
});

test("acceptance inspection locks exact unresolved attempt", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[0];

  for (const value of [
    reservationId,
    attemptId,
    campaignRunId,
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    approvalId,
    memberId,
    adminUserId,
    messageDigest,
    recipientEmail,
    provider.id
  ]) {
    assert.ok(query.values.includes(value));
  }

  assert.match(
    query.text,
    /j\.status = 'intent_recorded'/
  );

  assert.match(
    query.text,
    /q\.status = 'processing'/
  );

  assert.match(
    query.text,
    /e\.status = 'PENDING'/
  );

  assert.match(
    query.text,
    /previous\.providerMessageId/
  );

  assert.match(
    query.text,
    /LIMIT 2\s+FOR UPDATE/
  );
});

test("journal mutation binds provider acceptance", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[1];

  assert.match(
    query.text,
    /SET status = 'provider_accepted'/
  );

  assert.match(
    query.text,
    /providerAcceptedAt = UTC_TIMESTAMP\(6\)/
  );

  assert.match(
    query.text,
    /status = 'intent_recorded'/
  );

  assert.match(
    query.text,
    /providerAcceptedAt IS NULL/
  );

  for (const value of [
    reservationId,
    attemptId,
    messageDigest,
    provider.id,
    provider.threadId
  ]) {
    assert.ok(query.values.includes(value));
  }
});

test("completed metadata binds attempt, digest and provider IDs", async () => {
  const f = fixture();

  await f.run();

  const completedMetadata = JSON.parse(
    f.calls[2].values[0]
  );

  assert.deepEqual(
    completedMetadata,
    {
      ...pendingMetadata,
      transmissionAttemptId: attemptId,
      messageDigest,
      gmailMessageId: provider.id,
      gmailThreadId: provider.threadId,
      reconciliationRequired: false
    }
  );

  assert.ok(
    f.calls[3].values.includes(
      f.calls[2].values[0]
    )
  );
});

test("notification requires exact original pending message", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[2];

  assert.match(
    query.text,
    /UPDATE email_notifications e/
  );

  assert.match(
    query.text,
    /e\.status = 'PENDING'/
  );

  assert.match(
    query.text,
    /e\.sentAt IS NULL/
  );

  assert.match(
    query.text,
    /j\.status = 'provider_accepted'/
  );

  assert.ok(query.values.includes(subject));
  assert.ok(query.values.includes(bodyText));

  assert.ok(
    query.values.includes(
      JSON.stringify(pendingMetadata)
    )
  );
});

test("queue requires journal and notification agreement", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[3];

  assert.match(
    query.text,
    /SET q\.status = 'sent'/
  );

  assert.match(
    query.text,
    /j\.status = 'provider_accepted'/
  );

  assert.match(
    query.text,
    /e\.status = 'SENT'/
  );

  assert.match(
    query.text,
    /e\.sentAt >= q\.claimedAt/
  );

  assert.match(
    query.text,
    /e\.sentAt <= UTC_TIMESTAMP\(\)/
  );

  assert.match(
    query.text,
    /q\.completedAt IS NULL/
  );

  assert.match(
    query.text,
    /q\.claimedAt <= j\.recordedAt/
  );
});

test("notification and queue use matching acceptance timestamp", async () => {
  const f = fixture();

  await f.run();

  for (const query of [
    f.calls[2],
    f.calls[3]
  ]) {
    assert.match(
      query.text,
      /DATE_FORMAT\(\s*j\.providerAcceptedAt,\s*'%Y-%m-%d %H:%i:%s'/
    );
  }
});

test("accounting does not reauthorize transmission", () => {
  assert.doesNotMatch(
    source,
    /campaignRegistrationEnabled\(|getActiveSkipperCampaignAuthorization\(|revalidateSkipperCampaignAuthorization\(/
  );

  assert.doesNotMatch(
    source,
    /fetch\(|gmail\.googleapis\.com|messages\/send/
  );

  assert.doesNotMatch(
    source,
    /DELETE FROM|INSERT INTO|SET ownerId/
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
