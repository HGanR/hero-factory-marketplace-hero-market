const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const runId =
  "55555555-5555-4555-8555-555555555555";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const authorityGeneration =
  "11111111-1111-4111-8111-111111111111";

const claimId =
  "33333333-3333-4333-8333-333333333333";

const attemptId =
  "66666666-6666-4666-8666-666666666666";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const first = Object.freeze({
  campaignRequestId,
  memberId: 7,
  recipientEmail: "first@example.test"
});

const second = Object.freeze({
  campaignRequestId,
  memberId: 8,
  recipientEmail: "second@example.test"
});

const third = Object.freeze({
  campaignRequestId,
  memberId: 9,
  recipientEmail: "third@example.test"
});

const candidates = Object.freeze([
  first,
  second,
  third
]);

function validGeneration(value) {
  return typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
      .test(value);
}

function claimFor(candidate = first) {
  return Object.freeze({
    campaignRunId: runId,
    campaignRequestId,
    memberId: candidate.memberId,
    recipientEmail: candidate.recipientEmail,
    authorityGeneration,
    authorizedBy: 1,
    claimId
  });
}

function reservationFor(memberId) {
  return "skipper-" +
    crypto.createHash("sha256")
      .update(JSON.stringify([
        memberId,
        "initial"
      ]))
      .digest("hex");
}

function acceptedFor(authority) {
  return Object.freeze({
    reservationId:
      reservationFor(authority.memberId),
    attemptId,
    campaignRunId: authority.campaignRunId,
    campaignRequestId: authority.campaignRequestId,
    authorityGeneration: authority.authorityGeneration,
    registrationClaimId: authority.registrationClaimId,
    memberId: authority.memberId,
    messageDigest: "a".repeat(64),
    providerMessageId: "mock-message-123",
    providerThreadId: "mock-thread-456",
    journalVersion: 1,
    campaignMetadataVersion: 2,
    attemptStatus: "provider_accepted",
    notificationStatus: "SENT",
    queueStatus: "sent",
    commitConfirmed: true,
    transmissionAuthorized: false,
    automaticRetryAllowed: false,
    ownershipReleaseAllowed: false
  });
}

