const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const candidate = Object.freeze({
  campaignRequestId,
  memberId: 7,
  recipientEmail: "member@example.test"
});

function fixture(options = {}) {
  const calls = [];

  let enabled = options.enabled !== false;

  const env = {
    ADMIN_USERNAME: "executive-test",
    ...options.env
  };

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

            if (options.error) {
              throw options.error;
            }

            if (options.afterQuery) {
              options.afterQuery(
                () => { enabled = false; }
              );
            }

            return [
              Object.hasOwn(options, "rows")
                ? options.rows
                : [candidate]
            ];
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

    "@/lib/marketplace/skipper-email-verification-store": {
      SKIPPER_EMAIL_CONSENT_VERSION:
        "skipper-email-consent-v1"
    }
  };

  const source = fs.readFileSync(
    path.join(
      __dirname,
      "../../src/lib/executive-agent/",
      "skipper-campaign-registration-candidates.ts"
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
        throw new Error(
          "Unexpected dependency: " + id
        );
      }

      return deps[id];
    }
  });

  return {
    calls,

    run(requestId = campaignRequestId, signal) {
      return module.exports
        .listSkipperCampaignCandidates(
          requestId,
          Object.hasOwn(options, "expectedGeneration")
            ? options.expectedGeneration
            : "11111111-1111-4111-8111-111111111111",
          Object.hasOwn(options, "expectedAuthorizedBy")
            ? options.expectedAuthorizedBy
            : 1,
          signal
        );
    }
  };
}

test("valid campaign returns immutable candidate receipts", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.length, 1);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result[0]), true);

  assert.equal(
    result[0].campaignRequestId,
    campaignRequestId
  );

  assert.equal(result[0].memberId, 7);

  assert.equal(
    result[0].recipientEmail,
    candidate.recipientEmail
  );

  assert.equal(f.calls.length, 1);
});

test("canonical database member ID is accepted", async () => {
  const f = fixture({
    rows: [{ ...candidate, memberId: "7" }]
  });

  const result = await f.run();

  assert.equal(result[0].memberId, 7);
});

test("empty campaign returns immutable empty batch", async () => {
  const f = fixture({ rows: [] });
  const result = await f.run();

  assert.equal(result.length, 0);
  assert.equal(Object.isFrozen(result), true);
});

test("ten distinct recipients are accepted", async () => {
  const rows = Array.from(
    { length: 10 },
    (_, index) => ({
      campaignRequestId,
      memberId: index + 1,
      recipientEmail: `member${index}@example.test`
    })
  );

  const f = fixture({ rows });
  const result = await f.run();

  assert.equal(result.length, 10);
  assert.equal(Object.isFrozen(result), true);

  for (let index = 0; index < 10; index++) {
    assert.equal(
      result[index].memberId,
      index + 1
    );

    assert.equal(Object.isFrozen(result[index]), true);
  }
});

test("disabled execution prevents database access", async () => {
  const f = fixture({ enabled: false });

  assert.equal((await f.run()).length, 0);
  assert.equal(f.calls.length, 0);
});

test("disabled execution after query discards candidates", async () => {
  const f = fixture({
    afterQuery(disable) {
      disable();
    }
  });

  assert.equal((await f.run()).length, 0);
  assert.equal(f.calls.length, 1);
});

test("missing executive identity prevents discovery", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: " " }
  });

  assert.equal((await f.run()).length, 0);
  assert.equal(f.calls.length, 0);
});

test("invalid campaign identity prevents discovery", async () => {
  const f = fixture();

  for (const value of [
    null, "", 123, "invalid",
    "00000000-0000-0000-0000-000000000000",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  ]) {
    assert.equal((await f.run(value)).length, 0);
  }

  assert.equal(f.calls.length, 0);
});

