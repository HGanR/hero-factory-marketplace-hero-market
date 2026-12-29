const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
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

const otherId =
  "44444444-4444-4444-8444-444444444444";

const persisted = Object.freeze({
  memberId: authority.memberId,
  campaignRunId: authority.campaignRunId,
  campaignRequestId: authority.campaignRequestId,
  authorityGeneration: authority.authorityGeneration,
  claimId: authority.registrationClaimId,
  reservationId: null,
  queueStatus: "processing",
  recipientEmail: authority.recipientEmail,
  authorizedBy: authority.adminUserId
});

const validFence = Object.freeze({
  runId: authority.campaignRunId,
  stage: "registration_outreach",
  ownershipVerified: true,
  schedulerLockedInTransaction: true,
  transmissionAuthorized: false,
  recoveryAuthorized: false,
  ownershipReleaseAllowed: false,
  commitConfirmed: false
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-reservation-eligibility.ts"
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
  const fenceCalls = [];

  let enabled = options.enabled !== false;

  const disable = () => {
    enabled = false;
  };

  const transaction = {
    async execute(query) {
      events.push("eligibility");
      queries.push(query);

      if (options.readError) {
        throw options.readError;
      }

      options.afterRead?.(disable);

      return [
        Object.hasOwn(options, "rows")
          ? options.rows
          : [persisted]
      ];
    }
  };

  const deps = {
    "server-only": {},

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
    },

    "./skipper-campaign-execution-fence": {
      async inspectLockedSkipperCampaignExecutionFence(
        ...args
      ) {
        events.push("fence");
        fenceCalls.push(args);

        if (options.fenceError) {
          throw options.fenceError;
        }

        options.afterFence?.(disable);

        return Object.hasOwn(options, "fence")
          ? options.fence
          : validFence;
      }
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

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "@/lib/marketplace/skipper-email-verification-store": {
      SKIPPER_EMAIL_CONSENT_VERSION:
        "skipper-email-consent-v1"
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,

    process: {
      env: {
        ADMIN_USERNAME: "executive-test",
        ...options.env
      }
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
    queries,
    fenceCalls,
    transaction,

    run(input = authority, signal) {
      return module.exports
        .inspectLockedSkipperCampaignReservationEligibility(
          transaction,
          input,
          signal
        );
    }
  };
}

test("valid eligibility returns normalized frozen evidence", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result, authority);
  assert.equal(Object.isFrozen(result), true);

  assert.deepEqual(f.events, [
    "normalize",
    "fence",
    "eligibility"
  ]);

  assert.equal(f.queries.length, 1);
  assert.equal(f.fenceCalls.length, 1);

  assert.equal(
    f.fenceCalls[0][0],
    f.transaction
  );

  assert.equal(
    f.fenceCalls[0][1],
    authority.campaignRunId
  );
});

test("disabled execution performs no inspection", async () => {
  const f = fixture({ enabled: false });

  assert.equal(await f.run(), null);
  assert.deepEqual(f.events, []);
});

test("rejected authority prevents all database queries", async () => {
  const f = fixture({ normalized: null });

  assert.equal(await f.run(), null);
  assert.deepEqual(f.events, ["normalize"]);
});

test("missing administrator prevents database queries", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: " " }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.fenceCalls.length, 0);
  assert.equal(f.queries.length, 0);
});

