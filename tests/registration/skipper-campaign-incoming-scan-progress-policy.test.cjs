const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const DIR = "src/lib/executive-agent";

const REQUEST = "11111111-1111-4111-8111-111111111111";
const GENERATION = "22222222-2222-4222-8222-222222222222";
const SCAN = "33333333-3333-4333-8333-333333333333";
const OTHER_RUN = "44444444-4444-4444-8444-444444444444";
const RUN = "55555555-5555-4555-8555-555555555555";

const RES_A = "skipper-" + "a".repeat(64);
const RES_B = "skipper-" + "b".repeat(64);

const RECORD_ID = "d".repeat(64);
const MAILBOX_KEY = "e".repeat(64);

const NOW_MS = 1800000000000;
const NOW_US = NOW_MS * 1000;

const MAX_COUNTER = 4294967295;

const RESTRICTED = Object.freeze({
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
});

function load(name, dependencies = {}) {
  const file = `${DIR}/${name}.ts`;

  const result = ts.transpileModule(
    fs.readFileSync(file, "utf8"),
    {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    }
  );

  assert.equal(
    (result.diagnostics || []).filter(
      item => item.category === ts.DiagnosticCategory.Error
    ).length,
    0
  );

  const module = { exports: {} };

  const execute = vm.runInThisContext(
    `(function(require, module, exports) {
      ${result.outputText}
    })`,
    { filename: file }
  );

  execute(
    name => {
      if (name === "server-only") return {};

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies, name
        )
      ) return dependencies[name];

      throw new Error("Unexpected import: " + name);
    },
    module,
    module.exports
  );

  return module.exports;
}

const checkpointPolicy = load(
  "skipper-campaign-incoming-scan-checkpoint-policy"
);

const {
  planSkipperCampaignIncomingScanProgress: plan,
} = load(
  "skipper-campaign-incoming-scan-progress-policy",
  {
    "./skipper-campaign-incoming-scan-checkpoint-policy":
      checkpointPolicy,
  }
);

const normalize =
  checkpointPolicy.normalizeSkipperCampaignIncomingScanCheckpoint;

const derive =
  checkpointPolicy.deriveSkipperCampaignIncomingScanContinuation;

function checkpoint(overrides = {}) {
  return {
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    scanId: SCAN,
    mailboxKey: MAILBOX_KEY,
    agentId: "isolated-agent",
    authorizedBy: 7,
    scanState: "running",
    checkpointVersion: 2,
    lastRunId: RUN,
    activeRunId: RUN,

    conversationAfterReservationId: null,

    continuationReservationId: null,
    continuationThreadId: null,
    afterProviderMessageId: null,
    afterInternalDateMs: null,

    attemptReservationId: RES_A,
    attemptThreadId: "thread101",

    completedThreadCount: 0,
    examinedCount: 0,
    excludedCount: 0,
    contentNotConfirmedCount: 0,
    persistedCount: 0,

    outcomeCode: null,

    scanStartedAtUs: NOW_US - 10000,
    scanCompletedAtUs: null,
    updatedAtUs: NOW_US,

    ...overrides,
  };
}

function resumed(overrides = {}) {
  return checkpoint({
    checkpointVersion: 9,
    conversationAfterReservationId: RES_A,

    continuationReservationId: RES_B,
    continuationThreadId: "thread101",

    afterProviderMessageId: "incoming105",
    afterInternalDateMs: NOW_MS - 5000,

    attemptReservationId: RES_B,

    completedThreadCount: 1,
    examinedCount: 5,
    excludedCount: 4,
    persistedCount: 1,

    ...overrides,
  });
}

function attempt(
  previous = checkpoint(),
  overrides = {}
) {
  const before = normalize(previous);

  assert.ok(before);

  const continuation = derive(
    Object.freeze({
      ...before,
      attemptReservationId: null,
      attemptThreadId: null,
    }),
    RUN
  );

  assert.ok(continuation);

  return Object.freeze({
    status: "attempt_recorded",
    campaignRunId: RUN,
    checkpoint: before,
    reservationId: before.attemptReservationId,
    providerThreadId: before.attemptThreadId,

    conversationCursor:
      continuation.conversationCursor,

    candidateCursor:
      continuation.candidateCursor,

    attemptRecorded: true,
    commitConfirmed: true,

    ...RESTRICTED,
    ...overrides,
  });
}

