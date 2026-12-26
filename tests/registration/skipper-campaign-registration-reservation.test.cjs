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

const otherId =
  "44444444-4444-4444-8444-444444444444";

const template = Object.freeze({
  purpose: "initial_outreach",
  subject: "Approved registration template",
  bodyText: "Approved registration message."
});

const expectedReservationId =
  "skipper-" + crypto.createHash("sha256")
    .update(JSON.stringify([7, "initial"]))
    .digest("hex");

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-registration-reservation.ts"
  ),
  "utf8"
);

const templateModule = source.match(
  /import\s*\{\s*SKIPPER_REGISTRATION_TEMPLATE,\s*\}\s*from\s*["']([^"']+)["']/
)?.[1];

assert.ok(templateModule);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function fixture(options = {}) {
  const events = [];
  const queries = [];
  const eligibilityCalls = [];
  const connectionCalls = [];
  const committed = [];

  let enabled = options.enabled !== false;

  const disable = () => {
    enabled = false;
  };

  const staged = [];

  const transaction = {
    async execute(query) {
      const index = queries.length;
      const operation = index === 0 ? "insert" : "link";

      queries.push(query);
      events.push(operation);

      if (
        options.errorAt === index
      ) {
        throw new Error("Database mutation unavailable");
      }

      const result =
        Object.hasOwn(options.results || [], index)
          ? options.results[index]
          : { affectedRows: 1 };

      if (result?.affectedRows === 1) {
        staged.push(operation);
      }

      options.afterMutation?.(operation, disable);

      return [result];
    }
  };

  const deps = {
    "server-only": {},

    "node:crypto": crypto,

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.join("?"),
        values
      })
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

            let result;

            try {
              result = await callback(transaction);
            } catch (error) {
              staged.length = 0;
              events.push("rollback");
              throw error;
            }

            events.push("commit-attempt");

            if (options.commitError) {
              if (options.commitApplied) {
                committed.push(...staged);
              }

              events.push("commit-uncertain");

              throw options.commitError;
            }

            committed.push(...staged);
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

    "./skipper-campaign-reservation-eligibility": {
      async inspectLockedSkipperCampaignReservationEligibility(
        ...args
      ) {
        events.push("eligibility");
        eligibilityCalls.push(args);

        if (options.eligibilityError) {
          throw options.eligibilityError;
        }

        options.afterEligibility?.(disable);

        return Object.hasOwn(options, "eligible")
          ? options.eligible
          : authority;
      }
    },

    [templateModule]: {
      SKIPPER_REGISTRATION_TEMPLATE: {
        ...template,
        ...options.template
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
    committed,
    eligibilityCalls,
    connectionCalls,
    transaction,

    run(input = authority, signal) {
      return module.exports
        .reserveSkipperCampaignRegistration(
          input,
          signal
        );
    }
  };
}

test("reservation commits insertion and exact claim linkage", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);

  assert.equal(
    result.reservationId,
    expectedReservationId
  );

  assert.equal(result.campaignRunId, authority.campaignRunId);
  assert.equal(result.campaignRequestId, authority.campaignRequestId);
  assert.equal(result.authorityGeneration, authority.authorityGeneration);
  assert.equal(result.registrationClaimId, authority.registrationClaimId);
  assert.equal(result.memberId, 7);
  assert.equal(result.campaignMetadataVersion, 2);
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.transmissionAuthorized, false);

  assert.deepEqual(f.events, [
    "normalize",
    "connect",
    "begin",
    "eligibility",
    "insert",
    "link",
    "commit-attempt",
    "commit"
  ]);

  assert.deepEqual(
    f.committed,
    ["insert", "link"]
  );

  assert.equal(f.connectionCalls.length, 1);

  assert.equal(
    f.eligibilityCalls[0][0],
    f.transaction
  );

  assert.equal(
    f.eligibilityCalls[0][1],
    authority
  );
});

test("reservation identity is independent of scheduler execution", async () => {
  const first = fixture();

  const alternate = Object.freeze({
    ...authority,
    campaignRunId: otherId
  });

  const second = fixture({
    normalized: alternate,
    eligible: alternate
  });

  const a = await first.run();
  const b = await second.run(alternate);

  assert.equal(a.reservationId, b.reservationId);
  assert.notEqual(a.campaignRunId, b.campaignRunId);
});