const accepted = acceptedFor({
  ...first,
  campaignRunId: runId,
  authorityGeneration,
  registrationClaimId: claimId
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-registration-delivery.ts"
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

  const calls = {
    discovery: [],
    claim: [],
    normalize: [],
    execute: []
  };

  const state = {
    enabled: options.enabled !== false
  };

  const env = {
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED:
      Object.hasOwn(options, "providerEnabled")
        ? options.providerEnabled
        : "true"
  };

  function step(name) {
    events.push(name);

    options.after?.(
      name,
      state,
      env,
      calls
    );

    if (options.errorAt === name) {
      throw new Error(
        "Simulated failure: " + name
      );
    }
  }

  const deps = {
    "server-only": {},
    "node:crypto": crypto,

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration:
        validGeneration
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled:
        () => state.enabled,

      async claimSkipperCampaignRegistration(
        ...args
      ) {
        const index = calls.claim.length;

        calls.claim.push(args);

        step("claim");

        if (
          options.claimErrorAt === index
        ) {
          throw new Error(
            "Claim outcome uncertain"
          );
        }

        if (options.claims) {
          return options.claims[index];
        }

        if (Object.hasOwn(options, "claim")) {
          return options.claim;
        }

        return claimFor({
          memberId: args[2],
          recipientEmail: args[3]
        });
      }
    },

    "./skipper-campaign-registration-candidates": {
      async listSkipperCampaignCandidates(
        ...args
      ) {
        calls.discovery.push(args);

        step("discover");

        return Object.hasOwn(
          options,
          "candidates"
        )
          ? options.candidates
          : candidates;
      }
    },

    "./skipper-campaign-active-transmission-authority": {
      normalizeSkipperCampaignActiveTransmissionAuthority(
        value
      ) {
        calls.normalize.push(value);

        step("normalize");

        if (
          Object.hasOwn(options, "normalized")
        ) {
          return options.normalized;
        }

        if (
          !value ||
          typeof value !== "object"
        ) return null;

        const ids = [
          value.campaignRunId,
          value.campaignRequestId,
          value.authorityGeneration,
          value.registrationClaimId
        ];

        if (
          !ids.every(validGeneration) ||
          new Set(ids).size !== 4 ||

          !Number.isSafeInteger(value.adminUserId) ||
          value.adminUserId <= 0 ||
          value.adminUserId > 2147483647 ||

          value.approvalId !==
            "standing-" + value.registrationClaimId ||

          !Number.isSafeInteger(value.memberId) ||
          value.memberId <= 0 ||

          typeof value.recipientEmail !== "string"
        ) return null;

        return Object.freeze({
          ...value
        });
      }
    },

    "./skipper-campaign-single-transmission": {
      async executeSkipperCampaignSingleTransmission(
        ...args
      ) {
        calls.execute.push(args);

        step("execute");

        return Object.hasOwn(options, "result")
          ? options.result
          : acceptedFor(args[0]);
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    process: { env },

    // No real network transport is available.
    fetch() {
      throw new Error(
        "Unexpected network request"
      );
    },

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
    events,
    calls,
    state,
    env,

    run(
      executionId = runId,
      requestId = campaignRequestId,
      signal
    ) {
      return module.exports
        .deliverSkipperCampaignRegistration(
          executionId,
          requestId,
          Object.hasOwn(options, "expectedGeneration")
            ? options.expectedGeneration
            : authorityGeneration,
          Object.hasOwn(options, "expectedAuthorizedBy")
            ? options.expectedAuthorizedBy
            : 1,
          signal
        );
    }
  };
}

function checkSummary(
  actual,
  discovered,
  blocked,
  sent,
  review
) {
  assert.equal(
    Object.isFrozen(actual),
    true
  );

  assert.deepEqual(
    { ...actual },
    {
      discovered,
      blocked,
      sent,
      review
    }
  );
}

test("one confirmed campaign recipient completes worker", async () => {
  const f = fixture();

  const result = await f.run();

  checkSummary(result, 3, 0, 1, 0);

  assert.deepEqual(f.events, [
    "discover",
    "claim",
    "normalize",
    "execute"
  ]);

  assert.equal(f.calls.claim.length, 1);
  assert.equal(f.calls.execute.length, 1);

  const authority = f.calls.execute[0][0];

  assert.equal(authority.campaignRunId, runId);
  assert.equal(
    authority.campaignRequestId,
    campaignRequestId
  );
  assert.equal(
    authority.authorityGeneration,
    authorityGeneration
  );
  assert.equal(
    authority.registrationClaimId,
    claimId
  );
  assert.equal(authority.adminUserId, 1);
  assert.equal(
    authority.approvalId,
    "standing-" + claimId
  );
  assert.equal(authority.memberId, first.memberId);
  assert.equal(
    authority.recipientEmail,
    first.recipientEmail
  );
});

test("unclaimable candidate may be skipped safely", async () => {
  const f = fixture({
    claims: [
      null,
      claimFor(second)
    ]
  });

  checkSummary(
    await f.run(),
    3, 1, 1, 0
  );

  assert.equal(f.calls.claim.length, 2);
  assert.equal(f.calls.execute.length, 1);

  assert.equal(
    f.calls.execute[0][0].memberId,
    second.memberId
  );
});

test("all unavailable claims produce blocked count", async () => {
  const f = fixture({
    claims: [null, null, null]
  });

  checkSummary(
    await f.run(),
    3, 3, 0, 0
  );

  assert.equal(f.calls.execute.length, 0);
});

test("empty campaign queue performs no claim", async () => {
  const f = fixture({
    candidates: []
  });

  checkSummary(
    await f.run(),
    0, 0, 0, 0
  );

  assert.equal(f.calls.claim.length, 0);
});

test("disabled campaign performs no discovery", async () => {
  const f = fixture({
    enabled: false
  });

  checkSummary(
    await f.run(),
    0, 0, 0, 0
  );

  assert.equal(f.events.length, 0);
});

for (const providerEnabled of [
  undefined,
  "",
  "false",
  "TRUE",
  "1"
]) {
  test(
    "provider activation must be explicit: " +
      String(providerEnabled),
    async () => {
      const f = fixture({
        providerEnabled
      });

      checkSummary(
        await f.run(),
        0, 0, 0, 0
      );

      assert.equal(f.events.length, 0);
    }
  );
}

for (const value of [
  null,
  "",
  "invalid",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid run prevents discovery", async () => {
    const f = fixture();

    await assert.rejects(
      () => f.run(value),
      /CAMPAIGN_DELIVERY_IDENTITY_INVALID/
    );

    assert.equal(
      f.calls.discovery.length,
      0
    );
  });

  test("invalid campaign prevents discovery", async () => {
    const f = fixture();

    await assert.rejects(
      () => f.run(runId, value),
      /CAMPAIGN_DELIVERY_IDENTITY_INVALID/
    );

    assert.equal(
      f.calls.discovery.length,
      0
    );
  });
}

test("campaign and execution identity cannot collide", async () => {
  const f = fixture();

  await assert.rejects(
    () => f.run(runId, runId),
    /CAMPAIGN_DELIVERY_IDENTITY_INVALID/
  );

  assert.equal(f.calls.discovery.length, 0);
});

for (const value of [
  null,
  undefined,
  {},
  true,
  "invalid",
  Array.from(
    { length: 11 },
    (_, i) => ({
      campaignRequestId,
      memberId: i + 20,
      recipientEmail: `member${i}@example.test`
    })
  )
]) {
  test("invalid or oversized batch prevents claims", async () => {
    const f = fixture({
      candidates: value
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_DELIVERY_CANDIDATES_INVALID/
    );

    assert.equal(f.calls.claim.length, 0);
  });
}

for (const value of [
  null,
  [],
  {},
  123,
  { ...first, campaignRequestId: otherId },
  { ...first, memberId: true },
  { ...first, memberId: "7" },
  { ...first, memberId: 0 },
  { ...first, memberId: -1 },
  { ...first, memberId: 1.5 },
  { ...first, recipientEmail: null },
  { ...first, recipientEmail: "invalid" },
  { ...first, recipientEmail: "First@example.test" },
  { ...first, recipientEmail: " first@example.test" },
  { ...first, recipientEmail: "first@example.test\n" },
  { ...first, unexpected: true }
]) {
  test("invalid candidate anywhere in batch prevents all claims", async () => {
    const f = fixture({
      candidates: [
        first,
        value
      ]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_DELIVERY_CANDIDATE_INVALID/
    );

    assert.equal(f.calls.claim.length, 0);
    assert.equal(f.calls.execute.length, 0);
  });
}

test("duplicate member prevents batch execution", async () => {
  const f = fixture({
    candidates: [
      first,
      {
        ...second,
        memberId: first.memberId
      }
    ]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_DELIVERY_CANDIDATE_DUPLICATE/
  );

  assert.equal(f.calls.claim.length, 0);
});

test("duplicate address prevents batch execution", async () => {
  const f = fixture({
    candidates: [
      first,
      {
        ...second,
        recipientEmail: first.recipientEmail
      }
    ]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_DELIVERY_CANDIDATE_DUPLICATE/
  );

  assert.equal(f.calls.claim.length, 0);
});

test("candidate getter is not invoked", async () => {
  let invoked = false;

  const candidate = {
    ...first
  };

  Object.defineProperty(
    candidate,
    "recipientEmail",
    {
      enumerable: true,

      get() {
        invoked = true;
        return first.recipientEmail;
      }
    }
  );

  const f = fixture({
    candidates: [candidate]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_DELIVERY_CANDIDATE_INVALID/
  );

  assert.equal(invoked, false);
  assert.equal(f.calls.claim.length, 0);
});

test("candidate batch is snapshotted before first claim", async () => {
  const mutableSecond = {
    ...second
  };

  const f = fixture({
    candidates: [
      { ...first },
      mutableSecond
    ],

    claims: [
      null,
      claimFor(second)
    ],

    after(name, state, env, calls) {
      if (
        name === "claim" &&
        calls.claim.length === 1
      ) {
        mutableSecond.recipientEmail =
          "substituted@example.test";

        mutableSecond.memberId = 123;
      }
    }
  });

  checkSummary(
    await f.run(),
    2, 1, 1, 0
  );

  assert.equal(
    f.calls.claim[1][2],
    second.memberId
  );

  assert.equal(
    f.calls.claim[1][3],
    second.recipientEmail
  );
});

for (const patch of [
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { memberId: 8 },
  { recipientEmail: "other@example.test" },
  { authorityGeneration: null },
  { authorityGeneration: runId },
  { authorizedBy: 0 },
  { authorizedBy: "1" },
  { authorizedBy: 2147483648 },
  { claimId: null },
  { claimId: "invalid" },
  { claimId: runId },
  { claimId: campaignRequestId },
  { claimId: authorityGeneration }
]) {
  test(
    "substituted claim stops the worker: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        claim: {
          ...claimFor(),
          ...patch
        }
      });

      checkSummary(
        await f.run(),
        3, 0, 0, 1
      );

      assert.equal(f.calls.claim.length, 1);
      assert.equal(f.calls.execute.length, 0);
    }
  );
}

test("claim storage failure requires review", async () => {
  const f = fixture({
    claimErrorAt: 0
  });

  checkSummary(
    await f.run(),
    3, 0, 0, 1
  );

  assert.equal(f.calls.claim.length, 1);
  assert.equal(f.calls.execute.length, 0);
});

test("failed second claim ends selection immediately", async () => {
  const f = fixture({
    claims: [null],
    claimErrorAt: 1
  });

  checkSummary(
    await f.run(),
    3, 1, 0, 1
  );

  assert.equal(f.calls.claim.length, 2);
  assert.equal(f.calls.execute.length, 0);
});

test("unknown normalized authority retains claim for review", async () => {
  const f = fixture({
    normalized: null
  });

  checkSummary(
    await f.run(),
    3, 0, 0, 1
  );

  assert.equal(f.calls.claim.length, 1);
  assert.equal(f.calls.execute.length, 0);
});

test("null coordinator outcome requires review", async () => {
  const f = fixture({
    result: null
  });

  checkSummary(
    await f.run(),
    3, 0, 0, 1
  );

  assert.equal(f.calls.claim.length, 1);
  assert.equal(f.calls.execute.length, 1);
});

test("coordinator failure cannot select another recipient", async () => {
  const f = fixture({
    errorAt: "execute"
  });

  checkSummary(
    await f.run(),
    3, 0, 0, 1
  );

  assert.equal(f.calls.claim.length, 1);
  assert.equal(f.calls.execute.length, 1);
});

for (const patch of [
  { reservationId: "invalid" },
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { memberId: 8 },
  { attemptId: null },
  { attemptId: "invalid" },
  { attemptId: runId },
  { attemptId: campaignRequestId },
  { attemptId: authorityGeneration },
  { attemptId: claimId },
  { messageDigest: "invalid" },
  { messageDigest: "A".repeat(64) },
  { providerMessageId: null },
  { providerMessageId: "bad/id" },
  { providerThreadId: "" },
  { providerThreadId: "bad thread" },
  { journalVersion: 2 },
  { campaignMetadataVersion: 1 },
  { attemptStatus: "review" },
  { notificationStatus: "PENDING" },
  { queueStatus: "processing" },
  { commitConfirmed: false },
  { transmissionAuthorized: true },
  { automaticRetryAllowed: true },
  { ownershipReleaseAllowed: true }
]) {
  test(
    "invalid acceptance cannot count as sent: " +
      JSON.stringify(patch),
    async () => {
      const f = fixture({
        result: {
          ...accepted,
          ...patch
        }
      });

      checkSummary(
        await f.run(),
        3, 0, 0, 1
      );

      assert.equal(f.calls.claim.length, 1);
      assert.equal(f.calls.execute.length, 1);
    }
  );
}

test("discovery failure prevents all claims", async () => {
  const f = fixture({
    errorAt: "discover"
  });

  await assert.rejects(
    () => f.run(),
    /Simulated failure: discover/
  );

  assert.equal(f.calls.claim.length, 0);
});

test("disablement during discovery prevents claims", async () => {
  const f = fixture({
    after(name, state) {
      if (name === "discover") {
        state.enabled = false;
      }
    }
  });

  checkSummary(
    await f.run(),
    0, 0, 0, 0
  );

  assert.equal(f.calls.claim.length, 0);
});

test("disablement after successful claim requires review", async () => {
  const f = fixture({
    after(name, state) {
      if (name === "claim") {
        state.enabled = false;
      }
    }
  });

  checkSummary(
    await f.run(),
    3, 0, 0, 1
  );

  assert.equal(f.calls.execute.length, 0);
});

test("provider flag disablement after claim requires review", async () => {
  const f = fixture({
    after(name, state, env) {
      if (name === "claim") {
        env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED =
          "false";
      }
    }
  });

  checkSummary(
    await f.run(),
    3, 0, 0, 1
  );

  assert.equal(f.calls.execute.length, 0);
});

test("pre-cancellation prevents discovery", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(
      runId,
      campaignRequestId,
      controller.signal
    )
  );

  assert.equal(f.events.length, 0);
});