function cursor(overrides = {}) {
  return Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    reservationId: RES_A,
    providerThreadId: "thread101",
    afterProviderMessageId: "incoming110",
    afterInternalDateMs: NOW_MS - 1000,
    ...overrides,
  });
}

function processing(overrides = {}) {
  return Object.freeze({
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    reservationId: RES_A,

    status: "complete",

    discovered: 0,
    examined: 0,
    excluded: 0,
    contentNotConfirmed: 0,
    persisted: 0,
    remaining: 0,

    persistedRecordId: null,
    nextCursor: null,

    discoveryConfirmed: true,
    persistenceCommitConfirmed: false,

    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    automaticRetryAllowed: false,

    ...overrides,
  });
}

function bounded(overrides = {}) {
  return processing({
    status: "bounded",
    discovered: 6,
    examined: 5,
    excluded: 5,
    remaining: 1,
    nextCursor: cursor(),
    ...overrides,
  });
}

function persistedBounded(overrides = {}) {
  return processing({
    status: "bounded",
    discovered: 3,
    examined: 2,
    excluded: 1,
    persisted: 1,
    remaining: 1,
    persistedRecordId: RECORD_ID,
    persistenceCommitConfirmed: true,
    nextCursor: cursor(),
    ...overrides,
  });
}

function assertRestricted(result) {
  assert.ok(result);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.before));
  assert.ok(Object.isFrozen(result.expected));

  assert.equal(result.progressPlanOnly, true);
  assert.equal(result.persistedEvidenceVerified, false);
  assert.equal(result.commitConfirmed, false);

  for (const key of Object.keys(RESTRICTED)) {
    assert.equal(result[key], false, key);
  }

  assert.notEqual(result.expected.scanState, "complete");
  assert.equal(result.expected.scanCompletedAtUs, null);

  assert.equal(
    result.expected.checkpointVersion,
    result.before.checkpointVersion + 1
  );

  assert.equal(
    result.expected.scanStartedAtUs,
    result.before.scanStartedAtUs
  );

  assert.equal(
    result.expected.updatedAtUs,
    result.before.updatedAtUs
  );

  assert.deepEqual(
    normalize(result.expected),
    result.expected
  );
}

test("empty conversation produces ready progress", () => {
  const result = plan(
    attempt(),
    processing()
  );

  assertRestricted(result);

  assert.equal(result.disposition, "ready");
  assert.equal(result.expected.scanState, "ready");
  assert.equal(result.expected.activeRunId, null);
  assert.equal(result.expected.completedThreadCount, 1);

  assert.equal(
    result.expected.conversationAfterReservationId,
    RES_A
  );

  assert.equal(result.expected.attemptReservationId, null);
  assert.equal(result.expected.attemptThreadId, null);
  assert.equal(result.expected.outcomeCode, "SCAN_THREAD_COMPLETE");
});

test("bounded progress retains partial conversation cursor", () => {
  const result = plan(
    attempt(),
    bounded()
  );

  assertRestricted(result);

  assert.equal(result.disposition, "ready");
  assert.equal(result.expected.examinedCount, 5);
  assert.equal(result.expected.excludedCount, 5);
  assert.equal(result.expected.completedThreadCount, 0);

  assert.equal(
    result.expected.continuationReservationId,
    RES_A
  );

  assert.equal(
    result.expected.afterProviderMessageId,
    "incoming110"
  );

  assert.equal(result.expected.attemptReservationId, null);
  assert.equal(result.expected.outcomeCode, "SCAN_BOUNDED");
});

