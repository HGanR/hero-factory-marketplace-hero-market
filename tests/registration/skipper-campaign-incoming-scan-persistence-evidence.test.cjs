const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const DIR = "src/lib/executive-agent";

const REQUEST = "11111111-1111-4111-8111-111111111111";
const GENERATION = "22222222-2222-4222-8222-222222222222";
const SCAN = "33333333-3333-4333-8333-333333333333";
const OTHER_RUN = "44444444-4444-4444-8444-444444444444";
const RUN = "55555555-5555-4555-8555-555555555555";

const REGISTRATION_ATTEMPT =
  "77777777-7777-4777-8777-777777777777";

const REGISTRATION_CLAIM =
  "88888888-8888-4888-8888-888888888888";

const RES_A = "skipper-" + "a".repeat(64);
const RES_B = "skipper-" + "b".repeat(64);

const MAILBOX_KEY = "e".repeat(64);
const MESSAGE = "incoming110";

const NOW_MS = 1800000000000;
const NOW_US = NOW_MS * 1000;
const NOW_SECONDS = NOW_MS / 1000;

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_DISCOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_THREAD_PROCESSING_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED",
];

const RESTRICTED = Object.freeze({
  mailboxReadAuthorized: false,
  persistenceAuthorized: false,
  replyAuthorized: false,
  notificationAuthorized: false,
  transmissionAuthorized: false,
  ownershipReleaseAllowed: false,
  automaticRetryAllowed: false,
});

const own = (value, key) =>
  Object.prototype.hasOwnProperty.call(value, key);

function compile(name) {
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

  return {
    file,
    code: result.outputText,
  };
}

function load(compiled, dependencies = {}, globals = {}) {
  const module = { exports: {} };

  const execute = vm.runInThisContext(
    `(function(require, module, exports, process, Date) {
      ${compiled.code}
    })`,
    { filename: compiled.file }
  );

  execute(
    name => {
      if (name === "server-only") return {};

      if (own(dependencies, name)) {
        return dependencies[name];
      }

      throw new Error("Unexpected import: " + name);
    },
    module,
    module.exports,
    globals.process || { env: {} },
    globals.Date || Date
  );

  return module.exports;
}

function sql(strings, ...values) {
  return {
    text: strings.join("?"),
    values,
  };
}

const ownership = load(
  compile("skipper-incoming-message-ownership"),
  {
    "node:crypto": crypto,
    "drizzle-orm": { sql },
  }
);

const checkpointPolicy = load(
  compile("skipper-campaign-incoming-scan-checkpoint-policy")
);

const progressPolicy = load(
  compile("skipper-campaign-incoming-scan-progress-policy"),
  {
    "./skipper-campaign-incoming-scan-checkpoint-policy":
      checkpointPolicy,
  }
);

const evidenceCode = compile(
  "skipper-campaign-incoming-scan-persistence-evidence"
);

const ID = ownership.deriveSkipperCampaignIncomingId(
  MAILBOX_KEY,
  MESSAGE
);

function scope(overrides = {}) {
  return Object.freeze({
    status: "selected",
    campaignRunId: RUN,
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    initialAuthorityGeneration: GENERATION,
    stage: "incoming_sync",

    authorizedBy: 7,
    authorizedAfter: NOW_SECONDS - 60,
    expiresAt: NOW_SECONDS + 3600,
    durationHours: 1,

    repliesEnabled: true,
    notificationsEnabled: true,

    scopeVerified: true,
    schedulerLockedInTransaction: true,

    incomingReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    commitConfirmed: false,

    ...overrides,
  });
}

function thread(overrides = {}) {
  return Object.freeze({
    reservationId: RES_A,
    registrationAttemptId: REGISTRATION_ATTEMPT,
    registrationClaimId: REGISTRATION_CLAIM,
    outreachRunId: OTHER_RUN,

    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    authorizedBy: 7,

    memberId: 11,
    recipientEmail: "member@example.test",

    providerMessageId: "outbound101",
    providerThreadId: "thread101",
    providerAcceptedAtMs: NOW_MS - 10000,

    ...overrides,
  });
}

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
    updatedAtUs: NOW_US - 5000,

    ...overrides,
  };
}