test("cancellation during discovery prevents claim", async () => {
  const controller = new AbortController();

  const f = fixture({
    after(name) {
      if (name === "discover") {
        controller.abort();
      }
    }
  });

  await assert.rejects(() =>
    f.run(
      runId,
      campaignRequestId,
      controller.signal
    )
  );

  assert.equal(f.calls.claim.length, 0);
});

test("cancellation after successful claim requires review", async () => {
  const controller = new AbortController();

  const f = fixture({
    after(name) {
      if (name === "claim") {
        controller.abort();
      }
    }
  });

  checkSummary(
    await f.run(
      runId,
      campaignRequestId,
      controller.signal
    ),
    3, 0, 0, 1
  );

  assert.equal(f.calls.execute.length, 0);
});

test("original signal reaches discovery, claim and coordinator", async () => {
  const controller = new AbortController();
  const f = fixture();

  checkSummary(
    await f.run(
      runId,
      campaignRequestId,
      controller.signal
    ),
    3, 0, 1, 0
  );

  assert.equal(
    f.calls.discovery[0][3],
    controller.signal
  );

  assert.equal(
    f.calls.claim[0][6],
    controller.signal
  );

  assert.equal(
    f.calls.execute[0][1],
    controller.signal
  );
});

test("worker has no pilot or direct provider fallback", () => {
  for (const forbidden of [
    "getActiveSkipperPilotAuthorization",
    "acquireSkipperRegistrationClaim",
    "reviewOwnedSkipperRegistrationClaim",
    "executeAutomaticSkipperRegistration",
    "gmail.googleapis.com",
    "fetch("
  ]) {
    assert.equal(
      source.includes(forbidden),
      false,
      forbidden
    );
  }
});