test("bounded persistence retains exact evidence requirements", () => {
  const result = plan(
    attempt(),
    persistedBounded()
  );

  assertRestricted(result);

  assert.equal(result.persistedDelta, 1);
  assert.equal(result.persistedRecordId, RECORD_ID);

  assert.equal(
    result.persistedProviderMessageId,
    "incoming110"
  );

  assert.equal(
    result.persistedReceivedAtMs,
    NOW_MS - 1000
  );

  assert.equal(result.expected.persistedCount, 1);
  assert.equal(result.persistedEvidenceVerified, false);
});

test("completed persistence still requires independent evidence", () => {
  const result = plan(
    attempt(),
    processing({
      discovered: 1,
      examined: 1,
      persisted: 1,
      persistedRecordId: RECORD_ID,
      persistenceCommitConfirmed: true,
    })
  );

  assertRestricted(result);

  assert.equal(result.persistedDelta, 1);
  assert.equal(result.persistedRecordId, RECORD_ID);
  assert.equal(result.persistedProviderMessageId, null);
  assert.equal(result.persistedReceivedAtMs, null);
  assert.equal(result.expected.completedThreadCount, 1);
});

test("unconfirmed content retains review ownership", () => {
  const result = plan(
    attempt(),
    processing({
      discovered: 1,
      examined: 1,
      contentNotConfirmed: 1,
    })
  );

  assertRestricted(result);

  assert.equal(result.disposition, "review");
  assert.equal(result.expected.scanState, "review");
  assert.equal(result.expected.activeRunId, RUN);
  assert.equal(result.expected.attemptReservationId, RES_A);
  assert.equal(result.expected.attemptThreadId, "thread101");
  assert.equal(result.expected.contentNotConfirmedCount, 1);
  assert.equal(result.expected.completedThreadCount, 0);

  assert.equal(
    result.expected.conversationAfterReservationId,
    null
  );

  assert.equal(
    result.expected.outcomeCode,
    "SCAN_CONTENT_UNCONFIRMED"
  );
});

test("bounded unconfirmed content does not advance durable cursor", () => {
  const result = plan(
    attempt(),
    bounded({
      excluded: 4,
      contentNotConfirmed: 1,
    })
  );

  assertRestricted(result);

  assert.equal(result.disposition, "review");
  assert.equal(result.expected.activeRunId, RUN);
  assert.equal(result.expected.attemptReservationId, RES_A);
  assert.equal(result.expected.continuationReservationId, null);
  assert.equal(result.expected.afterProviderMessageId, null);
  assert.equal(result.expected.examinedCount, 5);
});

test("confirmed persistence plus unconfirmed content retains review", () => {
  const result = plan(
    attempt(),
    persistedBounded({
      excluded: 0,
      contentNotConfirmed: 1,
    })
  );

  assertRestricted(result);

  assert.equal(result.disposition, "review");
  assert.equal(result.expected.persistedCount, 1);
  assert.equal(result.expected.contentNotConfirmedCount, 1);
  assert.equal(result.persistedRecordId, RECORD_ID);
  assert.equal(result.expected.attemptReservationId, RES_A);
});

test("resumed examination accumulates only new counters", () => {
  const result = plan(
    attempt(resumed()),
    bounded({
      reservationId: RES_B,
      discovered: 11,

      nextCursor: cursor({
        reservationId: RES_B,
      }),
    })
  );

  assertRestricted(result);

  assert.equal(result.expected.examinedCount, 10);
  assert.equal(result.expected.excludedCount, 9);
  assert.equal(result.expected.persistedCount, 1);
  assert.equal(result.expected.completedThreadCount, 1);

  assert.equal(
    result.expected.conversationAfterReservationId,
    RES_A
  );

  assert.equal(
    result.expected.continuationReservationId,
    RES_B
  );
});