function attempt(previous = checkpoint(), overrides = {}) {
  const before =
    checkpointPolicy.normalizeSkipperCampaignIncomingScanCheckpoint(
      previous
    );

  assert.ok(before);

  const continuation =
    checkpointPolicy.deriveSkipperCampaignIncomingScanContinuation(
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
    afterProviderMessageId: MESSAGE,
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

    discovered: 1,
    examined: 1,
    excluded: 0,
    contentNotConfirmed: 0,
    persisted: 1,
    remaining: 0,

    persistedRecordId: ID,
    nextCursor: null,

    discoveryConfirmed: true,
    persistenceCommitConfirmed: true,

    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    automaticRetryAllowed: false,

    ...overrides,
  });
}

function noPersistence(overrides = {}) {
  return processing({
    discovered: 0,
    examined: 0,
    persisted: 0,
    persistedRecordId: null,
    persistenceCommitConfirmed: false,
    ...overrides,
  });
}

function bounded(overrides = {}) {
  return processing({
    status: "bounded",
    discovered: 2,
    remaining: 1,
    nextCursor: cursor(),
    ...overrides,
  });
}

function row(overrides = {}) {
  return {
    id: ID,
    mailboxKey: MAILBOX_KEY,
    agentId: "isolated-agent",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    incomingRunId: RUN,

    outboundReservationId: RES_A,
    registrationAttemptId: REGISTRATION_ATTEMPT,

    authorizedBy: 7,
    memberId: 11,

    providerMessageId: MESSAGE,
    providerThreadId: "thread101",
    originalProviderMessageId: "outbound101",

    receivedAtMs: NOW_MS - 1000,
    providerAcceptedAtMs: NOW_MS - 10000,

    encryptionBindingVersion: 1,
    contentVersion: 1,
    senderAddressMatched: 1,
    cryptographicAuthenticationVerified: 0,
    untrustedContent: 1,
    encryptedContentPresent: 1,

    createdAtUs: NOW_US - 1000,
    observedAtUs: NOW_US,

    ...overrides,
  };
}

function owner(overrides = {}) {
  return {
    mailboxKey: MAILBOX_KEY,
    agentId: "isolated-agent",
    providerMessageId: MESSAGE,
    providerThreadId: "thread101",

    ownerKind: "campaign",
    ownerRecordId: ID,
    campaignRequestId: REQUEST,
    ownershipVersion: 1,

    acquiredAtUs: NOW_US - 2000,
    observedAtUs: NOW_US + 1,

    ...overrides,
  };
}

function numericStrings(record) {
  return Object.fromEntries(
    Object.entries(record).map(
      ([key, value]) => [
        key,
        typeof value === "number"
          ? String(value)
          : value,
      ]
    )
  );
}