test("only one provider coordinator call site exists", () => {
  assert.equal(
    source.match(
      /await executeSkipperCampaignSingleTransmission\(/g
    ).length,
    1
  );
});

for (const value of [
  undefined, null, "", false, 123, "invalid",
  runId, campaignRequestId,
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid delivery selection generation: " + String(value), async () => {
    const f = fixture({ expectedGeneration: value });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_DELIVERY_IDENTITY_INVALID/
    );

    assert.equal(f.calls.discovery.length, 0);
    assert.equal(f.calls.claim.length, 0);
    assert.equal(f.calls.execute.length, 0);
  });
}

for (const value of [
  undefined, null, true, "1", 0, -1,
  1.5, NaN, Infinity, 2147483648
]) {
  test("invalid delivery selection executive: " + String(value), async () => {
    const f = fixture({ expectedAuthorizedBy: value });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_DELIVERY_IDENTITY_INVALID/
    );

    assert.equal(f.calls.discovery.length, 0);
    assert.equal(f.calls.claim.length, 0);
    assert.equal(f.calls.execute.length, 0);
  });
}

test("selected authority is passed through discovery and claim", async () => {
  const controller = new AbortController();
  const f = fixture();

  checkSummary(
    await f.run(
      runId,
      campaignRequestId,
      controller.signal
    ),
    3, 0, 1, 0
  );

  assert.deepEqual(f.calls.discovery[0], [
    campaignRequestId,
    authorityGeneration,
    1,
    controller.signal
  ]);

  assert.deepEqual(f.calls.claim[0], [
    runId,
    campaignRequestId,
    first.memberId,
    first.recipientEmail,
    authorityGeneration,
    1,
    controller.signal
  ]);
});

