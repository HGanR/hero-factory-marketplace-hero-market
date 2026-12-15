import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const SOURCE = readFileSync(
  new URL(
    "./skipper-commercial-recovery-journal.ts",
    import.meta.url,
  ),
  "utf8",
);

const REQUEST =
  "11111111-1111-4111-8111-111111111111";

const CLAIM =
  "22222222-2222-4222-8222-222222222222";

const RUN =
  "33333333-3333-4333-8333-333333333333";

const DIGEST = "a".repeat(64);

function entry(
  overrides: Record<string, unknown> = {},
) {
  return {
    requestId: REQUEST,
    administratorId: 42,
    operation: "registration_reconciliation",
    targetId: "100",
    claimId: CLAIM,
    evidenceDigest: DIGEST,
    decision: "held",
    reasonCode: "RECONCILIATION_REQUIRED",
    affectedRows: 0,
    ...overrides,
  };
}

type Query = {
  text: string;
  parameters: unknown[];
};

type Options = {
  result?: unknown;
  error?: Error;
  afterExecute?: () => void;
};

function harness(options: Options = {}) {
  const queries: Query[] = [];

  const compiled = ts.transpileModule(SOURCE, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const module = {
    exports: {} as Record<string, any>,
  };

  function sql(
    strings: TemplateStringsArray,
    ...parameters: unknown[]
  ) {
    return {
      text: strings.join("?"),
      parameters,
    };
  }

  runInNewContext(compiled, {
    module,
    exports: module.exports,
    AbortSignal,
    AbortController,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "drizzle-orm") return { sql };

      throw new Error(
        `Unexpected module dependency: ${name}`,
      );
    },
    fetch() {
      throw new Error("External transmission prohibited");
    },
  });

  const transaction = {
    async execute(query: Query) {
      queries.push(query);

      assert.match(
        query.text.trim(),
        /^INSERT INTO skipper_commercial_recovery_journal\b/,
      );

      assert.doesNotMatch(
        query.text,
        /\b(UPDATE|DELETE|REPLACE|COMMIT|ROLLBACK)\b/i,
      );

      assert.doesNotMatch(
        query.text,
        /INSERT IGNORE|ON DUPLICATE/i,
      );

      if (options.error) throw options.error;

      options.afterExecute?.();

      return [
        Object.prototype.hasOwnProperty.call(
          options,
          "result",
        )
          ? options.result
          : { affectedRows: 1 },
      ];
    },
  };

  return {
    queries,
    transaction,
    insert: module.exports.insertSkipperRecoveryJournal,
  };
}

test("valid hold inserts one journal record", async () => {
  const h = harness();

  const result = await h.insert(
    h.transaction,
    entry(),
  );

  assert.equal(h.queries.length, 1);
  assert.equal(result.status, "inserted_in_transaction");
  assert.equal(result.affectedRows, 1);
  assert.equal(result.commitConfirmed, false);
  assert.equal(result.messagesSent, 0);
  assert.equal(result.ownershipReleased, false);
  assert.equal(result.automaticRetryAllowed, false);
});

test("all supplied values are parameterized", async () => {
  const h = harness();

  await h.insert(h.transaction, entry());

  assert.deepEqual(
    Array.from(h.queries[0].parameters),
    [
      REQUEST,
      42,
      "registration_reconciliation",
      "100",
      CLAIM,
      DIGEST,
      "held",
      "RECONCILIATION_REQUIRED",
      0,
    ],
  );

  assert.match(
    h.queries[0].text,
    /UTC_TIMESTAMP\(\)/,
  );

  assert.ok(!h.queries[0].text.includes(REQUEST));
  assert.ok(!h.queries[0].text.includes(DIGEST));
});

test("valid rejection is recorded", async () => {
  const h = harness();

  await h.insert(
    h.transaction,
    entry({ decision: "rejected" }),
  );

  assert.equal(h.queries.length, 1);
});

test("confirmed registration correction is recorded", async () => {
  const h = harness();

  await h.insert(
    h.transaction,
    entry({
      decision: "registration_corrected",
      reasonCode: "CONFIRMED_REGISTRATION_QUEUE_CORRECTED",
      affectedRows: 1,
    }),
  );

  assert.equal(h.queries.length, 1);
});

test("incoming reply review permits hold only", async () => {
  const h = harness();

  await h.insert(
    h.transaction,
    entry({
      operation: "incoming_reply_review",
      targetId: "b".repeat(64),
    }),
  );

  assert.equal(h.queries.length, 1);
});

test("scheduler review uses run identity without claim", async () => {
  const h = harness();

  await h.insert(
    h.transaction,
    entry({
      operation: "scheduler_ownership_review",
      targetId: RUN,
      claimId: null,
    }),
  );

  assert.equal(h.queries.length, 1);
});