for (const [label, rows] of [
  ["null", null],
  ["undefined", undefined],
  ["object", {}],
  ["primitive", 123],
  ["oversized batch", Array(11).fill(candidate)]
]) {
  test("invalid result rejected: " + label, async () => {
    const f = fixture({ rows });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_CANDIDATE_RESULT_INVALID/
    );
  });
}

for (const [label, row] of [
  ["null row", null],
  ["array row", []],
  ["primitive row", 123],
  ["missing campaign", {
    ...candidate, campaignRequestId: null
  }],
  ["substituted campaign", {
    ...candidate, campaignRequestId: otherId
  }],
  ["missing member", {
    ...candidate, memberId: undefined
  }],
  ["missing email", {
    ...candidate, recipientEmail: undefined
  }]
]) {
  test("invalid row rejected: " + label, async () => {
    const f = fixture({ rows: [row] });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_CANDIDATE_ROW_INVALID/
    );
  });
}

for (const value of [
  null, true, 0, -1, 1.5, NaN, Infinity,
  Number.MAX_SAFE_INTEGER + 1,
  "0", "07", "7.0", " 7", "7 ",
  "+7", "7e0", "9007199254740992"
]) {
  test(
    "invalid member rejected: " + String(value),
    async () => {
      const f = fixture({
        rows: [{ ...candidate, memberId: value }]
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_CANDIDATE_ROW_INVALID/
      );
    }
  );
}

for (const [label, value] of [
  ["null", null],
  ["numeric", 123],
  ["empty", ""],
  ["invalid format", "invalid"],
  ["uppercase", "Member@example.test"],
  ["leading whitespace", " member@example.test"],
  ["trailing whitespace", "member@example.test "],
  ["header injection", "member@example.test\r\n"],
  ["control character", "member\x00@example.test"],
  ["oversized", "a".repeat(255)]
]) {
  test("invalid recipient rejected: " + label, async () => {
    const f = fixture({
      rows: [{
        ...candidate,
        recipientEmail: value
      }]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_CANDIDATE_ROW_INVALID/
    );
  });
}

test("duplicate member is rejected", async () => {
  const f = fixture({
    rows: [
      candidate,
      {
        ...candidate,
        recipientEmail: "other@example.test"
      }
    ]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_CANDIDATE_DUPLICATE/
  );
});

test("duplicate recipient address is rejected", async () => {
  const f = fixture({
    rows: [
      candidate,
      { ...candidate, memberId: 8 }
    ]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_CANDIDATE_DUPLICATE/
  );
});

test("numeric and string member duplicates are rejected", async () => {
  const f = fixture({
    rows: [
      candidate,
      {
        ...candidate,
        memberId: "7",
        recipientEmail: "other@example.test"
      }
    ]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_CANDIDATE_DUPLICATE/
  );
});

test("invalid later row cannot return a partial batch", async () => {
  const f = fixture({
    rows: [
      candidate,
      { ...candidate, campaignRequestId: otherId }
    ]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_CANDIDATE_ROW_INVALID/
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

test("pre-cancelled discovery prevents storage access", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(campaignRequestId, controller.signal)
  );

  assert.equal(f.calls.length, 0);
});

test("cancellation after query prevents candidate receipts", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterQuery() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(campaignRequestId, controller.signal)
  );

  assert.equal(f.calls.length, 1);
});

const contracts = [
  ["distinct selection",
    /SELECT DISTINCT/],

  ["campaign classification",
    /a\.authorityKind = 'campaign'/],

  ["pending audience",
    /s\.audience = 'pending_accounts'/],

  ["committed governance",
    /g\.status = 'committed'/],

  ["matching fingerprint",
    /g\.requestFingerprint = s\.requestFingerprint/],

  ["completed snapshot",
    /snap\.recipientCount > 0/],

  ["persistent campaign ownership",
    /q\.campaignRequestId = s\.requestId/],

  ["queued status",
    /q\.status = 'queued'/],

  ["unclaimed task",
    /q\.claimId IS NULL/],

  ["no claim timestamp",
    /q\.claimedAt IS NULL/],

  ["incomplete task",
    /q\.completedAt IS NULL/],

  ["no reservation",
    /q\.reservationId IS NULL/],

  ["no assigned generation",
    /q\.authorityGeneration IS NULL/],

  ["pending member",
    /member\.isApproved = 0/],

  ["unrevoked authority",
    /a\.revokedAt IS NULL/],

  ["unsuspended authority",
    /a\.suspendedAt IS NULL/],

  ["unexpired authority",
    /a\.expiresAt > UTC_TIMESTAMP\(\)/],

  ["no revoked enrollment",
    /revoked\.revokedAt IS NOT NULL/],

  ["current consent",
    /p\.consentRecordedAt IS NOT NULL/],

  ["unsuppressed recipient",
    /p\.suppressedAt IS NULL/],

  ["revoked enrollment excluded", /revoked\.memberId = member\.id AND revoked\.revokedAt IS NOT NULL/],

  ["duplicate address exclusion",
    /duplicateMember\.id <> member\.id/],

  ["previous bounce exclusion",
    /history\.status = 'BOUNCED'/],

  ["previous correspondence exclusion",
    /history\.emailType = 'SKIPPER_OUTREACH'/],

  ["deterministic ordering",
    /ORDER BY q\.dueAt ASC, member\.id ASC/],

  ["bounded batch",
    /LIMIT 10/]
];

for (const [label, predicate] of contracts) {
  test("Candidate SQL contract: " + label, async () => {
    const f = fixture();

    await f.run();

    assert.equal(f.calls.length, 1);
    assert.match(f.calls[0].text, predicate);
  });
}

test("discovery is read-only", async () => {
  const f = fixture();

  await f.run();

  assert.match(
    f.calls[0].text.trim(),
    /^SELECT DISTINCT\b/
  );

  assert.doesNotMatch(
    f.calls[0].text,
    /\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i
  );
});

test("discovery binds exact campaign and executive", async () => {
  const f = fixture();

  await f.run();

  const values = f.calls[0].values;

  assert.ok(values.includes(campaignRequestId));
  assert.ok(values.includes("executive-test"));
  assert.ok(!values.includes("skipper-email-consent-v1"));
  assert.doesNotMatch(f.calls[0].text, /skipper_email_verifications/);

  assert.ok(!values.includes(otherId));
});

test("discovery never falls back to legacy authority", async () => {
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

for (const value of [
  undefined, null, "", false, 123, "invalid",
  campaignRequestId,
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid selected discovery generation: " + String(value), async () => {
    const f = fixture({ expectedGeneration: value });

    assert.equal((await f.run()).length, 0);
    assert.equal(f.calls.length, 0);
  });
}

for (const value of [
  undefined, null, true, "1", 0, -1,
  1.5, NaN, Infinity, 2147483648
]) {
  test("invalid selected discovery executive: " + String(value), async () => {
    const f = fixture({ expectedAuthorizedBy: value });

    assert.equal((await f.run()).length, 0);
    assert.equal(f.calls.length, 0);
  });
}

test("discovery SQL pins exact selected campaign generation and executive", async () => {
  const selectedGeneration =
    "11111111-1111-4111-8111-111111111111";

  const f = fixture({
    expectedGeneration: selectedGeneration,
    expectedAuthorizedBy: 2
  });

  await f.run();

  const query = f.calls[0];

  assert.match(
    query.text,
    /BINARY a\.authorityGeneration\s*=\s*BINARY \?/
  );

  assert.match(query.text, /a\.authorizedBy = \?/);

  assert.deepEqual(
    query.values.slice(0, 3),
    [campaignRequestId, selectedGeneration, 2]
  );
});

test("discovery excludes previously execution-bound tasks", async () => {
  const f = fixture();

  await f.run();

  assert.match(
    f.calls[0].text,
    /q\.campaignRunId IS NULL/
  );
});
