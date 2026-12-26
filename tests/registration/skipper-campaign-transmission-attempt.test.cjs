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

const otherAttemptId =
  "77777777-7777-4777-8777-777777777777";

const otherId =
  "44444444-4444-4444-8444-444444444444";

function reservationFor(memberId) {
  return "skipper-" + crypto.createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

const reservationId = reservationFor(7);

const pending = Object.freeze({
  ...authority,
  reservationId,
  reservationStatus: "PENDING",
  campaignMetadataVersion: 2,
  messageDigest: "a".repeat(64),
  schedulerLockedInTransaction: true,
  transmissionAuthorized: false,
  commitConfirmed: false
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-transmission-attempt.ts"
  ),
  "utf8"
);

const schema = fs.readFileSync(
  path.join(
    __dirname,
    "../../scripts/sql/",
    "skipper-campaign-transmission-attempt-staged.sql"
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
  const events = [];
  const queries = [];
  const pendingCalls = [];
  const connectionCalls = [];

  // Simulated uniqueness constraints, not a live database.
  const ledger = options.ledger || new Set();

  let enabled = options.enabled !== false;

  const disable = () => {
    enabled = false;
  };

  const deps = {
    "server-only": {},

    "node:crypto": {
      createHash: crypto.createHash,

      randomUUID() {
        return Object.hasOwn(options, "attemptId")
          ? options.attemptId
          : attemptId;
      }
    },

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

    "./skipper-commercial-db": {
      async withSkipperCommercialDb(run, signal) {
        events.push("connect");
        connectionCalls.push(signal);

        if (options.connectionError) {
          throw options.connectionError;
        }

        return run({
          async transaction(callback) {
            events.push("begin");

            const stagedKeys = [];

            function rollback() {
              for (const key of stagedKeys) {
                ledger.delete(key);
              }
            }

            const transaction = {
              async execute(query) {
                events.push("insert");
                queries.push(query);

                if (options.insertError) {
                  throw options.insertError;
                }

                const result =
                  Object.hasOwn(options, "result")
                    ? options.result
                    : { affectedRows: 1 };

                if (result?.affectedRows === 1) {
                  const keys = [
                    "reservation:" + query.values[0],
                    "attempt:" + query.values[1],
                    "claim:" + query.values[5]
                  ];

                  if (
                    keys.some(key => ledger.has(key))
                  ) {
                    const error = new Error(
                      "Duplicate transmission attempt"
                    );

                    error.code = "ER_DUP_ENTRY";

                    throw error;
                  }

                  for (const key of keys) {
                    ledger.add(key);
                    stagedKeys.push(key);
                  }
                }

                options.afterInsert?.(disable);

                return [result];
              }
            };

            let result;

            try {
              result = await callback(transaction);
            } catch (error) {
              rollback();

              events.push("rollback");

              throw error;
            }

            events.push("commit-attempt");

            if (options.commitError) {
              if (!options.commitApplied) {
                rollback();
              }

              events.push("commit-uncertain");

              throw options.commitError;
            }

            events.push("commit");

            options.afterCommit?.(disable);

            return result;
          }
        });
      }
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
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

    "./skipper-campaign-attempt-reconciliation": {
      async inspectLockedSkipperCampaignAttemptReconciliation(
        ...args
      ) {
        options.reconciliationCalls?.push(args);

        if (options.reconciliationError) {
          throw options.reconciliationError;
        }

        options.afterReconciliation?.(
          disable,
          args,
          { events, queries, pendingCalls }
        );

        if (
          Object.hasOwn(options, "reconciliation")
        ) {
          return options.reconciliation;
        }

        return Object.freeze({
          runId: authority.campaignRunId,
          ownershipVerified: true,
          schedulerLockedInTransaction: true,
          unresolvedAttemptsPresent:
            options.guardFromLedger === true
              ? ledger.size > 0
              : false,
          ownershipReleaseAllowed: false,
          automaticRetryAllowed: false,
          transmissionAuthorized: false
        });
      }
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
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  return {
    events,
    queries,
    pendingCalls,
    connectionCalls,
    ledger,

    run(input = authority, id = reservationId, signal) {
      return module.exports
        .recordSkipperCampaignTransmissionAttempt(
          input,
          id,
          signal
        );
    }
  };
}

test("valid attempt commits restricted journal receipt", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);

  assert.equal(result.reservationId, reservationId);
  assert.equal(result.attemptId, attemptId);
  assert.equal(result.campaignRunId, authority.campaignRunId);
  assert.equal(result.campaignRequestId, authority.campaignRequestId);
  assert.equal(result.authorityGeneration, authority.authorityGeneration);
  assert.equal(result.registrationClaimId, authority.registrationClaimId);
  assert.equal(result.memberId, authority.memberId);
  assert.equal(result.messageDigest, pending.messageDigest);
  assert.equal(result.journalVersion, 1);
  assert.equal(result.campaignMetadataVersion, 2);
  assert.equal(result.status, "intent_recorded");
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(result.automaticRetryAllowed, false);

  assert.deepEqual(f.events, [
    "normalize",
    "connect",
    "begin",
    "pending",
    "insert",
    "commit-attempt",
    "commit"
  ]);

  assert.equal(f.ledger.size, 3);
  assert.equal(f.queries.length, 1);
  assert.equal(f.connectionCalls.length, 1);
});

test("disabled execution prevents database access", async () => {
  const f = fixture({ enabled: false });

  assert.equal(await f.run(), null);
  assert.deepEqual(f.events, []);
});

test("invalid authority prevents database access", async () => {
  const f = fixture({ normalized: null });

  assert.equal(await f.run(), null);
  assert.equal(f.connectionCalls.length, 0);
});

for (const id of [
  null,
  "",
  true,
  123,
  {},
  reservationId.toUpperCase(),
  reservationId + "\n",
  reservationFor(8)
]) {
  test(
    "invalid reservation identity: " + String(id),
    async () => {
      const f = fixture();

      assert.equal(await f.run(authority, id), null);
      assert.equal(f.connectionCalls.length, 0);
    }
  );
}

test("missing pending evidence prevents journal mutation", async () => {
  const f = fixture({ pending: null });

  assert.equal(await f.run(), null);
  assert.equal(f.queries.length, 0);
  assert.equal(f.ledger.size, 0);
});

for (const [field, value] of [
  ["reservationId", reservationFor(8)],
  ["campaignRunId", otherId],
  ["campaignRequestId", otherId],
  ["authorityGeneration", otherId],
  ["registrationClaimId", otherId],
  ["adminUserId", 2],
  ["approvalId", "standing-" + otherId],
  ["memberId", 8],
  ["recipientEmail", "other@example.test"],
  ["reservationStatus", "SENT"],
  ["reservationStatus", "FAILED"],
  ["campaignMetadataVersion", 1],
  ["campaignMetadataVersion", "2"],
  ["schedulerLockedInTransaction", false],
  ["transmissionAuthorized", true],
  ["commitConfirmed", true],
  ["messageDigest", null],
  ["messageDigest", ""],
  ["messageDigest", "A".repeat(64)],
  ["messageDigest", "a".repeat(63)],
  ["messageDigest", "a".repeat(65)],
  ["messageDigest", "g".repeat(64)]
]) {
  test(
    "reject substituted pending evidence: " + field +
      "=" + String(value),
    async () => {
      const f = fixture({
        pending: {
          ...pending,
          [field]: value
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ATTEMPT_EVIDENCE_MISMATCH/
      );

      assert.equal(f.queries.length, 0);
      assert.equal(f.ledger.size, 0);
      assert.ok(f.events.includes("rollback"));
    }
  );
}

for (const value of [
  null,
  "",
  "invalid",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  authority.campaignRunId,
  authority.campaignRequestId,
  authority.authorityGeneration,
  authority.registrationClaimId
]) {
  test(
    "reject attempt identity: " + String(value),
    async () => {
      const f = fixture({ attemptId: value });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ATTEMPT_IDENTITY_INVALID/
      );

      assert.equal(f.queries.length, 0);
      assert.equal(f.ledger.size, 0);
    }
  );
}

for (const result of [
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
    "reject ambiguous insertion: " +
      String(result?.affectedRows),
    async () => {
      const f = fixture({ result });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ATTEMPT_INSERT_UNCONFIRMED/
      );

      assert.equal(f.queries.length, 1);
      assert.equal(f.ledger.size, 0);
      assert.ok(f.events.includes("rollback"));
      assert.ok(!f.events.includes("commit-attempt"));
    }
  );
}

test("duplicate reservation attempt cannot obtain another receipt", async () => {
  const ledger = new Set();

  const first = fixture({ ledger });

  const second = fixture({
    ledger,
    attemptId: otherAttemptId
  });

  assert.ok(await first.run());

  await assert.rejects(
    () => second.run(),
    error => error.code === "ER_DUP_ENTRY"
  );

  assert.equal(second.queries.length, 1);
  assert.equal(ledger.size, 3);
});

test("competing workers receive at most one simulated committed receipt", async () => {
  const ledger = new Set();

  const a = fixture({ ledger });

  const b = fixture({
    ledger,
    attemptId: otherAttemptId
  });

  const outcomes = await Promise.allSettled([
    a.run(),
    b.run()
  ]);

  assert.equal(
    outcomes.filter(
      value => value.status === "fulfilled"
    ).length,
    1
  );

  assert.equal(
    outcomes.filter(
      value => value.status === "rejected"
    ).length,
    1
  );

  assert.equal(ledger.size, 3);
});

test("duplicate registration claim rejects alternate reservation", async () => {
  const ledger = new Set();

  const first = fixture({ ledger });

  assert.ok(await first.run());

  const alternate = Object.freeze({
    ...authority,
    memberId: 8
  });

  const alternateReservation = reservationFor(8);

  const second = fixture({
    ledger,
    attemptId: otherAttemptId,
    normalized: alternate,
    pending: {
      ...pending,
      memberId: 8,
      reservationId: alternateReservation
    }
  });

  await assert.rejects(
    () => second.run(alternate, alternateReservation),
    error => error.code === "ER_DUP_ENTRY"
  );

  assert.equal(ledger.size, 3);
});

test("database duplicate error is propagated without retry", async () => {
  const failure = Object.assign(
    new Error("Duplicate key"),
    { code: "ER_DUP_ENTRY" }
  );

  const f = fixture({ insertError: failure });

  await assert.rejects(
    () => f.run(),
    error => error === failure
  );

  assert.equal(f.queries.length, 1);
  assert.equal(f.connectionCalls.length, 1);
});

for (const field of [
  "connectionError",
  "pendingError",
  "insertError"
]) {
  test("failure does not produce attempt receipt: " + field, async () => {
    const failure = new Error(field);

    const f = fixture({
      [field]: failure
    });

    await assert.rejects(
      () => f.run(),
      error => error === failure
    );

    assert.equal(f.ledger.size, 0);
    assert.equal(f.connectionCalls.length, 1);
  });
}

for (const commitApplied of [false, true]) {
  test(
    "uncertain commit produces no receipt: " + commitApplied,
    async () => {
      const failure = new Error("Commit outcome unknown");

      const f = fixture({
        commitError: failure,
        commitApplied
      });

      await assert.rejects(
        () => f.run(),
        error => error === failure
      );

      assert.equal(f.connectionCalls.length, 1);
      assert.equal(f.queries.length, 1);

      assert.equal(
        f.ledger.size,
        commitApplied ? 3 : 0
      );
    }
  );
}

test("committed uncertain attempt blocks subsequent recording", async () => {
  const ledger = new Set();

  const first = fixture({
    ledger,
    commitApplied: true,
    commitError: new Error("Commit acknowledgement lost")
  });

  await assert.rejects(() => first.run());

  const second = fixture({
    ledger,
    attemptId: otherAttemptId
  });

  await assert.rejects(
    () => second.run(),
    error => error.code === "ER_DUP_ENTRY"
  );

  assert.equal(ledger.size, 3);
});

for (const [hook, expectedQueries, expectedKeys] of [
  ["afterPending", 0, 0],
  ["afterInsert", 1, 0],
  ["afterCommit", 1, 3]
]) {
  test("disablement at " + hook + " denies receipt", async () => {
    const f = fixture({
      [hook](disable) {
        disable();
      }
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_EXECUTION_DISABLED/
    );

    assert.equal(f.queries.length, expectedQueries);
    assert.equal(f.ledger.size, expectedKeys);
  });

  test("cancellation at " + hook + " denies receipt", async () => {
    const controller = new AbortController();

    const f = fixture({
      [hook]() {
        controller.abort();
      }
    });

    await assert.rejects(() =>
      f.run(authority, reservationId, controller.signal)
    );

    assert.equal(f.queries.length, expectedQueries);
    assert.equal(f.ledger.size, expectedKeys);
  });
}

test("pre-cancelled attempt performs no database access", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(authority, reservationId, controller.signal)
  );

  assert.deepEqual(f.events, []);
});

test("cancellation signal reaches pending verification", async () => {
  const controller = new AbortController();

  const f = fixture();

  await f.run(
    authority,
    reservationId,
    controller.signal
  );

  assert.equal(f.connectionCalls[0], controller.signal);
  assert.equal(f.pendingCalls[0][3], controller.signal);
});

test("journal persists exact ownership and digest parameters", async () => {
  const f = fixture();

  await f.run();

  assert.deepEqual(
    f.queries[0].values,
    [
      reservationId,
      attemptId,
      authority.campaignRunId,
      authority.campaignRequestId,
      authority.authorityGeneration,
      authority.registrationClaimId,
      authority.approvalId,
      authority.memberId,
      authority.adminUserId,
      pending.messageDigest
    ]
  );

  assert.match(
    f.queries[0].text,
    /1,\s*2,\s*'intent_recorded',\s*UTC_TIMESTAMP\(6\)/
  );

  assert.ok(
    !f.queries[0].values.includes(authority.recipientEmail)
  );
});

test("schema enforces uniqueness of reservation, attempt and claim", () => {
  assert.match(
    schema,
    /PRIMARY KEY \(reservationId\)/
  );

  assert.match(
    schema,
    /UNIQUE KEY uq_skipper_attempt_identity\s*\(\s*attemptId\s*\)/
  );

  assert.match(
    schema,
    /UNIQUE KEY uq_skipper_attempt_claim\s*\(\s*registrationClaimId\s*\)/
  );
});

test("schema is non-destructive and explicitly staged", () => {
  assert.match(schema, /STAGED ONLY/);

  assert.doesNotMatch(
    schema,
    /^\s*(DROP|DELETE|TRUNCATE|UPDATE|ALTER)\b/im
  );
});

test("journal is insert-only and has no provider calls", () => {
  assert.doesNotMatch(
    source,
    /ON DUPLICATE KEY|INSERT IGNORE|DELETE FROM|UPDATE skipper_campaign_transmission_attempts|fetch\s*\(|messages\/send/
  );
});

const clearReconciliation = Object.freeze({
  runId: authority.campaignRunId,
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  unresolvedAttemptsPresent: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
  transmissionAuthorized: false
});

test("global reconciliation precedes attempt insertion", async () => {
  const reconciliationCalls = [];

  const f = fixture({
    reconciliationCalls,

    afterReconciliation(
      disable,
      args,
      context
    ) {
      assert.equal(
        args[0],
        context.pendingCalls[0][0]
      );

      assert.equal(
        args[1],
        authority.campaignRunId
      );

      assert.equal(
        context.events.at(-1),
        "pending"
      );

      assert.equal(
        context.queries.length,
        0
      );
    }
  });

  const receipt = await f.run();

  assert.ok(receipt);
  assert.equal(reconciliationCalls.length, 1);
  assert.equal(f.queries.length, 1);
});

test("unresolved attempt prevents new intent insertion", async () => {
  const f = fixture({
    reconciliation: {
      ...clearReconciliation,
      unresolvedAttemptsPresent: true
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.queries.length, 0);
  assert.ok(f.events.includes("rollback"));
});

test("same-execution unresolved attempt blocks another receipt", async () => {
  const ledger = new Set();

  const first = fixture({
    ledger,
    guardFromLedger: true
  });

  assert.ok(await first.run());

  const second = fixture({
    ledger,
    guardFromLedger: true,
    attemptId: otherAttemptId
  });

  await assert.rejects(
    () => second.run(),
    /CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED/
  );

  assert.equal(second.queries.length, 0);
});

test("unrelated unresolved attempt blocks a new reservation attempt", async () => {
  const ledger = new Set([
    "reservation:" + reservationFor(8)
  ]);

  const f = fixture({
    ledger,
    guardFromLedger: true
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED/
  );

  assert.equal(f.queries.length, 0);
  assert.equal(ledger.size, 1);
});

for (const evidence of [
  null,
  undefined,
  {},
  { ...clearReconciliation, runId: otherId },
  { ...clearReconciliation, ownershipVerified: false },
  {
    ...clearReconciliation,
    schedulerLockedInTransaction: false
  },
  {
    ...clearReconciliation,
    unresolvedAttemptsPresent: undefined
  },
  {
    ...clearReconciliation,
    unresolvedAttemptsPresent: "false"
  },
  {
    ...clearReconciliation,
    unresolvedAttemptsPresent: 0
  },
  {
    ...clearReconciliation,
    ownershipReleaseAllowed: true
  },
  {
    ...clearReconciliation,
    automaticRetryAllowed: true
  },
  {
    ...clearReconciliation,
    transmissionAuthorized: true
  }
]) {
  test(
    "malformed reconciliation denies intent: " +
      JSON.stringify(evidence),
    async () => {
      const f = fixture({
        reconciliation: evidence
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_ATTEMPT_RECONCILIATION_UNAVAILABLE/
      );

      assert.equal(f.queries.length, 0);
      assert.ok(f.events.includes("rollback"));
    }
  );
}

test("reconciliation storage failure cannot produce intent", async () => {
  const f = fixture({
    reconciliationError: new Error(
      "Reconciliation unavailable"
    )
  });

  await assert.rejects(
    () => f.run(),
    /Reconciliation unavailable/
  );

  assert.equal(f.queries.length, 0);
});

test("disablement during reconciliation prevents insertion", async () => {
  const f = fixture({
    afterReconciliation(disable) {
      disable();
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_EXECUTION_DISABLED/
  );

  assert.equal(f.queries.length, 0);
});

test("cancellation during reconciliation prevents insertion", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterReconciliation() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(
      authority,
      reservationId,
      controller.signal
    )
  );

  assert.equal(f.queries.length, 0);
});

test("reconciliation receives original cancellation signal", async () => {
  const controller = new AbortController();
  const reconciliationCalls = [];

  const f = fixture({
    reconciliationCalls
  });

  assert.ok(await f.run(
    authority,
    reservationId,
    controller.signal
  ));

  assert.equal(
    reconciliationCalls[0][2],
    controller.signal
  );
});

test("reconciliation runs after pending verification and before mutation", () => {
  const pendingPosition = source.indexOf(
    "await inspectLockedSkipperCampaignPendingReservation("
  );

  const guardPosition = source.indexOf(
    "await inspectLockedSkipperCampaignAttemptReconciliation("
  );

  const insertPosition = source.indexOf(
    "INSERT INTO skipper_campaign_transmission_attempts"
  );

  assert.ok(pendingPosition >= 0);
  assert.ok(pendingPosition < guardPosition);
  assert.ok(guardPosition < insertPosition);
});