const invalidCases: [
  string,
  Record<string, unknown>,
][] = [
  ["missing request identity", { requestId: null }],
  ["invalid request identity", { requestId: "invalid" }],
  ["uppercase request identity", {
    requestId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  }],
  ["zero administrator", { administratorId: 0 }],
  ["negative administrator", { administratorId: -1 }],
  ["string administrator", { administratorId: "42" }],
  ["fractional administrator", { administratorId: 1.5 }],
  ["unsafe administrator", {
    administratorId: Number.MAX_SAFE_INTEGER + 1,
  }],
  ["missing digest", { evidenceDigest: null }],
  ["short digest", { evidenceDigest: "a".repeat(63) }],
  ["nonhex digest", { evidenceDigest: "g".repeat(64) }],
  ["uppercase digest", { evidenceDigest: "A".repeat(64) }],
  ["empty reason", { reasonCode: "" }],
  ["oversized reason", { reasonCode: "A".repeat(81) }],
  ["lowercase reason", { reasonCode: "held" }],
  ["reason injection", { reasonCode: "HELD\nINVALID" }],
  ["unknown operation", { operation: "send_email" }],
  ["invalid member", { targetId: "0" }],
  ["negative member", { targetId: "-1" }],
  ["noncanonical member", { targetId: "0100" }],
  ["numeric member", { targetId: 100 }],
  ["unsafe member", { targetId: "9007199254740992" }],
  ["missing registration claim", { claimId: null }],
  ["invalid registration claim", { claimId: "invalid" }],
  ["invalid incoming target", {
    operation: "incoming_reply_review",
    targetId: "invalid",
  }],
  ["missing incoming claim", {
    operation: "incoming_reply_review",
    targetId: "b".repeat(64),
    claimId: null,
  }],
  ["invalid scheduler identity", {
    operation: "scheduler_ownership_review",
    targetId: "invalid",
    claimId: null,
  }],
  ["scheduler claim prohibited", {
    operation: "scheduler_ownership_review",
    targetId: RUN,
  }],
  ["ownership release prohibited", {
    decision: "ownership_released",
  }],
  ["reply retransmission prohibited", {
    decision: "reply_retransmitted",
  }],
  ["automatic retry prohibited", {
    decision: "automatic_retry",
  }],
  ["hold cannot mutate", { affectedRows: 1 }],
  ["rejection cannot mutate", {
    decision: "rejected",
    affectedRows: 1,
  }],
  ["string affected rows prohibited", {
    affectedRows: "0",
  }],
  ["correction requires one affected row", {
    decision: "registration_corrected",
    reasonCode: "CONFIRMED_REGISTRATION_QUEUE_CORRECTED",
    affectedRows: 0,
  }],
  ["correction cannot affect multiple rows", {
    decision: "registration_corrected",
    reasonCode: "CONFIRMED_REGISTRATION_QUEUE_CORRECTED",
    affectedRows: 2,
  }],
  ["correction requires exact reason", {
    decision: "registration_corrected",
    affectedRows: 1,
  }],
  ["incoming correction prohibited", {
    operation: "incoming_reply_review",
    targetId: "b".repeat(64),
    decision: "registration_corrected",
    reasonCode: "CONFIRMED_REGISTRATION_QUEUE_CORRECTED",
    affectedRows: 1,
  }],
  ["scheduler correction prohibited", {
    operation: "scheduler_ownership_review",
    targetId: RUN,
    claimId: null,
    decision: "registration_corrected",
    reasonCode: "CONFIRMED_REGISTRATION_QUEUE_CORRECTED",
    affectedRows: 1,
  }],
  ["unexpected credential field", {
    accessToken: "synthetic-secret",
  }],
  ["unexpected message content", {
    bodyText: "synthetic-message",
  }],
  ["unexpected ownership override", {
    ownershipReleased: true,
  }],
];

for (const [name, overrides] of invalidCases) {
  test(`rejects ${name} before SQL`, async () => {
    const h = harness();

    await assert.rejects(
      h.insert(h.transaction, entry(overrides)),
      /INVALID_/,
    );

    assert.equal(h.queries.length, 0);
  });
}

for (const invalid of [null, undefined, [], {}]) {
  test(
    `rejects malformed entry: ${JSON.stringify(invalid)}`,
    async () => {
      const h = harness();

      await assert.rejects(
        h.insert(h.transaction, invalid),
        /INVALID_RECOVERY_JOURNAL_ENTRY/,
      );

      assert.equal(h.queries.length, 0);
    },
  );
}