function harness(options = {}) {
  const controller = new AbortController();

  const env = {
    ADMIN_USERNAME: "executive-test",

    ...Object.fromEntries(
      FLAGS.map(flag => [flag, "true"])
    ),

    ...options.env,
  };

  const result = own(options, "processing")
    ? options.processing
    : processing();

  const state = {
    events: [],
    queries: [],
    now: NOW_MS,

    registrationEnabled:
      options.registrationEnabled !== false,
  };

  const transaction = {
    async execute(query) {
      state.queries.push(query);

      let kind;

      if (
        /FROM\s+skipper_campaign_incoming_correspondence\b/i
          .test(query.text)
      ) {
        kind = "correspondence";
      } else if (
        /FROM\s+skipper_incoming_message_ownership\b/i
          .test(query.text)
      ) {
        kind = "ownership";
      } else {
        throw new Error("Unexpected SQL operation");
      }

      state.events.push(kind);

      if (options.abortAt === kind) {
        controller.abort();
      }

      if (options.failAt === kind) {
        throw new Error("SIMULATED_STORAGE_FAILURE");
      }

      if (options.onEvent) {
        options.onEvent(kind, {
          state,
          env,
          controller,
        });
      }

      if (kind === "correspondence") {
        return [
          own(options, "rows")
            ? options.rows
            : result?.persisted === 1
              ? [row()]
              : [],
          [],
        ];
      }

      return [
        own(options, "owners")
          ? options.owners
          : [owner()],
        [],
      ];
    },
  };

  const {
    inspectLockedSkipperCampaignIncomingScanPersistenceEvidence:
      inspect,
  } = load(
    evidenceCode,
    {
      "drizzle-orm": { sql },

      "./skipper-campaign-registration-claim": {
        campaignRegistrationEnabled() {
          return state.registrationEnabled;
        },
      },

      "./skipper-incoming-message-ownership":
        ownership,

      "./skipper-campaign-incoming-scan-progress-policy":
        progressPolicy,
    },
    {
      process: { env },

      Date: class extends Date {
        static now() {
          return state.now;
        }
      },
    }
  );

  return {
    state,
    controller,

    run() {
      return inspect(
        transaction,

        own(options, "attempt")
          ? options.attempt
          : attempt(),

        result,

        own(options, "scope")
          ? options.scope
          : scope(),

        own(options, "thread")
          ? options.thread
          : thread(),

        controller.signal
      );
    },
  };
}

function assertEvidence(evidence, count) {
  assert.ok(Object.isFrozen(evidence));

  assert.equal(evidence.campaignRunId, RUN);
  assert.equal(evidence.campaignRequestId, REQUEST);
  assert.equal(evidence.authorityGeneration, GENERATION);
  assert.equal(evidence.scanId, SCAN);

  assert.equal(evidence.persistedCount, count);
  assert.equal(evidence.evidenceCheckedInTransaction, true);
  assert.equal(evidence.persistedEvidenceVerified, true);
  assert.equal(evidence.commitConfirmed, false);

  for (const key of Object.keys(RESTRICTED)) {
    assert.equal(evidence[key], false, key);
  }
}

test("confirmed persistence verifies exact ownership", async () => {
  const h = harness();
  const evidence = await h.run();

  assertEvidence(evidence, 1);

  assert.equal(evidence.persistedRecordId, ID);
  assert.equal(evidence.providerMessageId, MESSAGE);
  assert.equal(evidence.receivedAtMs, NOW_MS - 1000);
  assert.equal(evidence.checkpointVersion, 2);

  assert.deepEqual(h.state.events, [
    "correspondence",
    "ownership",
  ]);
});

test("zero persistence is confirmed by an empty run lookup", async () => {
  const h = harness({
    processing: noPersistence(),
  });

  const evidence = await h.run();

  assertEvidence(evidence, 0);

  assert.equal(evidence.persistedRecordId, null);
  assert.equal(evidence.providerMessageId, null);
  assert.equal(evidence.receivedAtMs, null);

  assert.deepEqual(h.state.events, [
    "correspondence",
  ]);
});

test("bounded persistence binds exact candidate cursor", async () => {
  const h = harness({
    processing: bounded(),
  });

  const evidence = await h.run();

  assertEvidence(evidence, 1);
  assert.equal(evidence.providerMessageId, MESSAGE);
  assert.equal(evidence.receivedAtMs, NOW_MS - 1000);
});

test("review outcome can verify its known persistence", async () => {
  const h = harness({
    processing: processing({
      discovered: 2,
      examined: 2,
      contentNotConfirmed: 1,
    }),
  });

  assertEvidence(await h.run(), 1);
});

test("review outcome confirms an empty persisted count", async () => {
  const h = harness({
    processing: noPersistence({
      discovered: 1,
      examined: 1,
      contentNotConfirmed: 1,
    }),
  });

  assertEvidence(await h.run(), 0);
});