test("noncanonical recipient prevents database queries", async () => {
  const f = fixture({
    normalized: {
      ...authority,
      recipientEmail: "invalid"
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.fenceCalls.length, 0);
  assert.equal(f.queries.length, 0);
});

for (const [label, fence] of [
  ["missing fence", null],
  ["undefined fence", undefined],
  ["wrong execution", {
    ...validFence, runId: otherId
  }],
  ["wrong registration stage", {
    ...validFence, stage: "incoming_replies"
  }],
  ["unverified ownership", {
    ...validFence, ownershipVerified: false
  }],
  ["unlocked scheduler", {
    ...validFence, schedulerLockedInTransaction: false
  }],
  ["missing verification fields", {}]
]) {
  test("reject fence: " + label, async () => {
    const f = fixture({ fence });

    assert.equal(await f.run(), null);
    assert.equal(f.fenceCalls.length, 1);
    assert.equal(f.queries.length, 0);
  });
}

for (const [label, rows] of [
  ["no row", []],
  ["duplicate rows", [persisted, persisted]],
  ["null result", null],
  ["undefined result", undefined],
  ["object result", {}],
  ["null row", [null]],
  ["array row", [[]]],
  ["primitive row", [123]]
]) {
  test("reject database shape: " + label, async () => {
    const f = fixture({ rows });

    assert.equal(await f.run(), null);
    assert.equal(f.queries.length, 1);
  });
}

for (const [field, value] of [
  ["campaignRunId", null],
  ["campaignRunId", otherId],
  ["campaignRequestId", otherId],
  ["authorityGeneration", otherId],
  ["claimId", otherId],
  ["memberId", 8],
  ["memberId", "07"],
  ["memberId", true],
  ["authorizedBy", 2],
  ["authorizedBy", "01"],
  ["authorizedBy", null],
  ["recipientEmail", "other@example.test"],
  ["recipientEmail", "Member@example.test"],
  ["queueStatus", "queued"],
  ["queueStatus", "sent"],
  ["queueStatus", "review"],
  ["reservationId", "skipper-" + "a".repeat(64)],
  ["reservationId", undefined],
  ["reservationId", ""]
]) {
  test(
    "reject persisted field: " + field + "=" + String(value),
    async () => {
      const f = fixture({
        rows: [{
          ...persisted,
          [field]: value
        }]
      });

      assert.equal(await f.run(), null);
      assert.equal(f.queries.length, 1);
    }
  );
}

for (const field of Object.keys(persisted)) {
  test("reject missing persisted field: " + field, async () => {
    const row = { ...persisted };
    delete row[field];

    const f = fixture({ rows: [row] });

    assert.equal(await f.run(), null);
  });
}

test("canonical database integer strings are accepted", async () => {
  const f = fixture({
    rows: [{
      ...persisted,
      memberId: "7",
      authorizedBy: "1"
    }]
  });

  assert.equal(await f.run(), authority);
});

test("execution disabled during fence prevents eligibility read", async () => {
  const f = fixture({
    afterFence(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.queries.length, 0);
});

test("execution disabled during read prevents eligibility receipt", async () => {
  const f = fixture({
    afterRead(disable) {
      disable();
    }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.queries.length, 1);
});

test("scheduler failure is propagated without retry", async () => {
  const failure = new Error("Scheduler unavailable");

  const f = fixture({ fenceError: failure });

  await assert.rejects(
    () => f.run(),
    error => error === failure
  );

  assert.equal(f.fenceCalls.length, 1);
  assert.equal(f.queries.length, 0);
});

test("eligibility failure is propagated without retry", async () => {
  const failure = new Error("Database unavailable");

  const f = fixture({ readError: failure });

  await assert.rejects(
    () => f.run(),
    error => error === failure
  );

  assert.equal(f.queries.length, 1);
});

test("pre-cancelled operation prevents all inspection", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(authority, controller.signal)
  );

  assert.deepEqual(f.events, []);
});

test("cancellation during fence prevents eligibility read", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterFence() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(authority, controller.signal)
  );

  assert.equal(f.queries.length, 0);
});

test("cancellation during read prevents eligibility receipt", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterRead() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(authority, controller.signal)
  );

  assert.equal(f.queries.length, 1);
});

test("cancellation signal reaches scheduler fence", async () => {
  const controller = new AbortController();
  const f = fixture();

  await f.run(authority, controller.signal);

  assert.equal(
    f.fenceCalls[0][2],
    controller.signal
  );
});

