const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const runId =
  "55555555-5555-4555-8555-555555555555";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const generation =
  "11111111-1111-4111-8111-111111111111";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const start = 1800000000;
const durationHours = 72;
const expiry = start + durationHours * 3600;

const authority = Object.freeze({
  authorityGeneration: generation,
  authorizedBy: 1
});

const scope = Object.freeze({
  campaignRequestId,
  authorityGeneration: generation,
  initialAuthorityGeneration: generation,
  authorizedBy: 1,
  authorizedAfter: start,
  expiresAt: expiry,
  databaseNow: start + 60,
  durationHours,
  repliesEnabled: 1,
  notificationsEnabled: 1,
  fingerprintVersion: 2,
  specialistConsultationEnabled: null
});

function validFence(stage) {
  return Object.freeze({
    runId,
    stage,
    ownershipVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    commitConfirmed: false
  });
}

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-incoming-scope.ts"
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
  const calls = [];
  const events = [];
  const fenceCalls = [];

  let enabled = options.enabled !== false;

  const env = {
    ADMIN_USERNAME: "executive-test",
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: "true",
    SKIPPER_CORRESPONDENCE_SYNC_ENABLED: "true",
    ...options.env
  };

  function checkpoint(name) {
    options.checkpoint?.(name, {
      env,
      disable() {
        enabled = false;
      }
    });
  }

  const transaction = {
    async execute(query) {
      const index = calls.length;

      calls.push(query);
      events.push("read-" + index);

      if (options.errorAt === index) {
        throw new Error("Storage unavailable");
      }

      checkpoint("read-" + index);

      return [
        options.responses
          ? options.responses[index]
          : index === 0
            ? [authority]
            : [scope]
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

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    },

    "./skipper-database-integer": {
      parseSkipperDatabaseInteger(value) {
        if (typeof value === "number") {
          return Number.isSafeInteger(value)
            ? value
            : NaN;
        }

        if (
          typeof value === "string" &&
          /^(0|[1-9][0-9]*)$/.test(value)
        ) {
          const number = Number(value);

          return Number.isSafeInteger(number)
            ? number
            : NaN;
        }

        return NaN;
      }
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-incoming-execution-fence": {
      async inspectLockedSkipperCampaignIncomingExecutionFence(
        tx, id, stage, signal
      ) {
        assert.equal(tx, transaction);

        fenceCalls.push([id, stage, signal]);
        events.push("fence");

        if (options.fenceError) {
          throw options.fenceError;
        }

        checkpoint("fence");

        return Object.hasOwn(options, "fence")
          ? options.fence
          : validFence(stage);
      }
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    process: { env },

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  return {
    calls,
    events,
    fenceCalls,

    run(...args) {
      return module.exports
        .inspectLockedSkipperCampaignIncomingScope(
          transaction,
          ...(args.length
            ? args
            : [runId, "incoming_sync"])
        );
    }
  };
}

for (const stage of [
  "incoming_sync",
  "incoming_replies"
]) {
  test("valid 72-hour incoming scope: " + stage, async () => {
    const f = fixture();

    const result = await f.run(runId, stage);

    assert.equal(result.status, "selected");
    assert.equal(result.campaignRunId, runId);
    assert.equal(result.stage, stage);
    assert.equal(result.campaignRequestId, campaignRequestId);
    assert.equal(result.authorityGeneration, generation);
    assert.equal(result.initialAuthorityGeneration, generation);
    assert.equal(result.authorizedBy, 1);
    assert.equal(result.authorizedAfter, start);
    assert.equal(result.expiresAt, expiry);
    assert.equal(result.durationHours, 72);
    assert.equal(result.repliesEnabled, true);
    assert.equal(result.notificationsEnabled, true);
    assert.equal(result.scopeVerified, true);
    assert.equal(result.schedulerLockedInTransaction, true);
    assert.equal(Object.isFrozen(result), true);

    for (const field of [
      "incomingReadAuthorized",
      "replyAuthorized",
      "notificationAuthorized",
      "transmissionAuthorized",
      "ownershipReleaseAllowed",
      "commitConfirmed"
    ]) {
      assert.equal(result[field], false);
    }

    assert.deepEqual(
      f.events,
      ["fence", "read-0", "read-1"]
    );
  });
}

for (const replies of [0, 1]) {
  for (const notifications of [0, 1]) {
    test("independent permissions: " + replies + "/" + notifications, async () => {
      const f = fixture({
        responses: [
          [authority],
          [{
            ...scope,
            repliesEnabled: replies,
            notificationsEnabled: notifications
          }]
        ]
      });

      const result = await f.run();

      assert.equal(result.status, "selected");
      assert.equal(result.repliesEnabled, replies === 1);
      assert.equal(
        result.notificationsEnabled,
        notifications === 1
      );

      assert.equal(result.replyAuthorized, false);
      assert.equal(result.notificationAuthorized, false);
    });
  }
}

test("canonical integer strings are normalized", async () => {
  const row = { ...scope };

  for (const field of [
    "authorizedBy",
    "authorizedAfter",
    "expiresAt",
    "databaseNow",
    "durationHours",
    "repliesEnabled",
    "notificationsEnabled"
  ]) {
    row[field] = String(row[field]);
  }

  const f = fixture({
    responses: [
      [{ ...authority, authorizedBy: "1" }],
      [row]
    ]
  });

  const result = await f.run();

  assert.equal(result.status, "selected");
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.durationHours, 72);
  assert.equal(result.repliesEnabled, true);
});

test("original snapshot generation remains explicit", async () => {
  const f = fixture({
    responses: [
      [authority],
      [{
        ...scope,
        initialAuthorityGeneration: otherId
      }]
    ]
  });

  const result = await f.run();

  assert.equal(result.authorityGeneration, generation);
  assert.equal(result.initialAuthorityGeneration, otherId);
});

test("no active campaign returns explicit empty scope", async () => {
  const f = fixture({ responses: [[]] });

  const result = await f.run();

  assert.equal(result.status, "none");
  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.calls.length, 1);
});