test("resumed completed conversation advances reservation cursor", () => {
  const result = plan(
    attempt(resumed()),
    processing({
      reservationId: RES_B,
      discovered: 6,
      examined: 1,
      excluded: 1,
    })
  );

  assertRestricted(result);

  assert.equal(result.expected.examinedCount, 6);
  assert.equal(result.expected.completedThreadCount, 2);

  assert.equal(
    result.expected.conversationAfterReservationId,
    RES_B
  );

  assert.equal(result.expected.continuationReservationId, null);
  assert.equal(result.expected.afterProviderMessageId, null);
  assert.equal(result.expected.attemptReservationId, null);
});

test("resumed cursor already at last candidate permits completion", () => {
  const result = plan(
    attempt(resumed()),
    processing({
      reservationId: RES_B,
      discovered: 5,
      examined: 0,
    })
  );

  assertRestricted(result);

  assert.equal(result.expected.examinedCount, 5);
  assert.equal(result.expected.completedThreadCount, 2);
});

test("resumed review preserves original continuation", () => {
  const result = plan(
    attempt(resumed()),
    processing({
      reservationId: RES_B,
      discovered: 6,
      examined: 1,
      contentNotConfirmed: 1,
    })
  );

  assertRestricted(result);

  assert.equal(result.disposition, "review");
  assert.equal(result.expected.activeRunId, RUN);
  assert.equal(result.expected.attemptReservationId, RES_B);

  assert.equal(
    result.expected.afterProviderMessageId,
    "incoming105"
  );

  assert.equal(
    result.expected.conversationAfterReservationId,
    RES_A
  );
});

for (const value of [
  null,
  undefined,
  false,
  true,
  1,
  "",
  [],
  {},
]) {
  test(`invalid attempt receipt: ${String(value)}`, () => {
    assert.equal(plan(value, processing()), null);
  });

  test(`invalid processing receipt: ${String(value)}`, () => {
    assert.equal(plan(attempt(), value), null);
  });
}

for (const [field, value] of [
  ["status", "claimed"],
  ["campaignRunId", OTHER_RUN],
  ["reservationId", RES_B],
  ["providerThreadId", "different-thread"],
  ["attemptRecorded", false],
  ["commitConfirmed", false],
  ["conversationCursor", cursor()],
  ["candidateCursor", cursor()],

  ...Object.keys(RESTRICTED).map(
    field => [field, true]
  ),
]) {
  test(`reject substituted attempt field: ${field}`, () => {
    assert.equal(
      plan(
        attempt(checkpoint(), { [field]: value }),
        processing()
      ),
      null
    );
  });
}