for (const patch of [
  { authorityGeneration: otherId },
  { authorizedBy: 2 }
]) {
  test("changed claim authority requires review: " + JSON.stringify(patch), async () => {
    const f = fixture({
      claim: {
        ...claimFor(),
        ...patch
      }
    });

    checkSummary(
      await f.run(),
      3, 0, 0, 1
    );

    assert.equal(f.calls.claim.length, 1);
    assert.equal(f.calls.normalize.length, 0);
    assert.equal(f.calls.execute.length, 0);
  });
}

const exactAuthority = Object.freeze({
  campaignRunId: runId,
  campaignRequestId,
  authorityGeneration,
  registrationClaimId: claimId,
  adminUserId: 1,
  approvalId: "standing-" + claimId,
  memberId: first.memberId,
  recipientEmail: first.recipientEmail
});

for (const patch of [
  { campaignRunId: otherId },
  { campaignRequestId: otherId },
  { authorityGeneration: otherId },
  { registrationClaimId: otherId },
  { adminUserId: 2 },
  { approvalId: "standing-" + otherId },
  { memberId: second.memberId },
  { recipientEmail: second.recipientEmail }
]) {
  test("substituted normalized authority prevents transmission: " + JSON.stringify(patch), async () => {
    const f = fixture({
      normalized: {
        ...exactAuthority,
        ...patch
      }
    });

    checkSummary(
      await f.run(),
      3, 0, 0, 1
    );

    assert.equal(f.calls.claim.length, 1);
    assert.equal(f.calls.normalize.length, 1);
    assert.equal(f.calls.execute.length, 0);
  });
}

test("matching alternative selected grant can complete worker", async () => {
  const f = fixture({
    expectedGeneration: otherId,
    expectedAuthorizedBy: 2,
    claim: {
      ...claimFor(),
      authorityGeneration: otherId,
      authorizedBy: 2
    }
  });

  checkSummary(
    await f.run(),
    3, 0, 1, 0
  );

  assert.equal(
    f.calls.execute[0][0].authorityGeneration,
    otherId
  );

  assert.equal(
    f.calls.execute[0][0].adminUserId,
    2
  );
});