test("disabled campaign performs no inspection", async () => {
  const f = fixture({ enabled: false });

  assert.equal((await f.run()).status, "disabled");
  assert.equal(f.events.length, 0);
});

for (const flag of [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED"
]) {
  for (const value of [
    undefined, "", "false", "TRUE", "1"
  ]) {
    test("explicit flag required: " + flag + "/" + value, async () => {
      const f = fixture({
        env: { [flag]: value }
      });

      assert.equal((await f.run()).status, "disabled");
      assert.equal(f.events.length, 0);
    });
  }
}

for (const id of [
  undefined, null, "", 123, "invalid",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid incoming scope execution identity", async () => {
    const f = fixture();

    await assert.rejects(
      () => f.run(id, "incoming_sync"),
      /CAMPAIGN_INCOMING_SCOPE_EXECUTION_INVALID/
    );

    assert.equal(f.events.length, 0);
  });
}

for (const stage of [
  undefined, null, "", "registration_outreach",
  "finalizing", "INCOMING_SYNC"
]) {
  test("invalid scope stage: " + String(stage), async () => {
    const f = fixture();

    await assert.rejects(
      () => f.run(runId, stage),
      /CAMPAIGN_INCOMING_SCOPE_EXECUTION_INVALID/
    );

    assert.equal(f.events.length, 0);
  });
}

test("missing executive identity prevents scope inspection", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: "" }
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_INCOMING_SCOPE_ADMIN_UNAVAILABLE/
  );

  assert.equal(f.events.length, 0);
});

for (const fence of [
  null,
  undefined,
  {},
  { ...validFence("incoming_sync"), runId: otherId },
  validFence("incoming_replies"),
  { ...validFence("incoming_sync"), ownershipVerified: false },
  { ...validFence("incoming_sync"), schedulerLockedInTransaction: false }
]) {
  test("unverified scheduler fence prevents scope queries", async () => {
    const f = fixture({ fence });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_INCOMING_SCOPE_OWNERSHIP_UNVERIFIED/
    );

    assert.equal(f.calls.length, 0);
  });
}