for (const [field, value] of [
  ["campaignRunId", OTHER_RUN],
  ["campaignRequestId", OTHER_RUN],
  ["authorityGeneration", OTHER_RUN],
  ["reservationId", RES_B],
  ["status", "ready"],
  ["discoveryConfirmed", false],
  ["persistenceCommitConfirmed", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["automaticRetryAllowed", true],
]) {
  test(`reject substituted processing field: ${field}`, () => {
    assert.equal(
      plan(
        attempt(),
        processing({ [field]: value })
      ),
      null
    );
  });
}

test("attempt version one is rejected", () => {
  assert.equal(
    plan(
      attempt(checkpoint({
        checkpointVersion: 1,
      })),
      processing()
    ),
    null
  );
});

test("maximum checkpoint version is rejected", () => {
  assert.equal(
    plan(
      attempt(checkpoint({
        checkpointVersion: Number.MAX_SAFE_INTEGER,
      })),
      processing()
    ),
    null
  );
});

for (const field of [
  "discovered",
  "examined",
  "excluded",
  "contentNotConfirmed",
  "persisted",
  "remaining",
]) {
  for (const value of [
    -1,
    -0,
    0.5,
    NaN,
    Infinity,
    "0",
    true,
    null,
    undefined,
  ]) {
    test(`reject malformed ${field}: ${String(value)}`, () => {
      assert.equal(
        plan(
          attempt(),
          processing({ [field]: value })
        ),
        null
      );
    });
  }
}

for (const overrides of [
  { discovered: 251 },

  {
    discovered: 6,
    examined: 6,
    excluded: 6,
  },

  {
    discovered: 2,
    examined: 2,
    persisted: 2,
    persistenceCommitConfirmed: true,
    persistedRecordId: RECORD_ID,
  },

  {
    discovered: 1,
    examined: 1,
    excluded: 0,
  },

  {
    discovered: 0,
    examined: 1,
    excluded: 1,
  },

  {
    discovered: 1,
    examined: 0,
  },

  {
    discovered: 0,
    remaining: 1,
  },

  {
    persisted: 0,
    persistedRecordId: RECORD_ID,
  },

  {
    status: "complete",
    nextCursor: cursor(),
  },
]) {
  test("invalid processing accounting is rejected", () => {
    assert.equal(
      plan(attempt(), processing(overrides)),
      null
    );
  });
}

for (const overrides of [
  { remaining: 0 },

  { nextCursor: null },

  {
    discovered: 2,
    examined: 1,
    excluded: 1,
    remaining: 1,
  },

  {
    discovered: 1,
    examined: 0,
    excluded: 0,
    remaining: 1,
  },
]) {
  test("invalid bounded stopping condition is rejected", () => {
    assert.equal(
      plan(attempt(), bounded(overrides)),
      null
    );
  });
}

for (const value of [
  null,
  "",
  "invalid",
  "D".repeat(64),
  "d".repeat(63),
  123,
]) {
  test(`invalid persisted record identity: ${String(value)}`, () => {
    assert.equal(
      plan(
        attempt(),
        persistedBounded({
          persistedRecordId: value,
        })
      ),
      null
    );
  });
}

test("persistence without committed confirmation is rejected", () => {
  assert.equal(
    plan(
      attempt(),
      persistedBounded({
        persistenceCommitConfirmed: false,
      })
    ),
    null
  );
});

for (const [field, value] of [
  ["campaignRunId", OTHER_RUN],
  ["campaignRequestId", OTHER_RUN],
  ["authorityGeneration", OTHER_RUN],
  ["reservationId", RES_B],
  ["providerThreadId", "different-thread"],
  ["afterProviderMessageId", ""],
  ["afterProviderMessageId", "invalid message"],
  ["afterProviderMessageId", "a".repeat(192)],
  ["afterInternalDateMs", 0],
  ["afterInternalDateMs", -1],
  ["afterInternalDateMs", "1800000000000"],
  ["afterInternalDateMs", Infinity],
]) {
  test(`reject invalid continuation field: ${field}`, () => {
    assert.equal(
      plan(
        attempt(),
        bounded({
          nextCursor: cursor({ [field]: value }),
        })
      ),
      null
    );
  });
}

for (const overrides of [
  {
    afterInternalDateMs: NOW_MS - 6000,
  },

  {
    afterInternalDateMs: NOW_MS - 5000,
    afterProviderMessageId: "incoming104",
  },

  {
    afterInternalDateMs: NOW_MS - 5000,
    afterProviderMessageId: "incoming105",
  },

  {
    afterInternalDateMs: NOW_MS - 1000,
    afterProviderMessageId: "incoming105",
  },
]) {
  test("resumed cursor cannot move backward or repeat", () => {
    assert.equal(
      plan(
        attempt(resumed()),
        bounded({
          reservationId: RES_B,
          discovered: 11,

          nextCursor: cursor({
            reservationId: RES_B,
            ...overrides,
          }),
        })
      ),
      null
    );
  });
}

test("chronological tie with later provider identity is accepted", () => {
  const result = plan(
    attempt(resumed()),
    bounded({
      reservationId: RES_B,
      discovered: 11,

      nextCursor: cursor({
        reservationId: RES_B,
        afterInternalDateMs: NOW_MS - 5000,
        afterProviderMessageId: "incoming106",
      }),
    })
  );

  assertRestricted(result);
});

test("resumed result requires previously discovered prefix", () => {
  assert.equal(
    plan(
      attempt(resumed()),
      processing({
        reservationId: RES_B,
      })
    ),
    null
  );
});

test("fresh attempt cannot conceal unexamined prefix", () => {
  assert.equal(
    plan(
      attempt(),
      processing({
        discovered: 2,
        examined: 1,
        excluded: 1,
      })
    ),
    null
  );
});

test("completed conversation count cannot overflow", () => {
  assert.equal(
    plan(
      attempt(checkpoint({
        completedThreadCount: MAX_COUNTER,
      })),
      processing()
    ),
    null
  );
});

test("cumulative examination counters cannot overflow", () => {
  assert.equal(
    plan(
      attempt(checkpoint({
        examinedCount: MAX_COUNTER,
        excludedCount: MAX_COUNTER,
      })),
      processing({
        discovered: 1,
        examined: 1,
        excluded: 1,
      })
    ),
    null
  );
});

test("cumulative persistence counters cannot overflow", () => {
  assert.equal(
    plan(
      attempt(checkpoint({
        examinedCount: MAX_COUNTER,
        persistedCount: MAX_COUNTER,
      })),
      processing({
        discovered: 1,
        examined: 1,
        persisted: 1,
        persistedRecordId: RECORD_ID,
        persistenceCommitConfirmed: true,
      })
    ),
    null
  );
});

test("maximum valid counter remains valid without increment", () => {
  const result = plan(
    attempt(checkpoint({
      examinedCount: MAX_COUNTER,
      excludedCount: MAX_COUNTER,
    })),
    processing()
  );

  assertRestricted(result);

  assert.equal(result.expected.examinedCount, MAX_COUNTER);
});

test("mutable attempt is rejected", () => {
  assert.equal(
    plan({ ...attempt() }, processing()),
    null
  );
});

test("mutable processor receipt is rejected", () => {
  assert.equal(
    plan(attempt(), { ...processing() }),
    null
  );
});

test("mutable cursor is rejected", () => {
  assert.equal(
    plan(
      attempt(),
      bounded({
        nextCursor: { ...cursor() },
      })
    ),
    null
  );
});

test("unexpected authority field is rejected", () => {
  assert.equal(
    plan(
      attempt(),
      processing({
        additionalAuthority: true,
      })
    ),
    null
  );
});

test("nonstandard processor prototype is rejected", () => {
  const value = Object.freeze(
    Object.assign(
      Object.create({ inheritedAuthority: true }),
      processing()
    )
  );

  assert.equal(plan(attempt(), value), null);
});

test("processor getter is never evaluated", () => {
  let accessed = false;

  const value = { ...processing() };

  Object.defineProperty(value, "examined", {
    enumerable: true,

    get() {
      accessed = true;
      return 0;
    },
  });

  assert.equal(
    plan(attempt(), Object.freeze(value)),
    null
  );

  assert.equal(accessed, false);
});

test("cursor getter is never evaluated", () => {
  let accessed = false;

  const value = { ...cursor() };

  Object.defineProperty(
    value,
    "afterProviderMessageId",
    {
      enumerable: true,

      get() {
        accessed = true;
        return "incoming110";
      },
    }
  );

  assert.equal(
    plan(
      attempt(),
      bounded({
        nextCursor: Object.freeze(value),
      })
    ),
    null
  );

  assert.equal(accessed, false);
});

test("progress plan cannot authorize handling or transmission", () => {
  const result = plan(
    attempt(),
    persistedBounded()
  );

  assertRestricted(result);

  assert.equal(result.progressPlanOnly, true);
  assert.equal(result.persistedEvidenceVerified, false);
  assert.equal(result.commitConfirmed, false);

  assert.equal(result.mailboxReadAuthorized, false);
  assert.equal(result.persistenceAuthorized, false);
  assert.equal(result.replyAuthorized, false);
  assert.equal(result.notificationAuthorized, false);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);
});

test("progress planning leaves original attempt unchanged", () => {
  const original = attempt();

  const before = JSON.stringify(original);

  assertRestricted(
    plan(original, bounded())
  );

  assert.equal(JSON.stringify(original), before);
  assert.equal(original.checkpoint.attemptReservationId, RES_A);
  assert.equal(original.checkpoint.scanState, "running");
});