test("reservation persists exact version two metadata", async () => {
  const f = fixture();

  await f.run();

  const values = f.queries[0].values;

  assert.equal(values[0], expectedReservationId);
  assert.equal(values[1], authority.memberId);
  assert.equal(values[2], authority.recipientEmail);
  assert.equal(values[3], template.subject);
  assert.equal(values[4], template.bodyText);

  assert.deepEqual(
    JSON.parse(values[5]),
    {
      approvalId: authority.approvalId,
      purpose: "initial_outreach",
      authorizationMode: "campaign_registration",
      registrationClaimId: authority.registrationClaimId,
      authorizedBy: authority.adminUserId,
      campaignRequestId: authority.campaignRequestId,
      authorityGeneration: authority.authorityGeneration,
      campaignRunId: authority.campaignRunId,
      campaignMetadataVersion: 2,
      reconciliationRequired: true
    }
  );
});

test("disabled execution performs no storage access", async () => {
  const f = fixture({ enabled: false });

  assert.equal(await f.run(), null);
  assert.deepEqual(f.events, []);
});

test("invalid authority performs no storage access", async () => {
  const f = fixture({ normalized: null });

  assert.equal(await f.run(), null);
  assert.equal(f.connectionCalls.length, 0);
});

for (const patch of [
  { purpose: "follow_up" },
  { subject: "" },
  { subject: " " },
  { subject: null },
  { bodyText: "" },
  { bodyText: " " },
  { bodyText: null }
]) {
  test(
    "reject invalid template: " + JSON.stringify(patch),
    async () => {
      const f = fixture({ template: patch });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_REGISTRATION_TEMPLATE_INVALID/
      );

      assert.equal(f.connectionCalls.length, 0);
    }
  );
}

test("missing eligibility prevents all mutations", async () => {
  const f = fixture({ eligible: null });

  assert.equal(await f.run(), null);
  assert.equal(f.queries.length, 0);
  assert.deepEqual(f.committed, []);
});

for (const [field, value] of [
  ["campaignRunId", otherId],
  ["campaignRequestId", otherId],
  ["authorityGeneration", otherId],
  ["registrationClaimId", otherId],
  ["adminUserId", 2],
  ["approvalId", "standing-" + otherId],
  ["memberId", 8],
  ["recipientEmail", "other@example.test"]
]) {
  test(
    "reject substituted eligibility: " + field,
    async () => {
      const f = fixture({
        eligible: {
          ...authority,
          [field]: value
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_RESERVATION_ELIGIBILITY_MISMATCH/
      );

      assert.equal(f.queries.length, 0);
      assert.ok(f.events.includes("rollback"));
      assert.deepEqual(f.committed, []);
    }
  );
}

for (const index of [0, 1]) {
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
    { affectedRows: NaN },
    { affectedRows: Infinity }
  ]) {
    test(
      "reject ambiguous mutation " + index + ": " +
        String(value?.affectedRows),
      async () => {
        const results = [];
        results[index] = value;

        const f = fixture({ results });

        await assert.rejects(
          () => f.run(),
          index === 0
            ? /CAMPAIGN_RESERVATION_INSERT_UNCONFIRMED/
            : /CAMPAIGN_RESERVATION_LINK_UNCONFIRMED/
        );

        assert.equal(f.queries.length, index + 1);

        assert.ok(f.events.includes("rollback"));

        assert.ok(
          !f.events.includes("commit-attempt")
        );

        assert.deepEqual(f.committed, []);
      }
    );
  }
}

for (const index of [0, 1]) {
  test("database mutation failure is not retried: " + index, async () => {
    const f = fixture({ errorAt: index });

    await assert.rejects(
      () => f.run(),
      /Database mutation unavailable/
    );

    assert.equal(f.queries.length, index + 1);
    assert.equal(f.connectionCalls.length, 1);
    assert.ok(f.events.includes("rollback"));
    assert.deepEqual(f.committed, []);
  });
}

test("eligibility failure rejects transaction without retry", async () => {
  const failure = new Error("Eligibility unavailable");

  const f = fixture({
    eligibilityError: failure
  });

  await assert.rejects(
    () => f.run(),
    error => error === failure
  );

  assert.equal(f.queries.length, 0);
  assert.equal(f.connectionCalls.length, 1);
  assert.ok(f.events.includes("rollback"));
});

test("connection failure cannot return reservation receipt", async () => {
  const failure = new Error("Connection unavailable");

  const f = fixture({
    connectionError: failure
  });

  await assert.rejects(
    () => f.run(),
    error => error === failure
  );

  assert.equal(f.queries.length, 0);
  assert.equal(f.connectionCalls.length, 1);
});

for (const commitApplied of [false, true]) {
  test(
    "uncertain commit never returns receipt: " +
      commitApplied,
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
      assert.equal(f.queries.length, 2);

      assert.ok(
        f.events.includes("commit-uncertain")
      );

      assert.deepEqual(
        f.committed,
        commitApplied ? ["insert", "link"] : []
      );
    }
  );
}