for (const rows of [
  undefined, null, {}, [null], [[]],
  [123], [authority, authority]
]) {
  test("invalid active authority result", async () => {
    const f = fixture({
      responses: [rows]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_INCOMING_SCOPE_(INVALID|AMBIGUOUS)/
    );
  });

  test("invalid committed scope result", async () => {
    const f = fixture({
      responses: [[authority], rows]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_INCOMING_SCOPE_(INVALID|AMBIGUOUS)/
    );
  });
}

for (const patch of [
  { authorityGeneration: runId },
  { authorityGeneration: null },
  { authorityGeneration: "invalid" },
  { authorizedBy: 0 },
  { authorizedBy: -1 },
  { authorizedBy: true },
  { authorizedBy: "01" },
  { authorizedBy: 2147483648 }
]) {
  test("invalid persisted authority identity", async () => {
    const f = fixture({
      responses: [[{
        ...authority,
        ...patch
      }]]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_INCOMING_SCOPE_AUTHORITY_INVALID/
    );

    assert.equal(f.calls.length, 1);
  });
}

test("active grant without original scope cannot qualify", async () => {
  const f = fixture({
    responses: [[authority], []]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_INCOMING_SCOPE_UNVERIFIED/
  );
});

const invalidScopes = [
  { campaignRequestId: null },
  { campaignRequestId: runId },
  { campaignRequestId: generation },
  { initialAuthorityGeneration: null },
  { initialAuthorityGeneration: runId },
  { initialAuthorityGeneration: campaignRequestId },
  { authorityGeneration: otherId },
  { authorizedBy: 2 },
  { authorizedBy: true },
  { authorizedAfter: 0 },
  { authorizedAfter: null },
  { authorizedAfter: start + 120 },
  { databaseNow: start - 1 },
  { databaseNow: expiry },
  { databaseNow: expiry + 1 },
  { databaseNow: null },
  { databaseNow: NaN },
  { expiresAt: null },
  { expiresAt: expiry - 1 },
  { expiresAt: expiry + 1 },
  { durationHours: 0 },
  { durationHours: 721 },
  { durationHours: 71 },
  { durationHours: 72.5 },
  { durationHours: "072" }
];

for (const patch of invalidScopes) {
  test("invalid scope identity or chronology: " + JSON.stringify(patch), async () => {
    const f = fixture({
      responses: [
        [authority],
        [{ ...scope, ...patch }]
      ]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_INCOMING_SCOPE_INVALID/
    );
  });
}

for (const field of [
  "repliesEnabled",
  "notificationsEnabled"
]) {
  for (const value of [
    undefined, null, true, false, "", "true",
    "false", "01", 2, -1, 0.5
  ]) {
    test("malformed permission: " + field + "/" + String(value), async () => {
      const f = fixture({
        responses: [
          [authority],
          [{ ...scope, [field]: value }]
        ]
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_INCOMING_SCOPE_INVALID/
      );
    });
  }
}

test("exact authorized start is accepted", async () => {
  const f = fixture({
    responses: [
      [authority],
      [{ ...scope, databaseNow: start }]
    ]
  });

  assert.equal((await f.run()).status, "selected");
});

test("last authorized second is accepted", async () => {
  const f = fixture({
    responses: [
      [authority],
      [{ ...scope, databaseNow: expiry - 1 }]
    ]
  });

  assert.equal((await f.run()).status, "selected");
});

for (const duration of [1, 720]) {
  test("permitted duration boundary: " + duration, async () => {
    const f = fixture({
      responses: [
        [authority],
        [{
          ...scope,
          durationHours: duration,
          expiresAt: start + duration * 3600
        }]
      ]
    });

    assert.equal(
      (await f.run()).durationHours,
      duration
    );
  });
}

for (const index of [0, 1]) {
  test("scope storage failure is not retried: " + index, async () => {
    const f = fixture({ errorAt: index });

    await assert.rejects(
      () => f.run(),
      /Storage unavailable/
    );

    assert.equal(f.calls.length, index + 1);
  });
}

test("fence failure prevents scope inspection", async () => {
  const f = fixture({
    fenceError: new Error("Ownership unavailable")
  });

  await assert.rejects(
    () => f.run(),
    /Ownership unavailable/
  );

  assert.equal(f.calls.length, 0);
});

for (const stage of [
  "fence", "read-0", "read-1"
]) {
  for (const modify of [
    controls => controls.disable(),
    controls => {
      controls.env.SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED =
        "false";
    },
    controls => {
      controls.env.SKIPPER_CORRESPONDENCE_SYNC_ENABLED =
        "false";
    },
    controls => {
      controls.env.ADMIN_USERNAME = "different-executive";
    }
  ]) {
    test("activation changed during " + stage, async () => {
      const f = fixture({
        checkpoint(name, controls) {
          if (name === stage) modify(controls);
        }
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_INCOMING_SCOPE_DISABLED/
      );
    });
  }

  test("cancellation during " + stage + " denies scope", async () => {
    const controller = new AbortController();

    const f = fixture({
      checkpoint(name) {
        if (name === stage) controller.abort();
      }
    });

    await assert.rejects(
      () => f.run(
        runId,
        "incoming_sync",
        controller.signal
      )
    );
  });
}

test("pre-cancellation prevents scope inspection", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    () => f.run(
      runId,
      "incoming_sync",
      controller.signal
    )
  );

  assert.equal(f.events.length, 0);
});

test("original cancellation signal reaches fence", async () => {
  const controller = new AbortController();

  const f = fixture();

  await f.run(
    runId,
    "incoming_replies",
    controller.signal
  );

  assert.deepEqual(
    f.fenceCalls[0],
    [runId, "incoming_replies", controller.signal]
  );
});

const contracts = [
  ["campaign authority", /a\.authorityKind = 'campaign'/],
  ["registration workflow", /a\.workflow = 'registration_outreach'/],
  ["pending-account audience", /s\.audience = 'pending_accounts'/],
  ["fingerprint version", /s\.fingerprintVersion = 2/],
  ["committed grant", /g\.status = 'committed'/],
  ["grant action", /g\.action = 'grant'/],
  ["exact generation", /BINARY a\.authorityGeneration\s*=\s*BINARY \?/],
  ["exact executive owner", /a\.authorizedBy = \?/],
  ["active executive", /admin\.isActive = 1/],
  ["approved executive", /admin\.isApproved = 1/],
  ["unrevoked authority", /a\.revokedAt IS NULL/],
  ["unsuspended authority", /a\.suspendedAt IS NULL/],
  ["unexpired authority", /a\.expiresAt > UTC_TIMESTAMP\(\)/],
  ["original snapshot", /snap\.recipientCount > 0/],
  ["original grant generation", /g\.resultingAuthorityGeneration\s*=\s*snap\.initialAuthorityGeneration/],
  ["exact duration", /TIMESTAMPDIFF\([\s\S]*?\) = s\.durationHours \* 3600/],
  ["reply permission", /s\.repliesEnabled IN \(0, 1\)/],
  ["notification permission", /s\.notificationsEnabled IN \(0, 1\)/],
  ["database clock", /UNIX_TIMESTAMP\(UTC_TIMESTAMP\(\)\)/],
  ["bounded locking inspection", /LIMIT 2\s+FOR UPDATE/]
];

for (const [label, pattern] of contracts) {
  test("Scope SQL: " + label, async () => {
    const f = fixture();
    await f.run();

    assert.match(f.calls[1].text, pattern);
  });
}

test("scope inspection pins exact generation and executive", async () => {
  const f = fixture();
  await f.run();

  assert.deepEqual(
    f.calls[1].values,
    [generation, 1, "executive-test"]
  );
});

test("scope queries are read-only and transaction-owned", async () => {
  const f = fixture();
  await f.run();

  for (const query of f.calls) {
    assert.match(query.text.trim(), /^SELECT\b/);
    assert.match(query.text, /LIMIT 2\s+FOR UPDATE/);

    assert.doesNotMatch(
      query.text,
      /\b(INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i
    );
  }
});

test("scope cannot independently access mailbox or transmit", () => {
  assert.doesNotMatch(
    source,
    /fetch\(|withSkipperCommercialDb\(|getActiveSkipperPilotAuthorization\(|INSERT INTO|UPDATE skipper_|DELETE FROM/
  );
});

for (const [version, bit, expected] of [[2, null, false], [3, 0, false], [3, 1, true], ["3", "1", true]]) {
  test("persisted specialist policy is evidence only: " + version + "/" + bit, async () => {
    const f = fixture({ responses: [[authority], [{ ...scope, fingerprintVersion: version, specialistConsultationEnabled: bit }]] });
    const result = await f.run();
    assert.equal(result.status, "selected");
    assert.equal(result.specialistConsultationEnabled, expected);
    assert.equal(result.specialistConsultationAuthorized, false);
    assert.equal(result.replyAuthorized, false);
    assert.equal(result.transmissionAuthorized, false);
    assert.equal(result.commitConfirmed, false);
  });
}

for (const [version, bit] of [[2, 0], [2, 1], [2, undefined], [3, null], [3, undefined], [3, 2], [3, -0], [3, true], [3, "01"], [4, 1], ["03", 1]]) {
  test("invalid specialist policy fails closed: " + String(version) + "/" + String(bit), async () => {
    const f = fixture({ responses: [[authority], [{ ...scope, fingerprintVersion: version, specialistConsultationEnabled: bit }]] });
    await assert.rejects(f.run(), /CAMPAIGN_INCOMING_SCOPE_INVALID/);
  });
}