const sqlContracts = [
  ["campaign authorization", /a\.authorityKind = 'campaign'/],
  ["registration workflow", /a\.workflow = 'registration_outreach'/],
  ["pending audience", /s\.audience = 'pending_accounts'/],
  ["committed grant", /g\.status = 'committed'/],
  ["fingerprint version", /s\.fingerprintVersion = 2/],
  ["original request fingerprint", /g\.requestFingerprint = s\.requestFingerprint/],
  ["recipient snapshot", /snap\.recipientCount > 0/],
  ["scheduler ownership", /BINARY scheduler\.ownerId\s*=\s*BINARY q\.campaignRunId/],
  ["execution journal", /BINARY execution\.runId\s*=\s*BINARY q\.campaignRunId/],
  ["running execution", /execution\.status = 'running'/],
  ["registration stage", /execution\.stage = 'registration_outreach'/],
  ["unfinished execution", /execution\.completedAt IS NULL/],
  ["scheduler chronology", /scheduler\.acquiredAt <= q\.claimedAt/],
  ["execution chronology", /execution\.startedAt <= q\.claimedAt/],
  ["claim chronology", /q\.claimedAt <= UTC_TIMESTAMP\(\)/],
  ["execution identity", /BINARY q\.campaignRunId\s*=\s*BINARY \?/],
  ["campaign identity", /BINARY q\.campaignRequestId\s*=\s*BINARY \?/],
  ["claim identity", /BINARY q\.claimId = BINARY \?/],
  ["authority generation", /BINARY q\.authorityGeneration\s*=\s*BINARY \?/],
  ["processing claim", /q\.status = 'processing'/],
  ["uncompleted claim", /q\.completedAt IS NULL/],
  ["unreserved claim", /q\.reservationId IS NULL/],
  ["pending account", /member\.isApproved = 0/],
  ["active administrator", /admin\.isActive = 1/],
  ["approved administrator", /admin\.isApproved = 1/],
  ["unrevoked authority", /a\.revokedAt IS NULL/],
  ["unsuspended authority", /a\.suspendedAt IS NULL/],
  ["unexpired authority", /a\.expiresAt > UTC_TIMESTAMP\(\)/],
  ["no revoked enrollment", /revoked\.revokedAt IS NOT NULL/],
  ["required consent", /p\.consentRecordedAt IS NOT NULL/],
  ["unsuppressed recipient", /p\.suppressedAt IS NULL/],
  ["consent before snapshot", /p\.consentRecordedAt <= r\.selectedAt/],
  ["revoked enrollment excluded", /revoked\.memberId = member\.id AND revoked\.revokedAt IS NOT NULL/],
  ["consent not future dated", /p\.consentRecordedAt <= UTC_TIMESTAMP\(\)/],
  ["duplicate email exclusion", /duplicateMember\.id <> member\.id/],
  ["bounce exclusion", /history\.status = 'BOUNCED'/],
  ["prior outreach exclusion", /history\.emailType = 'SKIPPER_OUTREACH'/],
  ["bounded locking inspection", /LIMIT 2\s+FOR UPDATE\s*$/]
];

for (const [label, predicate] of sqlContracts) {
  test("Reservation SQL contract: " + label, async () => {
    const f = fixture();

    assert.ok(await f.run());

    assert.match(
      f.queries[0].text,
      predicate
    );
  });
}

test("all ownership identifiers are SQL parameters", async () => {
  const f = fixture();

  await f.run();

  const values = f.queries[0].values;

  for (const value of [
    authority.campaignRunId,
    authority.campaignRequestId,
    authority.authorityGeneration,
    authority.registrationClaimId,
    authority.adminUserId,
    authority.memberId,
    authority.recipientEmail,
    "executive-test",
  ]) {
    assert.ok(values.includes(value));
  }
});

test("inspection performs read-only locking SQL", async () => {
  const f = fixture();

  await f.run();

  const query = f.queries[0].text.trim();

  assert.match(query, /^SELECT\b/);
  assert.match(query, /FOR UPDATE$/);

  assert.doesNotMatch(
    query.replace(/FOR UPDATE$/, ""),
    /\b(INSERT|UPDATE|DELETE|ALTER|DROP|COMMIT)\b/i
  );
});

test("module has no independent mutation or provider capability", () => {
  assert.doesNotMatch(
    source,
    /withSkipperCommercialDb|reserveSkipperSend|fetch\s*\(|messages\/send/
  );
});