test("disablement during eligibility prevents mutations", async () => {
  const f = fixture({
    afterEligibility(disable) {
      disable();
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_EXECUTION_DISABLED/
  );

  assert.equal(f.queries.length, 0);
  assert.ok(f.events.includes("rollback"));
});

for (const operation of ["insert", "link"]) {
  test("disablement after " + operation + " rejects transaction", async () => {
    const f = fixture({
      afterMutation(current, disable) {
        if (current === operation) disable();
      }
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_EXECUTION_DISABLED/
    );

    assert.ok(f.events.includes("rollback"));
    assert.deepEqual(f.committed, []);
  });
}

test("disablement after commit never permits transmission receipt", async () => {
  const f = fixture({
    afterCommit(disable) {
      disable();
    }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_EXECUTION_DISABLED/
  );

  assert.deepEqual(f.committed, ["insert", "link"]);
  assert.equal(f.connectionCalls.length, 1);
});

test("pre-cancelled operation prevents database access", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(authority, controller.signal)
  );

  assert.deepEqual(f.events, []);
});

test("cancellation reaches connection and eligibility inspection", async () => {
  const controller = new AbortController();
  const f = fixture();

  await f.run(authority, controller.signal);

  assert.equal(
    f.connectionCalls[0],
    controller.signal
  );

  assert.equal(
    f.eligibilityCalls[0][2],
    controller.signal
  );
});

test("cancellation after eligibility prevents mutation", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterEligibility() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(authority, controller.signal)
  );

  assert.equal(f.queries.length, 0);
  assert.ok(f.events.includes("rollback"));
});

for (const operation of ["insert", "link"]) {
  test("cancellation after " + operation + " rejects transaction", async () => {
    const controller = new AbortController();

    const f = fixture({
      afterMutation(current) {
        if (current === operation) {
          controller.abort();
        }
      }
    });

    await assert.rejects(() =>
      f.run(authority, controller.signal)
    );

    assert.ok(f.events.includes("rollback"));
    assert.deepEqual(f.committed, []);
  });
}

test("cancellation after commit does not return receipt or retry", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterCommit() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.run(authority, controller.signal)
  );

  assert.deepEqual(
    f.committed,
    ["insert", "link"]
  );

  assert.equal(f.connectionCalls.length, 1);
});

test("reservation uses insert-only pending notification", async () => {
  const f = fixture();

  await f.run();

  const query = f.queries[0].text;

  assert.match(query.trim(), /^INSERT INTO email_notifications/);

  assert.match(
    query,
    /'SKIPPER_OUTREACH',\s*'PENDING',\s*NULL/
  );

  assert.doesNotMatch(
    query,
    /INSERT IGNORE|ON DUPLICATE KEY|REPLACE INTO/i
  );
});

const linkContracts = [
  ["queue linkage", /SET q\.reservationId = \?/],
  ["exact member", /q\.memberId = \?/],
  ["exact execution", /BINARY q\.campaignRunId\s*=\s*BINARY \?/],
  ["exact campaign", /BINARY q\.campaignRequestId\s*=\s*BINARY \?/],
  ["exact generation", /BINARY q\.authorityGeneration\s*=\s*BINARY \?/],
  ["exact claim", /BINARY q\.claimId\s*=\s*BINARY \?/],
  ["processing status", /q\.status = 'processing'/],
  ["uncompleted claim", /q\.completedAt IS NULL/],
  ["unreserved claim", /q\.reservationId IS NULL/],
  ["pending account", /member\.isApproved = 0/],
  ["active authority", /a\.expiresAt > UTC_TIMESTAMP\(\)/],
  ["unrevoked authority", /a\.revokedAt IS NULL/],
  ["unsuspended authority", /a\.suspendedAt IS NULL/],
  ["pending notification", /e\.status = 'PENDING'/],
  ["unsent notification", /e\.sentAt IS NULL/],
  ["execution metadata", /\$\.campaignRunId/],
  ["campaign metadata", /\$\.campaignRequestId/],
  ["claim metadata", /\$\.registrationClaimId/],
  ["generation metadata", /\$\.authorityGeneration/],
  ["version two metadata", /\$\.campaignMetadataVersion[\s\S]*?= '2'/],
  ["unresolved classification", /\$\.reconciliationRequired[\s\S]*?= 'true'/]
];

for (const [label, predicate] of linkContracts) {
  test("Reservation linkage SQL: " + label, async () => {
    const f = fixture();

    await f.run();

    assert.match(
      f.queries[1].text,
      predicate
    );
  });
}

test("adapter cannot transmit or automatically retry", () => {
  assert.doesNotMatch(
    source,
    /fetch\s*\(|messages\/send|INSERT IGNORE|ON DUPLICATE KEY/
  );
});
