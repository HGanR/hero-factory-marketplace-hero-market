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

const claimId =
  "33333333-3333-4333-8333-333333333333";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const email = "member@example.test";

const campaignRunId =
  "55555555-5555-4555-8555-555555555555";

const otherRunId =
  "66666666-6666-4666-8666-666666666666";

const persisted = Object.freeze({
  campaignRunId,
  campaignRequestId,
  authorityGeneration: generation,
  claimId,
  recipientEmail: email
});

const authority = Object.freeze({
  campaignRequestId,
  authorityGeneration: generation,
  authorizedBy: 1,
  authorizedAfter: 200,
  enrolledAfter: 100,
  effectiveAfter: 200,
  mode: "autonomous"
});

function fixture(options = {}) {
  const calls = [];
  const authorizationCalls = [];
  const events = [];

  let enabled = options.enabled !== false;

  const deps = {
    "server-only": {},

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
    },

    "./skipper-commercial-db": {
      withSkipperCommercialDb: async fn =>
        fn({
          execute: async query => {
            calls.push(query);
            const index = calls.length - 1;

            events.push("read-" + index);

            if (options.errorAt === index) {
              throw new Error("Storage unavailable");
            }

            if (options.afterRead) {
              options.afterRead(
                index,
                () => { enabled = false; }
              );
            }

            const rows = options.responses
              ? options.responses[index]
              : [persisted];

            return [rows];
          }
        })
    },

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-authorization": {
      revalidateSkipperCampaignAuthorization:
        async (...args) => {
          authorizationCalls.push(args);
          events.push("authorize");

          if (options.authorizationError) {
            throw options.authorizationError;
          }

          if (options.afterAuthorization) {
            options.afterAuthorization(
              () => { enabled = false; }
            );
          }

          return Object.hasOwn(options, "authority")
            ? options.authority
            : authority;
        }
    }
  };

  const source = fs.readFileSync(
    path.join(
      __dirname,
      "../../src/lib/executive-agent/",
      "skipper-campaign-claim-revalidation.ts"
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
    require(id) {
      if (!(id in deps)) {
        throw new Error(
          "Unexpected dependency: " + id
        );
      }

      return deps[id];
    }
  });

  return {
    calls,
    authorizationCalls,
    events,

    run(
      memberId = 7,
      recipient = email,
      claimedId = claimId,
      signal
    ) {
      return module.exports
        .revalidateSkipperCampaignClaim(
          memberId,
          recipient,
          claimedId,
          signal
        );
    }
  };
}

test("valid persisted claim revalidates exact authority", async () => {
  const f = fixture();
  const result = await f.run();

  assert.ok(result);
  assert.equal(result.memberId, 7);
  assert.equal(result.recipientEmail, email);
  assert.equal(result.claimId, claimId);
  assert.equal(result.campaignRequestId, campaignRequestId);
  assert.equal(result.campaignRunId, campaignRunId);
  assert.equal(result.authorityGeneration, generation);
  assert.equal(result.authorizedBy, 1);
  assert.equal(Object.isFrozen(result), true);

  assert.equal(f.calls.length, 2);
  assert.equal(f.authorizationCalls.length, 1);

  assert.deepEqual(
    f.events,
    ["read-0", "authorize", "read-1"]
  );

  const args = f.authorizationCalls[0];

  assert.equal(args[0], campaignRequestId);
  assert.equal(args[1], 7);
  assert.equal(args[2], email);
  assert.equal(args[3], generation);
});

test("disabled execution prevents all reads", async () => {
  const f = fixture({ enabled: false });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
  assert.equal(f.authorizationCalls.length, 0);
});

test("invalid member prevents storage access", async () => {
  const f = fixture();

  for (const value of [
    null, true, "7", 0, -1, 1.5,
    NaN, Infinity, Number.MAX_SAFE_INTEGER + 1
  ]) {
    assert.equal(await f.run(value), null);
  }

  assert.equal(f.calls.length, 0);
});

test("invalid recipient prevents storage access", async () => {
  const f = fixture();

  for (const value of [
    null, 123, "", "invalid",
    "Member@example.test",
    " member@example.test",
    email + "\r\n",
    "member\x00@example.test",
    "a".repeat(255)
  ]) {
    assert.equal(await f.run(7, value), null);
  }

  assert.equal(f.calls.length, 0);
});

test("invalid claim identifier prevents storage access", async () => {
  const f = fixture();

  for (const value of [
    null, "", 123, "invalid",
    "00000000-0000-0000-0000-000000000000",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  ]) {
    assert.equal(
      await f.run(7, email, value),
      null
    );
  }

  assert.equal(f.calls.length, 0);
});