test("missing required field fails closed", async () => {
  const h = harness();

  const {
    evidenceDigest: omitted,
    ...incomplete
  } = entry();

  await assert.rejects(
    h.insert(h.transaction, incomplete),
    /INVALID_RECOVERY_JOURNAL_ENTRY/,
  );

  assert.equal(h.queries.length, 0);
});

for (const affectedRows of [
  0, 2, -1, "1", null, undefined, NaN,
]) {
  test(
    `rejects unconfirmed insertion: ${String(affectedRows)}`,
    async () => {
      const h = harness({
        result: { affectedRows },
      });

      await assert.rejects(
        h.insert(h.transaction, entry()),
        /RECOVERY_JOURNAL_INSERT_UNCONFIRMED/,
      );

      assert.equal(h.queries.length, 1);
    },
  );
}

test("missing insertion result fails closed", async () => {
  const h = harness({ result: null });

  await assert.rejects(
    h.insert(h.transaction, entry()),
    /RECOVERY_JOURNAL_INSERT_UNCONFIRMED/,
  );
});

test("database failure propagates without retry", async () => {
  const h = harness({
    error: new Error("SYNTHETIC_DATABASE_FAILURE"),
  });

  await assert.rejects(
    h.insert(h.transaction, entry()),
    /SYNTHETIC_DATABASE_FAILURE/,
  );

  assert.equal(h.queries.length, 1);
});

test("duplicate request cannot overwrite journal", async () => {
  const h = harness();
  const requests = new Set<unknown>();

  const transaction = {
    async execute(query: Query) {
      const requestId = query.parameters[0];

      if (requests.has(requestId)) {
        throw new Error("ER_DUP_ENTRY");
      }

      requests.add(requestId);

      return h.transaction.execute(query);
    },
  };

  await h.insert(transaction, entry());

  await assert.rejects(
    h.insert(
      transaction,
      entry({ administratorId: 99 }),
    ),
    /ER_DUP_ENTRY/,
  );

  assert.equal(requests.size, 1);
  assert.equal(h.queries.length, 1);
});

test("pre-cancellation prevents insertion", async () => {
  const controller = new AbortController();
  controller.abort();

  const h = harness();

  await assert.rejects(
    h.insert(
      h.transaction,
      entry(),
      controller.signal,
    ),
  );

  assert.equal(h.queries.length, 0);
});

test("cancellation after insertion requires rollback", async () => {
  const controller = new AbortController();

  const h = harness({
    afterExecute: () => controller.abort(),
  });

  await assert.rejects(
    h.insert(
      h.transaction,
      entry(),
      controller.signal,
    ),
  );

  assert.equal(h.queries.length, 1);
});

async function simulatedRecovery(
  options: Options = {},
  signal?: AbortSignal,
) {
  const h = harness(options);

  let committedQueueStatus = "review";
  let committedJournalCount = 0;

  let stagedQueueStatus = committedQueueStatus;
  let stagedJournalCount = committedJournalCount;

  const transaction = {
    async execute(query: Query) {
      const result = await h.transaction.execute(query);
      stagedJournalCount++;
      return result;
    },
  };

  try {
    stagedQueueStatus = "sent";

    const result = await h.insert(
      transaction,
      entry({
        decision: "registration_corrected",
        reasonCode: "CONFIRMED_REGISTRATION_QUEUE_CORRECTED",
        affectedRows: 1,
      }),
      signal,
    );

    assert.equal(result.commitConfirmed, false);

    signal?.throwIfAborted();

    committedQueueStatus = stagedQueueStatus;
    committedJournalCount = stagedJournalCount;
  } catch {
    stagedQueueStatus = committedQueueStatus;
    stagedJournalCount = committedJournalCount;
  }

  return {
    queueStatus: committedQueueStatus,
    journalCount: committedJournalCount,
  };
}

test("simulated correction commits with journal", async () => {
  assert.deepEqual(
    await simulatedRecovery(),
    { queueStatus: "sent", journalCount: 1 },
  );
});

test("simulated journal failure rolls back correction", async () => {
  assert.deepEqual(
    await simulatedRecovery({
      error: new Error("JOURNAL_UNAVAILABLE"),
    }),
    { queueStatus: "review", journalCount: 0 },
  );
});

test("simulated unconfirmed insertion rolls back correction", async () => {
  assert.deepEqual(
    await simulatedRecovery({
      result: { affectedRows: 0 },
    }),
    { queueStatus: "review", journalCount: 0 },
  );
});

test("simulated cancellation rolls back both changes", async () => {
  const controller = new AbortController();

  assert.deepEqual(
    await simulatedRecovery(
      {
        afterExecute: () => controller.abort(),
      },
      controller.signal,
    ),
    { queueStatus: "review", journalCount: 0 },
  );
});
