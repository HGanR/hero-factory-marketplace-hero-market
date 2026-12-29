const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const generation =
  "11111111-1111-4111-8111-111111111111";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const email = "member@example.test";

const runId =
  "33333333-3333-4333-8333-333333333333";

const validFence = Object.freeze({
  runId,
  stage: "registration_outreach",
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  transmissionAuthorized: false,
  recoveryAuthorized: false,
  ownershipReleaseAllowed: false,
  commitConfirmed: false
});

const grant = Object.freeze({
  campaignRequestId,
  authorityGeneration: generation,
  authorizedBy: 1,
  authorizedAfter: 200,
  enrolledAfter: 100,
  effectiveAfter: 200,
  mode: "autonomous"
});

const flags = [
  "SKIPPER_REGISTRATION_WORKER_ENABLED",
  "SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED",
  "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
  "SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED",
  "SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED",
  "SKIPPER_OUTREACH_SEND_ENABLED",
  "SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED"
];

function fixture(options = {}) {
  const calls = [];
  const authorizationCalls = [];
  const fenceCalls = [];
  const transactionEvents = [];

  const env = {
    ...Object.fromEntries(
      flags.map(flag => [flag, "true"])
    ),
    ADMIN_USERNAME: "executive-test",
    ...options.env
  };

  const deps = {
    "server-only": {},
    "node:crypto": require("node:crypto"),

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
    },

    "./skipper-commercial-db": {
      withSkipperCommercialDb: async fn =>
        fn({
          async transaction(callback) {
            transactionEvents.push("begin");

            const transaction = {
              async execute(query) {
                transactionEvents.push("mutation");
                calls.push(query);

                if (options.error) throw options.error;

                if (options.afterQuery) {
                  options.afterQuery();
                }

                if (options.afterMutation) {
                  options.afterMutation(env);
                }

                if (options.execute) {
                  return options.execute(query);
                }

                return [
                  Object.hasOwn(options, "result")
                    ? options.result
                    : { affectedRows: 1 }
                ];
              }
            };

            let result;

            try {
              result = await callback(transaction);
            } catch (error) {
              transactionEvents.push("rollback");
              throw error;
            }

            transactionEvents.push("commit_attempt");

            if (options.commitError) {
              transactionEvents.push("commit_unconfirmed");
              throw options.commitError;
            }

            transactionEvents.push("commit");
            return result;
          }
        })
    },

    "./skipper-campaign-execution-fence": {
      async inspectLockedSkipperCampaignExecutionFence(
        transaction,
        executionId,
        signal
      ) {
        transactionEvents.push("fence");

        fenceCalls.push({
          transaction,
          executionId,
          signal
        });

        if (options.fenceError) {
          throw options.fenceError;
        }

        if (options.afterFence) {
          options.afterFence(env);
        }

        return Object.hasOwn(options, "fence")
          ? options.fence
          : validFence;
      }
    },

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    },

    "./skipper-campaign-authorization": {
      getActiveSkipperCampaignAuthorization:
        async (...args) => {
          authorizationCalls.push(args);

          if (options.afterAuthorization) {
            options.afterAuthorization(env);
          }

          return Object.hasOwn(options, "grant")
            ? options.grant
            : grant;
        }
    },

    "@/lib/marketplace/skipper-email-verification-store": {
      SKIPPER_EMAIL_CONSENT_VERSION:
        "skipper-email-consent-v1"
    }
  };

  const source = fs.readFileSync(
    path.join(
      __dirname,
      "../../src/lib/executive-agent/",
      "skipper-campaign-registration-claim.ts"
    ),
    "utf8"
  );

  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    process: { env },
    require(id) {
      if (!(id in deps)) {
        throw new Error("Unexpected dependency: " + id);
      }
      return deps[id];
    }
  });

  return {
    calls,
    authorizationCalls,
    fenceCalls,
    transactionEvents,
    api: module.exports,

    run(
      requestId = campaignRequestId,
      memberId = 7,
      recipient = email,
      signal
    ) {
      return module.exports
        .claimSkipperCampaignRegistration(
          Object.hasOwn(options, "runId")
            ? options.runId
            : runId,
          requestId,
          memberId,
          recipient,
          Object.hasOwn(options, "expectedGeneration")
            ? options.expectedGeneration
            : generation,
          Object.hasOwn(options, "expectedAuthorizedBy")
            ? options.expectedAuthorizedBy
            : 1,
          signal
        );
    }
  };
}