const invalidRows = [
  ["missing execution identity", [{
    ...persisted, campaignRunId: undefined
  }]],
  ["historical unbound claim", [{
    ...persisted, campaignRunId: null
  }]],
  ["empty execution identity", [{
    ...persisted, campaignRunId: ""
  }]],
  ["malformed execution identity", [{
    ...persisted, campaignRunId: "invalid"
  }]],
  ["numeric execution identity", [{
    ...persisted, campaignRunId: 123
  }]],
  ["uppercase execution identity", [{
    ...persisted,
    campaignRunId:
      "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  }]],
  ["execution and campaign collision", [{
    ...persisted,
    campaignRunId: campaignRequestId
  }]],
  ["execution and generation collision", [{
    ...persisted,
    campaignRunId: generation
  }]],
  ["execution and claim collision", [{
    ...persisted,
    campaignRunId: claimId
  }]],
  ["missing row", []],
  ["ambiguous rows", [persisted, persisted]],
  ["null result", null],
  ["nonarray result", {}],
  ["null row", [null]],
  ["array row", [[]]],
  ["primitive row", [123]],
  ["missing campaign", [{
    ...persisted, campaignRequestId: null
  }]],
  ["invalid campaign", [{
    ...persisted, campaignRequestId: "invalid"
  }]],
  ["missing generation", [{
    ...persisted, authorityGeneration: null
  }]],
  ["invalid generation", [{
    ...persisted, authorityGeneration: "invalid"
  }]],
  ["campaign and generation collision", [{
    ...persisted,
    authorityGeneration: campaignRequestId
  }]],
  ["campaign and claim collision", [{
    ...persisted, campaignRequestId: claimId
  }]],
  ["generation and claim collision", [{
    ...persisted, authorityGeneration: claimId
  }]],
  ["substituted claim", [{
    ...persisted, claimId: otherId
  }]],
  ["substituted recipient", [{
    ...persisted,
    recipientEmail: "other@example.test"
  }]]
];

for (const [label, rows] of invalidRows) {
  test("initial read rejects " + label, async () => {
    const f = fixture({
      responses: [rows]
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 1);
    assert.equal(f.authorizationCalls.length, 0);
  });

  test("ownership readback rejects " + label, async () => {
    const f = fixture({
      responses: [[persisted], rows]
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 2);
    assert.equal(f.authorizationCalls.length, 1);
  });
}

test("missing active authority prevents revalidation", async () => {
  const f = fixture({ authority: null });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("substituted authorization campaign is rejected", async () => {
  const f = fixture({
    authority: {
      ...authority,
      campaignRequestId: otherId
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("obsolete authorization generation is rejected", async () => {
  const f = fixture({
    authority: {
      ...authority,
      authorityGeneration: otherId
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("malformed executive ownership is rejected", async () => {
  for (const value of [
    null, undefined, true, "1",
    0, -1, 1.5, NaN, 2147483648
  ]) {
    const f = fixture({
      authority: {
        ...authority,
        authorizedBy: value
      }
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 1);
  }
});

test("campaign changed during authorization is rejected", async () => {
  const f = fixture({
    responses: [
      [persisted],
      [{
        ...persisted,
        campaignRequestId: otherId
      }]
    ]
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 2);
});

test("generation changed during authorization is rejected", async () => {
  const f = fixture({
    responses: [
      [persisted],
      [{
        ...persisted,
        authorityGeneration: otherId
      }]
    ]
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 2);
});

test("disabled execution after initial read is rejected", async () => {
  const f = fixture({
    afterRead(index, disable) {
      if (index === 0) disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.authorizationCalls.length, 0);
});

test("disabled execution after authorization is rejected", async () => {
  const f = fixture({
    afterAuthorization(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
});

test("disabled execution after readback is rejected", async () => {
  const f = fixture({
    afterRead(index, disable) {
      if (index === 1) disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 2);
});

for (const index of [0, 1]) {
  test("storage failure at read " + index + " is not retried", async () => {
    const f = fixture({ errorAt: index });

    await assert.rejects(
      () => f.run(),
      /Storage unavailable/
    );

    assert.equal(f.calls.length, index + 1);
  });
}

test("authorization failure cannot return claim receipt", async () => {
  const f = fixture({
    authorizationError:
      new Error("Authorization unavailable")
  });

  await assert.rejects(
    () => f.run(),
    /Authorization unavailable/
  );

  assert.equal(f.calls.length, 1);
});

test("pre-cancelled claim cannot access storage", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(7, email, claimId, controller.signal)
  );

  assert.equal(f.calls.length, 0);
});

for (const index of [0, 1]) {
  test("cancellation after read " + index + " prevents receipt", async () => {
    const controller = new AbortController();

    const f = fixture({
      afterRead(current) {
        if (current === index) {
          controller.abort();
        }
      }
    });

    await assert.rejects(() =>
      f.run(7, email, claimId, controller.signal)
    );

    assert.equal(f.calls.length, index + 1);
  });
}

test("cancellation after authorization prevents readback", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterAuthorization() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(7, email, claimId, controller.signal)
  );

  assert.equal(f.calls.length, 1);
});

const contracts = [
  ["persisted campaign identity",
    /SELECT\s+q\.campaignRunId,\s+q\.campaignRequestId/],

  ["persisted authority generation",
    /q\.authorityGeneration/],

  ["exact claim identity",
    /q\.claimId = \?/],

  ["exact member identity",
    /q\.memberId = \?/],

  ["processing status",
    /q\.status = 'processing'/],

  ["claim timestamp required",
    /q\.claimedAt IS NOT NULL/],

  ["claim timestamp not in future",
    /q\.claimedAt <= UTC_TIMESTAMP\(\)/],

  ["incomplete task",
    /q\.completedAt IS NULL/],

  ["due task",
    /q\.dueAt <= UTC_TIMESTAMP\(\)/],

  ["campaign ownership required",
    /q\.campaignRequestId IS NOT NULL/],

  ["generation required",
    /q\.authorityGeneration IS NOT NULL/],

  ["immutable recipient ownership",
    /r\.requestId = q\.campaignRequestId/],

  ["immutable member identity",
    /r\.memberId = q\.memberId/],

  ["pending account status",
    /member\.isApproved = 0/],

  ["exact current email",
    /BINARY member\.email\s*=\s*BINARY \?/],

  ["exact snapshot email",
    /BINARY r\.recipientEmail\s*=\s*BINARY \?/],

  ["bounded result",
    /LIMIT 2/]
];

for (const [label, predicate] of contracts) {
  test("Persisted SQL contract: " + label, async () => {
    const f = fixture();

    await f.run();

    assert.equal(f.calls.length, 2);

    for (const query of f.calls) {
      assert.match(query.text, predicate);
    }
  });
}

test("both ownership reads are read-only and identical", async () => {
  const f = fixture();

  await f.run();

  assert.equal(
    f.calls[0].text,
    f.calls[1].text
  );

  for (const query of f.calls) {
    assert.match(query.text.trim(), /^SELECT\b/);

    assert.doesNotMatch(
      query.text,
      /\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i
    );

    assert.equal(query.values.length, 4);
    assert.equal(query.values[0], 7);
    assert.equal(query.values[1], claimId);
    assert.equal(query.values[2], email);
    assert.equal(query.values[3], email);
  }
});

test("claim reader does not reject its own linked reservation", async () => {
  const f = fixture();

  await f.run();

  for (const query of f.calls) {
    assert.doesNotMatch(
      query.text,
      /q\.reservationId IS NULL/
    );
  }
});

test("claim revalidation never invokes legacy or pilot authority", async () => {
  const f = fixture();

  await f.run();

  assert.equal(f.authorizationCalls.length, 1);

  for (const query of f.calls) {
    assert.doesNotMatch(
      query.text,
      /authorityKind = 'legacy'/
    );
  }
});


test("execution changed during authorization is rejected", async () => {
  const f = fixture({
    responses: [
      [persisted],
      [{
        ...persisted,
        campaignRunId: otherRunId
      }]
    ]
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 2);
  assert.equal(f.authorizationCalls.length, 1);
});

test("lost scheduler ownership prevents receipt", async () => {
  const f = fixture({
    responses: [[persisted], []]
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 2);
});

test("inactive execution returns no persisted claim", async () => {
  const f = fixture({
    responses: [[]]
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 1);
  assert.equal(f.authorizationCalls.length, 0);
});

const executionContracts = [
  ["persisted execution identity",
    /q\.campaignRunId/],

  ["scheduler ownership table",
    /INNER JOIN skipper_commercial_scheduler_lock scheduler/],

  ["exact scheduler lock",
    /scheduler\.lockId = 'skipper-commercial'/],

  ["exact persisted scheduler owner",
    /BINARY scheduler\.ownerId\s*=\s*BINARY q\.campaignRunId/],

  ["execution journal table",
    /INNER JOIN skipper_commercial_scheduler_runs execution/],

  ["journal owner matches scheduler",
    /execution\.runId = scheduler\.ownerId/],

  ["journal owner matches persisted execution",
    /BINARY execution\.runId\s*=\s*BINARY q\.campaignRunId/],

  ["execution identity required",
    /q\.campaignRunId IS NOT NULL/],

  ["scheduler acquisition timestamp required",
    /scheduler\.acquiredAt IS NOT NULL/],

  ["scheduler acquired before claim",
    /scheduler\.acquiredAt <= q\.claimedAt/],

  ["running execution required",
    /execution\.status = 'running'/],

  ["registration stage required",
    /execution\.stage = 'registration_outreach'/],

  ["execution start required",
    /execution\.startedAt IS NOT NULL/],

  ["execution started before claim",
    /execution\.startedAt <= q\.claimedAt/],

  ["unfinished execution required",
    /execution\.completedAt IS NULL/]
];

for (const [label, predicate] of executionContracts) {
  test("Execution SQL contract: " + label, async () => {
    const f = fixture();

    const result = await f.run();

    assert.ok(result);
    assert.equal(f.calls.length, 2);

    for (const query of f.calls) {
      assert.match(query.text, predicate);
    }
  });
}