test("canonical driver numeric strings are accepted", async () => {
  const h = harness({
    rows: [numericStrings(row())],
    owners: [numericStrings(owner())],
  });

  assertEvidence(await h.run(), 1);
});

test("run lookup cannot hide other reservation records", async () => {
  const h = harness({
    rows: [
      row(),
      row({
        outboundReservationId: RES_B,
      }),
    ],
  });

  await assert.rejects(() => h.run());

  assert.deepEqual(h.state.events, ["correspondence"]);
});

test("unexpected storage prevents zero-persistence confirmation", async () => {
  const h = harness({
    processing: noPersistence(),
    rows: [row()],
  });

  await assert.rejects(() => h.run());

  assert.deepEqual(h.state.events, ["correspondence"]);
});

for (const rows of [
  [],
  null,
  false,
  {},
  [null],
  [[]],
  [42],
  [row(), row()],
]) {
  test("reject missing or ambiguous correspondence rows", async () => {
    const h = harness({ rows });

    await assert.rejects(() => h.run());

    assert.equal(h.state.queries.length, 1);
  });
}

for (const owners of [
  [],
  null,
  false,
  {},
  [null],
  [[]],
  [42],
  [owner(), owner()],
]) {
  test("reject missing or ambiguous ownership rows", async () => {
    const h = harness({ owners });

    await assert.rejects(() => h.run());

    assert.equal(h.state.queries.length, 2);
  });
}