test("valid campaign claims existing verified enrollment", async () => {
  const f = fixture();
  const result = await f.run();

  assert.ok(result);
  assert.equal(result.campaignRequestId, campaignRequestId);
  assert.equal(result.authorityGeneration, generation);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.memberId, 7);
  assert.equal(result.recipientEmail, email);
  assert.equal(Object.isFrozen(result), true);

  assert.match(
    result.claimId,
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
  );

  assert.equal(f.calls.length, 1);
  assert.equal(f.authorizationCalls.length, 1);

  assert.ok(f.calls[0].values.includes(result.claimId));
  assert.ok(f.calls[0].values.includes(generation));
  assert.ok(f.calls[0].values.includes(campaignRequestId));
});

for (const flag of flags) {
  test("disabled " + flag + " prevents claims", async () => {
    const f = fixture({ env: { [flag]: "false" } });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 0);
    assert.equal(f.authorizationCalls.length, 0);
  });
}

test("campaign execution requires explicit true flag", async () => {
  for (const value of [undefined, "", "TRUE", "1"]) {
    const f = fixture({
      env: {
        SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED: value
      }
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 0);
  }
});

test("disabled execution after authorization prevents claim", async () => {
  const f = fixture({
    afterAuthorization(env) {
      env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED =
        "false";
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("missing executive identity prevents claim", async () => {
  const f = fixture({ env: { ADMIN_USERNAME: "" } });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("invalid campaign identity prevents claim", async () => {
  const f = fixture();

  for (const value of [null, "", 123, "invalid"]) {
    assert.equal(await f.run(value), null);
  }

  assert.equal(f.calls.length, 0);
  assert.equal(f.authorizationCalls.length, 0);
});

test("invalid member identity prevents claim", async () => {
  const f = fixture();

  for (const value of [
    0, -1, 1.5, NaN, Infinity,
    Number.MAX_SAFE_INTEGER + 1
  ]) {
    assert.equal(
      await f.run(campaignRequestId, value),
      null
    );
  }

  assert.equal(f.calls.length, 0);
});

test("noncanonical recipient prevents claim", async () => {
  const f = fixture();

  for (const value of [
    null, 123,
    "Member@example.test",
    " member@example.test",
    email + "\n",
    "a".repeat(255)
  ]) {
    assert.equal(
      await f.run(campaignRequestId, 7, value),
      null
    );
  }

  assert.equal(f.calls.length, 0);
});

test("missing campaign authorization prevents mutation", async () => {
  const f = fixture({ grant: null });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("substituted campaign identity prevents mutation", async () => {
  const f = fixture({
    grant: { ...grant, campaignRequestId: generation }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("invalid generation prevents mutation", async () => {
  for (const value of [
    undefined, null, "", "invalid", campaignRequestId
  ]) {
    const f = fixture({
      grant: { ...grant, authorityGeneration: value }
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 0);
  }
});

test("invalid executive owner prevents mutation", async () => {
  for (const value of [
    null, true, "1", 0, -1, 1.5, 2147483648
  ]) {
    const f = fixture({
      grant: { ...grant, authorizedBy: value }
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 0);
  }
});

test("zero affected rows never grants claim ownership", async () => {
  const f = fixture({ result: { affectedRows: 0 } });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("simulated competing workers produce only one claim", async () => {
  let available = true;

  const execute = async () => {
    if (!available) return [{ affectedRows: 0 }];

    available = false;

    return [{ affectedRows: 1 }];
  };

  const a = fixture({ execute });
  const b = fixture({ execute });

  const results = await Promise.all([
    a.run(),
    b.run()
  ]);

  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(results.filter(x => x === null).length, 1);
});

for (const value of [
  undefined, null, true, false, "1",
  -1, 2, 1.5, NaN, Infinity
]) {
  test(
    "unconfirmed mutation outcome: " + String(value),
    async () => {
      const f = fixture({
        result: { affectedRows: value }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_CLAIM_OUTCOME_UNCONFIRMED/
      );

      assert.equal(f.calls.length, 1);
    }
  );
}

test("missing mutation response cannot grant ownership", async () => {
  const f = fixture({ result: null });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_CLAIM_OUTCOME_UNCONFIRMED/
  );
});

test("storage failure is not retried", async () => {
  const f = fixture({
    error: new Error("Storage unavailable")
  });

  await assert.rejects(
    () => f.run(),
    /Storage unavailable/
  );

  assert.equal(f.calls.length, 1);
});

test("pre-cancelled claim performs no storage mutation", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() => f.run(
    campaignRequestId, 7, email, controller.signal
  ));

  assert.equal(f.calls.length, 0);
  assert.equal(f.authorizationCalls.length, 0);
});

test("cancellation after authorization prevents mutation", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterAuthorization() {
      controller.abort();
    }
  });

  await assert.rejects(() => f.run(
    campaignRequestId, 7, email, controller.signal
  ));

  assert.equal(f.calls.length, 0);
});

test("cancellation after mutation never returns claim receipt", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterQuery() {
      controller.abort();
    }
  });

  await assert.rejects(() => f.run(
    campaignRequestId, 7, email, controller.signal
  ));

  assert.equal(f.calls.length, 1);
});

const contracts = [
  ["campaign authority classification",
    /a\.authorityKind = 'campaign'/],

  ["current authority generation",
    /a\.authorityGeneration = \?/],

  ["exact executive owner",
    /a\.authorizedBy = \?/],

  ["committed original grant",
    /g\.status = 'committed'/],

  ["original fingerprint",
    /g\.requestFingerprint = s\.requestFingerprint/],

  ["immutable recipient snapshot",
    /snap\.recipientCount > 0/],

  ["campaign queue ownership",
    /q\.campaignRequestId = s\.requestId/],

  ["queued status required",
    /q\.status = 'queued'/],

  ["processing transition",
    /SET q\.status = 'processing'/],

  ["exclusive claim",
    /q\.claimId IS NULL/],

  ["no existing claim timestamp",
    /q\.claimedAt IS NULL/],

  ["no completed task",
    /q\.completedAt IS NULL/],

  ["no existing reservation",
    /q\.reservationId IS NULL/],

  ["no existing authority generation",
    /q\.authorityGeneration IS NULL/],

  ["persisted generation",
    /q\.authorityGeneration = \?/],

  ["persisted claim identity",
    /q\.claimId = \?/],

  ["pending account status",
    /member\.isApproved = 0/],

  ["active authority",
    /a\.suspendedAt IS NULL/],

  ["unrevoked authority",
    /a\.revokedAt IS NULL/],

  ["unexpired authority",
    /a\.expiresAt > UTC_TIMESTAMP\(\)/],

  ["no revoked enrollment",
    /revoked\.revokedAt IS NOT NULL/],

  ["current consent",
    /p\.consentRecordedAt IS NOT NULL/],

  ["unsuppressed recipient",
    /p\.suppressedAt IS NULL/],

  ["consent before snapshot", /p\.consentRecordedAt <= r\.selectedAt/],

  ["duplicate recipient exclusion",
    /duplicateMember\.id <> member\.id/],

  ["previous bounce exclusion",
    /history\.status = 'BOUNCED'/],

  ["previous correspondence exclusion",
    /history\.emailType = 'SKIPPER_OUTREACH'/],

  ["historical recipient matching",
    /LOWER\(TRIM\(history\.recipientEmail\)\)/]
];

for (const [label, predicate] of contracts) {
  test("Atomic SQL contract: " + label, async () => {
    const f = fixture();

    await f.run();

    assert.equal(f.calls.length, 1);
    assert.match(f.calls[0].text, predicate);
  });
}

test("campaign claim never falls back to legacy authority", async () => {
  const f = fixture();

  await f.run();

  assert.doesNotMatch(
    f.calls[0].text,
    /authorityKind = 'legacy'/
  );

  assert.doesNotMatch(
    f.calls[0].text,
    /p\.consentRecordedAt\s*>=\s*a\.authorizedAt/
  );
});

test("pilot discovery excludes campaign-owned tasks", () => {
  const source = fs.readFileSync(
    path.join(
      __dirname,
      "../../src/lib/executive-agent/",
      "skipper-registration-outreach-candidates.ts"
    ),
    "utf8"
  );

  for (const predicate of [
    /q\.campaignRequestId IS NULL/,
    /q\.authorityGeneration IS NULL/,
    /q\.claimId IS NULL/,
    /q\.reservationId IS NULL/
  ]) {
    assert.match(source, predicate);
  }
});


test("claim requires scheduler fence before mutation", async () => {
  const f = fixture();
  const result = await f.run();

  assert.ok(result);
  assert.equal(f.fenceCalls.length, 1);
  assert.equal(f.fenceCalls[0].executionId, runId);

  assert.deepEqual(f.transactionEvents, [
    "begin",
    "fence",
    "mutation",
    "commit_attempt",
    "commit"
  ]);
});

for (const value of [
  undefined,
  null,
  "",
  123,
  "invalid",
  campaignRequestId,
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test(
    "invalid execution identity prevents claim: " + String(value),
    async () => {
      const f = fixture({ runId: value });

      assert.equal(await f.run(), null);
      assert.equal(f.calls.length, 0);
      assert.equal(f.fenceCalls.length, 0);
      assert.equal(f.authorizationCalls.length, 0);
      assert.deepEqual(f.transactionEvents, []);
    }
  );
}

for (const [name, fence] of [
  ["missing fence", null],
  ["wrong execution", {
    ...validFence,
    runId: generation
  }],
  ["unverified ownership", {
    ...validFence,
    ownershipVerified: false
  }],
  ["unlocked scheduler", {
    ...validFence,
    schedulerLockedInTransaction: false
  }],
  ["wrong execution stage", {
    ...validFence,
    stage: "incoming_replies"
  }],
  ["missing execution stage", {
    ...validFence,
    stage: undefined
  }]
]) {
  test(name + " prevents campaign mutation", async () => {
    const f = fixture({ fence });

    assert.equal(await f.run(), null);
    assert.equal(f.fenceCalls.length, 1);
    assert.equal(f.calls.length, 0);
    assert.ok(!f.transactionEvents.includes("mutation"));
  });
}

test("execution fence failure prevents mutation", async () => {
  const f = fixture({
    fenceError: new Error("FENCE_UNAVAILABLE")
  });

  await assert.rejects(f.run(), /FENCE_UNAVAILABLE/);

  assert.equal(f.calls.length, 0);

  assert.deepEqual(f.transactionEvents, [
    "begin",
    "fence",
    "rollback"
  ]);
});

test("execution disabled during fence prevents mutation", async () => {
  const f = fixture({
    afterFence(env) {
      env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED =
        "false";
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("cancellation during fence prevents mutation", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterFence() {
      controller.abort();
    }
  });

  await assert.rejects(
    f.run(campaignRequestId, 7, email, controller.signal),
    error => error.name === "AbortError"
  );

  assert.equal(f.calls.length, 0);
  assert.ok(f.transactionEvents.includes("rollback"));
});

test("execution disabled after mutation rejects transaction", async () => {
  const f = fixture({
    afterMutation(env) {
      env.SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED =
        "false";
    }
  });

  await assert.rejects(
    f.run(),
    /CAMPAIGN_EXECUTION_DISABLED/
  );

  assert.equal(f.calls.length, 1);
  assert.ok(f.transactionEvents.includes("rollback"));
  assert.ok(!f.transactionEvents.includes("commit"));
});

test("mutation failure rejects transaction without retry", async () => {
  const f = fixture({
    error: new Error("CLAIM_MUTATION_FAILED")
  });

  await assert.rejects(
    f.run(),
    /CLAIM_MUTATION_FAILED/
  );

  assert.equal(f.calls.length, 1);
  assert.ok(f.transactionEvents.includes("rollback"));
  assert.ok(!f.transactionEvents.includes("commit"));
});

test("unconfirmed commit never returns successful claim", async () => {
  const f = fixture({
    commitError: new Error("COMMIT_OUTCOME_UNCONFIRMED")
  });

  await assert.rejects(
    f.run(),
    /COMMIT_OUTCOME_UNCONFIRMED/
  );

  assert.equal(f.calls.length, 1);
  assert.equal(f.fenceCalls.length, 1);

  assert.deepEqual(f.transactionEvents, [
    "begin",
    "fence",
    "mutation",
    "commit_attempt",
    "commit_unconfirmed"
  ]);
});

test("ambiguous affected rows reject transaction", async () => {
  const f = fixture({
    result: { affectedRows: 2 }
  });

  await assert.rejects(
    f.run(),
    /CAMPAIGN_CLAIM_OUTCOME_UNCONFIRMED/
  );

  assert.equal(f.calls.length, 1);
  assert.ok(f.transactionEvents.includes("rollback"));
  assert.ok(!f.transactionEvents.includes("commit"));
});


test("claim receipt includes exact scheduler execution", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(result.campaignRunId, runId);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.fenceCalls[0].executionId, runId);
});

test("campaign execution identity is persisted atomically", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(f.calls.length, 1);

  const query = f.calls[0];

  assert.match(
    query.text,
    /q\.campaignRunId = \?/
  );

  const position = query.text.indexOf(
    "q.campaignRunId = ?"
  );

  assert.ok(position >= 0);

  const parameterIndex =
    (query.text.slice(0, position).match(/\?/g) || []).length;

  assert.equal(query.values[parameterIndex], runId);

  assert.deepEqual(f.transactionEvents, [
    "begin",
    "fence",
    "mutation",
    "commit_attempt",
    "commit"
  ]);
});

test("existing execution binding cannot be overwritten", async () => {
  const f = fixture();

  await f.run();

  assert.match(
    f.calls[0].text,
    /AND q\.campaignRunId IS NULL/
  );
});

test("execution and authority generation collision prevents claim", async () => {
  const f = fixture({
    grant: {
      ...grant,
      authorityGeneration: runId
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
  assert.equal(f.fenceCalls.length, 0);
});

test("failed execution binding never returns claim receipt", async () => {
  const f = fixture({
    result: { affectedRows: 0 }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

for (const value of [
  undefined, null, "", false, 123, "invalid",
  campaignRequestId, runId,
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid selected claim generation: " + String(value), async () => {
    const f = fixture({ expectedGeneration: value });

    assert.equal(await f.run(), null);
    assert.equal(f.authorizationCalls.length, 0);
    assert.equal(f.calls.length, 0);
  });
}

for (const value of [
  undefined, null, true, "1", 0, -1,
  1.5, NaN, Infinity, 2147483648
]) {
  test("invalid selected claim executive: " + String(value), async () => {
    const f = fixture({ expectedAuthorizedBy: value });

    assert.equal(await f.run(), null);
    assert.equal(f.authorizationCalls.length, 0);
    assert.equal(f.calls.length, 0);
  });
}

test("changed campaign generation cannot create a claim", async () => {
  const f = fixture({
    grant: {
      ...grant,
      authorityGeneration:
        "44444444-4444-4444-8444-444444444444"
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_CLAIM_SELECTION_CHANGED/
  );

  assert.equal(f.authorizationCalls.length, 1);
  assert.equal(f.calls.length, 0);
  assert.equal(f.fenceCalls.length, 0);
});

test("changed executive cannot create a claim", async () => {
  const f = fixture({
    grant: {
      ...grant,
      authorizedBy: 2
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_CLAIM_SELECTION_CHANGED/
  );

  assert.equal(f.authorizationCalls.length, 1);
  assert.equal(f.calls.length, 0);
});

test("atomic claim pins selected generation and executive", async () => {
  const f = fixture();
  const result = await f.run();

  assert.ok(result);
  assert.equal(result.authorityGeneration, generation);
  assert.equal(result.authorizedBy, 1);

  const query = f.calls[0];

  assert.match(
    query.text,
    /BINARY a\.authorityGeneration\s*=\s*BINARY \?/
  );

  assert.match(
    query.text,
    /a\.authorizedBy = \?/
  );

  assert.ok(query.values.includes(generation));
  assert.ok(query.values.includes(1));
});

test("claim accepts a matching explicitly selected alternative grant", async () => {
  const selectedGeneration =
    "44444444-4444-4444-8444-444444444444";

  const f = fixture({
    expectedGeneration: selectedGeneration,
    expectedAuthorizedBy: 2,
    grant: {
      ...grant,
      authorityGeneration: selectedGeneration,
      authorizedBy: 2
    }
  });

  const result = await f.run();

  assert.ok(result);
  assert.equal(
    result.authorityGeneration,
    selectedGeneration
  );

  assert.equal(result.authorizedBy, 2);
  assert.ok(f.calls[0].values.includes(selectedGeneration));
  assert.ok(f.calls[0].values.includes(2));
});

test("unbound claim cannot use the previous argument contract", async () => {
  const f = fixture();

  const result =
    await f.api.claimSkipperCampaignRegistration(
      runId, campaignRequestId, 7, email
    );

  assert.equal(result, null);
  assert.equal(f.authorizationCalls.length, 0);
  assert.equal(f.calls.length, 0);
});