for (const [field, value] of [
  ["id", "a".repeat(64)],
  ["mailboxKey", "b".repeat(64)],
  ["agentId", "different-agent"],
  ["campaignRequestId", OTHER_RUN],
  ["authorityGeneration", OTHER_RUN],
  ["incomingRunId", OTHER_RUN],
  ["outboundReservationId", RES_B],
  ["registrationAttemptId", REGISTRATION_CLAIM],
  ["authorizedBy", 8],
  ["authorizedBy", "07"],
  ["memberId", 12],
  ["memberId", true],
  ["providerThreadId", "different-thread"],
  ["providerMessageId", "invalid message"],
  ["originalProviderMessageId", "different-outbound"],
  ["providerAcceptedAtMs", NOW_MS - 9999],
  ["encryptionBindingVersion", 2],
  ["contentVersion", 2],
  ["senderAddressMatched", 0],
  ["cryptographicAuthenticationVerified", 1],
  ["untrustedContent", 0],
  ["encryptedContentPresent", 0],
  ["encryptedContentPresent", true],
  ["createdAtUs", NOW_US - 6000],
  ["createdAtUs", NOW_US + 1],
  ["observedAtUs", NOW_US - 2000],
  ["receivedAtMs", NOW_MS - 10000],
  ["receivedAtMs", NOW_MS + 1],
  ["receivedAtMs", NOW_MS],
]) {
  test(`reject conflicting correspondence evidence: ${field}`, async () => {
    const h = harness({
      rows: [row({ [field]: value })],
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.queries.length, 1);
  });
}

for (const [field, value] of [
  ["mailboxKey", "f".repeat(64)],
  ["agentId", "different-agent"],
  ["providerMessageId", "different-message"],
  ["providerThreadId", "different-thread"],
  ["ownerKind", "legacy"],
  ["ownerRecordId", "f".repeat(64)],
  ["campaignRequestId", OTHER_RUN],
  ["campaignRequestId", null],
  ["ownershipVersion", 2],
  ["ownershipVersion", true],
  ["acquiredAtUs", NOW_US - 6000],
  ["acquiredAtUs", NOW_US],
  ["observedAtUs", NOW_US - 1000],
]) {
  test(`reject conflicting registry ownership: ${field}`, async () => {
    const h = harness({
      owners: [owner({ [field]: value })],
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.queries.length, 2);
  });
}

for (const field of Object.keys(row())) {
  test(`missing correspondence field: ${field}`, async () => {
    const changed = row();
    delete changed[field];

    const h = harness({
      rows: [changed],
    });

    await assert.rejects(() => h.run());
  });
}

for (const field of Object.keys(owner())) {
  test(`missing ownership field: ${field}`, async () => {
    const changed = owner();
    delete changed[field];

    const h = harness({
      owners: [changed],
    });

    await assert.rejects(() => h.run());
  });
}

test("unprojected correspondence content is rejected", async () => {
  const h = harness({
    rows: [
      row({
        contentEncrypted: "unexpected-content",
      }),
    ],
  });

  await assert.rejects(() => h.run());
});

test("unprojected ownership fields are rejected", async () => {
  const h = harness({
    owners: [
      owner({
        transmissionAuthorized: true,
      }),
    ],
  });

  await assert.rejects(() => h.run());
});

test("correspondence field accessor is never evaluated", async () => {
  let accessed = false;

  const changed = row();

  Object.defineProperty(changed, "id", {
    enumerable: true,

    get() {
      accessed = true;
      return ID;
    },
  });

  const h = harness({
    rows: [changed],
  });

  await assert.rejects(() => h.run());

  assert.equal(accessed, false);
});

test("ownership field accessor is never evaluated", async () => {
  let accessed = false;

  const changed = owner();

  Object.defineProperty(changed, "ownerRecordId", {
    enumerable: true,

    get() {
      accessed = true;
      return ID;
    },
  });

  const h = harness({
    owners: [changed],
  });

  await assert.rejects(() => h.run());

  assert.equal(accessed, false);
});

test("matching fabricated record ID cannot replace deterministic ID", async () => {
  const fabricated = "f".repeat(64);

  const h = harness({
    processing: processing({
      persistedRecordId: fabricated,
    }),

    rows: [
      row({ id: fabricated }),
    ],

    owners: [
      owner({ ownerRecordId: fabricated }),
    ],
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.queries.length, 1);
});

test("persisted inbound message cannot equal original outbound", async () => {
  const original = "outbound101";

  const id =
    ownership.deriveSkipperCampaignIncomingId(
      MAILBOX_KEY,
      original
    );

  const h = harness({
    processing: processing({
      persistedRecordId: id,
    }),

    rows: [
      row({
        id,
        providerMessageId: original,
      }),
    ],
  });

  await assert.rejects(() => h.run());
});

test("bounded persistence cannot substitute a different message", async () => {
  const otherMessage = "different-incoming";

  const id =
    ownership.deriveSkipperCampaignIncomingId(
      MAILBOX_KEY,
      otherMessage
    );

  const h = harness({
    processing: bounded({
      persistedRecordId: id,
    }),

    rows: [
      row({
        id,
        providerMessageId: otherMessage,
      }),
    ],
  });

  await assert.rejects(() => h.run());
});

test("bounded persistence must match exact received timestamp", async () => {
  const h = harness({
    processing: bounded(),

    rows: [
      row({
        receivedAtMs: NOW_MS - 999,
      }),
    ],
  });

  await assert.rejects(() => h.run());
});

test("bounded cursor cannot predate provider acceptance", async () => {
  const h = harness({
    processing: bounded({
      nextCursor: cursor({
        afterInternalDateMs: NOW_MS - 10000,
      }),
    }),
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.queries.length, 0);
});

test("bounded cursor cannot be in the future", async () => {
  const h = harness({
    processing: bounded({
      nextCursor: cursor({
        afterInternalDateMs: NOW_MS + 1,
      }),
    }),
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.queries.length, 0);
});

function resumedCheckpoint(overrides = {}) {
  return checkpoint({
    checkpointVersion: 9,

    conversationAfterReservationId: RES_A,

    continuationReservationId: RES_B,
    continuationThreadId: "thread101",

    afterProviderMessageId: "incoming100",
    afterInternalDateMs: NOW_MS - 5000,

    attemptReservationId: RES_B,

    examinedCount: 1,
    excludedCount: 1,

    ...overrides,
  });
}

test("resumed persistence follows existing cursor", async () => {
  const h = harness({
    attempt: attempt(resumedCheckpoint()),

    processing: processing({
      reservationId: RES_B,
      discovered: 2,
    }),

    thread: thread({
      reservationId: RES_B,
    }),

    rows: [
      row({
        outboundReservationId: RES_B,
      }),
    ],
  });

  const evidence = await h.run();

  assertEvidence(evidence, 1);
  assert.equal(evidence.reservationId, RES_B);
  assert.equal(evidence.checkpointVersion, 9);
});

test("resumed persistence cannot move before durable cursor", async () => {
  const h = harness({
    attempt: attempt(resumedCheckpoint()),

    processing: processing({
      reservationId: RES_B,
      discovered: 2,
    }),

    thread: thread({
      reservationId: RES_B,
    }),

    rows: [
      row({
        outboundReservationId: RES_B,
        receivedAtMs: NOW_MS - 6000,
      }),
    ],
  });

  await assert.rejects(() => h.run());
});

test("resumed persistence cannot repeat previous message", async () => {
  const repeated = "incoming100";

  const id =
    ownership.deriveSkipperCampaignIncomingId(
      MAILBOX_KEY,
      repeated
    );

  const h = harness({
    attempt: attempt(resumedCheckpoint()),

    processing: processing({
      reservationId: RES_B,
      discovered: 2,
      persistedRecordId: id,
    }),

    thread: thread({
      reservationId: RES_B,
    }),

    rows: [
      row({
        id,
        providerMessageId: repeated,
        outboundReservationId: RES_B,
      }),
    ],
  });

  await assert.rejects(() => h.run());
});

for (const [field, value] of [
  ["status", "none"],
  ["stage", "incoming_replies"],
  ["campaignRunId", OTHER_RUN],
  ["campaignRequestId", OTHER_RUN],
  ["authorityGeneration", OTHER_RUN],
  ["authorizedBy", 8],
  ["scopeVerified", false],
  ["schedulerLockedInTransaction", false],
  ["incomingReadAuthorized", true],
  ["replyAuthorized", true],
  ["notificationAuthorized", true],
  ["transmissionAuthorized", true],
  ["ownershipReleaseAllowed", true],
  ["commitConfirmed", true],
  ["authorizedAfter", NOW_SECONDS + 1],
  ["expiresAt", NOW_SECONDS],
]) {
  test(`invalid locked scope: ${field}`, async () => {
    const h = harness({
      scope: scope({ [field]: value }),
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.queries.length, 0);
  });
}

for (const [field, value] of [
  ["campaignRequestId", OTHER_RUN],
  ["authorityGeneration", OTHER_RUN],
  ["authorizedBy", 8],
  ["reservationId", RES_B],
  ["providerThreadId", "different-thread"],
  ["providerMessageId", "invalid message"],
  ["registrationAttemptId", "invalid"],
  ["memberId", 0],
  ["memberId", "11"],
  ["providerAcceptedAtMs", NOW_MS + 1],
  ["providerAcceptedAtMs", (NOW_SECONDS - 61) * 1000],
]) {
  test(`invalid locked conversation: ${field}`, async () => {
    const h = harness({
      thread: thread({ [field]: value }),
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.queries.length, 0);
  });
}

for (const flag of FLAGS) {
  test(`disabled evidence flag: ${flag}`, async () => {
    const h = harness({
      env: { [flag]: "false" },
    });

    await assert.rejects(() => h.run());

    assert.equal(h.state.queries.length, 0);
  });
}

test("disabled registration blocks evidence inspection", async () => {
  const h = harness({
    registrationEnabled: false,
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.queries.length, 0);
});

test("unknown processing outcome performs no evidence lookup", async () => {
  const h = harness({
    processing: null,
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.queries.length, 0);
});

test("uncommitted attempt performs no evidence lookup", async () => {
  const h = harness({
    attempt: attempt(checkpoint(), {
      commitConfirmed: false,
    }),
  });

  await assert.rejects(() => h.run());

  assert.equal(h.state.queries.length, 0);
});

test("pre-cancellation prevents evidence lookup", async () => {
  const h = harness();

  h.controller.abort();

  await assert.rejects(() => h.run());

  assert.equal(h.state.queries.length, 0);
});

for (const boundary of [
  "correspondence",
  "ownership",
]) {
  test(`evidence cancellation at ${boundary}`, async () => {
    const h = harness({
      abortAt: boundary,
    });

    await assert.rejects(() => h.run());
  });

  test(`storage failure at ${boundary} is not retried`, async () => {
    const h = harness({
      failAt: boundary,
    });

    await assert.rejects(() => h.run());

    assert.equal(
      h.state.events.filter(
        name => name === boundary
      ).length,
      1
    );
  });

  test(`feature flag drift at ${boundary}`, async () => {
    const h = harness({
      onEvent(name, context) {
        if (name === boundary) {
          context.env[
            "SKIPPER_CAMPAIGN_INCOMING_SCAN_CHECKPOINT_ENABLED"
          ] = "false";
        }
      },
    });

    await assert.rejects(() => h.run());
  });

  test(`administrator drift at ${boundary}`, async () => {
    const h = harness({
      onEvent(name, context) {
        if (name === boundary) {
          context.env.ADMIN_USERNAME = "different-admin";
        }
      },
    });

    await assert.rejects(() => h.run());
  });

  test(`authority expiration at ${boundary}`, async () => {
    const h = harness({
      onEvent(name, context) {
        if (name === boundary) {
          context.state.now =
            (NOW_SECONDS + 3601) * 1000;
        }
      },
    });

    await assert.rejects(() => h.run());
  });
}

test("exact SQL identity is parameterized", async () => {
  const h = harness();

  await h.run();

  assert.deepEqual(
    h.state.queries[0].values,
    [RUN]
  );

  assert.deepEqual(
    h.state.queries[1].values,
    [MAILBOX_KEY, MESSAGE]
  );

  for (const query of h.state.queries) {
    assert.match(query.text, /^\s*SELECT\b/i);
    assert.match(query.text, /FOR\s+UPDATE/i);
    assert.match(query.text, /LIMIT\s+2/i);

    assert.doesNotMatch(
      query.text,
      /\b(?:INSERT INTO|DELETE FROM|UPDATE skipper_)\b/i
    );
  }
});

test("run lookup does not filter out unexpected campaign records", async () => {
  const h = harness();

  await h.run();

  const query = h.state.queries[0];

  const where = query.text.split(/\bWHERE\b/i)[1];

  assert.match(where, /incomingRunId\s*=\s*\?/i);

  assert.doesNotMatch(
    where,
    /campaignRequestId|outboundReservationId|authorityGeneration/
  );
});

test("encrypted content is checked only for storage presence", async () => {
  const h = harness();

  const evidence = await h.run();

  assert.match(
    h.state.queries[0].text,
    /CHAR_LENGTH\(contentEncrypted\)\s*>\s*0/
  );

  assert.doesNotMatch(
    h.state.queries[0].text,
    /^\s*contentEncrypted\s*,/m
  );

  const serialized = JSON.stringify(evidence);

  assert.ok(!serialized.includes("contentEncrypted"));
  assert.ok(!serialized.includes("member@example.test"));
  assert.ok(!serialized.includes("outbound101"));
});

test("staged schema contains exact incoming run index", () => {
  const schema = fs.readFileSync(
    "scripts/sql/skipper-campaign-incoming-correspondence-staged.sql",
    "utf8"
  );

  assert.match(
    schema,
    /KEY\s+idx_skipper_campaign_incoming_run\s*\(\s*incomingRunId\s*\)/i
  );

  assert.doesNotMatch(
    schema,
    /\bDROP\s+TABLE\b|\bDELETE\s+FROM\b|\bTRUNCATE\b/i
  );
});
