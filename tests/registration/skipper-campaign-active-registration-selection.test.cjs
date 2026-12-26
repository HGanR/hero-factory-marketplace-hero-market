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

const authority = Object.freeze({
  authorityGeneration: generation,
  authorizedBy: 1
});

const scope = Object.freeze({
  campaignRequestId,
  authorityGeneration: generation,
  authorizedBy: 1
});

const fence = Object.freeze({
  runId,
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
    "skipper-campaign-active-registration-selection.ts"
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
  const connectionSignals = [];

  let enabled = options.enabled !== false;

  const env = {
    ADMIN_USERNAME: "executive-test",
    SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: "true",
    ...options.env
  };

  function checkpoint(name) {
    if (options.checkpoint) {
      options.checkpoint(name, {
        env,
        disable() {
          enabled = false;
        }
      });
    }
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

    "./skipper-commercial-db": {
      async withSkipperCommercialDb(fn, signal) {
        events.push("connect");
        connectionSignals.push(signal);

        if (options.connectionError) {
          throw options.connectionError;
        }

        return fn({
          async transaction(fn) {
            events.push("begin");

            try {
              const result = await fn(transaction);

              if (options.commitError) {
                throw options.commitError;
              }

              events.push("commit");
              checkpoint("commit");

              return result;
            } catch (error) {
              events.push("reject");
              throw error;
            }
          }
        });
      }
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
          const parsed = Number(value);

          return Number.isSafeInteger(parsed)
            ? parsed
            : NaN;
        }

        return NaN;
      }
    },

    "./skipper-campaign-registration-claim": {
      campaignRegistrationEnabled: () => enabled
    },

    "./skipper-campaign-execution-fence": {
      async inspectLockedSkipperCampaignExecutionFence(
        tx, id, signal
      ) {
        assert.equal(tx, transaction);

        fenceCalls.push([id, signal]);
        events.push("fence");

        if (options.fenceError) {
          throw options.fenceError;
        }

        checkpoint("fence");

        return Object.hasOwn(options, "fence")
          ? options.fence
          : fence;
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
    connectionSignals,

    run(...args) {
      return module.exports
        .selectSkipperActiveRegistrationCampaign(
          ...(args.length ? args : [runId])
        );
    }
  };
}

test("verified campaign returns restricted frozen selection", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.status, "selected");
  assert.equal(result.campaignRunId, runId);
  assert.equal(result.campaignRequestId, campaignRequestId);
  assert.equal(result.authorityGeneration, generation);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.selectionOnly, true);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(result.recoveryAuthorized, false);
  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(Object.isFrozen(result), true);

  assert.deepEqual(f.events, [
    "connect", "begin", "fence",
    "read-0", "read-1", "commit"
  ]);
});

test("no active campaign returns explicit empty selection", async () => {
  const f = fixture({ responses: [[]] });
  const result = await f.run();

  assert.equal(result.status, "none");
  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.calls.length, 1);
});

test("disabled campaign performs no connection", async () => {
  const f = fixture({ enabled: false });

  assert.equal((await f.run()).status, "disabled");
  assert.equal(f.events.length, 0);
});

for (const value of [
  undefined, "", "false", "TRUE", "1"
]) {
  test("provider activation must be explicit: " + value, async () => {
    const f = fixture({
      env: {
        SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED: value
      }
    });

    assert.equal((await f.run()).status, "disabled");
    assert.equal(f.events.length, 0);
  });
}

for (const value of [
  undefined, null, "", 123, true,
  "invalid",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  runId + "\n"
]) {
  test("invalid run identity: " + String(value), async () => {
    const f = fixture();

    await assert.rejects(
      () => f.run(value),
      /CAMPAIGN_SELECTION_RUN_INVALID/
    );

    assert.equal(f.events.length, 0);
  });
}

for (const value of [undefined, "", " "]) {
  test("missing executive identity: " + String(value), async () => {
    const f = fixture({
      env: { ADMIN_USERNAME: value }
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_ADMIN_UNAVAILABLE/
    );

    assert.equal(f.events.length, 0);
  });
}

for (const value of [
  null,
  undefined,
  {},
  { ...fence, runId: otherId },
  { ...fence, stage: "incoming_replies" },
  { ...fence, ownershipVerified: false },
  { ...fence, schedulerLockedInTransaction: false }
]) {
  test("invalid scheduler fence prevents selection", async () => {
    const f = fixture({ fence: value });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_OWNERSHIP_UNVERIFIED/
    );

    assert.equal(f.calls.length, 0);
  });
}

const malformedResults = [
  null,
  undefined,
  {},
  [null],
  [[]],
  [123],
  ["invalid"],
  [authority, authority]
];

for (const rows of malformedResults) {
  test("malformed authority result fails closed", async () => {
    const f = fixture({ responses: [rows] });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_(INVALID|AMBIGUOUS)/
    );

    assert.equal(f.calls.length, 1);
  });

  test("malformed scope result fails closed", async () => {
    const f = fixture({
      responses: [[authority], rows]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_(INVALID|AMBIGUOUS)/
    );

    assert.equal(f.calls.length, 2);
  });
}

for (const value of [
  null, undefined, "", 123, "invalid",
  runId,
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test("invalid authority generation: " + String(value), async () => {
    const f = fixture({
      responses: [[{
        ...authority,
        authorityGeneration: value
      }]]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_AUTHORITY_INVALID/
    );

    assert.equal(f.calls.length, 1);
  });
}

for (const value of [
  null, undefined, true, 0, -1,
  1.5, NaN, Infinity, "01", 2147483648
]) {
  test("invalid executive ownership: " + String(value), async () => {
    const f = fixture({
      responses: [[{
        ...authority,
        authorizedBy: value
      }]]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_AUTHORITY_INVALID/
    );

    assert.equal(f.calls.length, 1);
  });
}

test("canonical database integer strings are accepted", async () => {
  const f = fixture({
    responses: [
      [{ ...authority, authorizedBy: "1" }],
      [{ ...scope, authorizedBy: "1" }]
    ]
  });

  const result = await f.run();

  assert.equal(result.status, "selected");
  assert.equal(result.authorizedBy, 1);
});

test("active authority without committed scope requires review", async () => {
  const f = fixture({
    responses: [[authority], []]
  });

  await assert.rejects(
    () => f.run(),
    /CAMPAIGN_SELECTION_SCOPE_UNVERIFIED/
  );

  assert.equal(f.calls.length, 2);
  assert.equal(f.events.includes("commit"), false);
});

for (const patch of [
  { campaignRequestId: null },
  { campaignRequestId: undefined },
  { campaignRequestId: "invalid" },
  { campaignRequestId: runId },
  { campaignRequestId: generation },
  { authorityGeneration: otherId },
  { authorityGeneration: null },
  { authorizedBy: 2 },
  { authorizedBy: "01" },
  { authorizedBy: null }
]) {
  test("substituted campaign scope is rejected: " + JSON.stringify(patch), async () => {
    const f = fixture({
      responses: [
        [authority],
        [{ ...scope, ...patch }]
      ]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_SCOPE_INVALID/
    );

    assert.equal(f.calls.length, 2);
  });
}

for (const index of [0, 1]) {
  test("storage failure is not retried: " + index, async () => {
    const f = fixture({ errorAt: index });

    await assert.rejects(
      () => f.run(),
      /Storage unavailable/
    );

    assert.equal(f.calls.length, index + 1);
  });
}

for (const key of [
  "connectionError",
  "fenceError",
  "commitError"
]) {
  test("unconfirmed selection cannot return success: " + key, async () => {
    const f = fixture({
      [key]: new Error("Unconfirmed operation")
    });

    await assert.rejects(
      () => f.run(),
      /Unconfirmed operation/
    );
  });
}

test("pre-cancellation performs no storage access", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    () => f.run(runId, controller.signal)
  );

  assert.equal(f.events.length, 0);
});

for (const stage of [
  "fence", "read-0", "read-1", "commit"
]) {
  test("disablement at " + stage + " prevents selection", async () => {
    const f = fixture({
      checkpoint(name, controls) {
        if (name === stage) controls.disable();
      }
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_DISABLED/
    );
  });

  test("provider disablement at " + stage + " prevents selection", async () => {
    const f = fixture({
      checkpoint(name, controls) {
        if (name === stage) {
          controls.env
            .SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED =
              "false";
        }
      }
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_DISABLED/
    );
  });

  test("executive substitution at " + stage + " prevents selection", async () => {
    const f = fixture({
      checkpoint(name, controls) {
        if (name === stage) {
          controls.env.ADMIN_USERNAME =
            "different-executive";
        }
      }
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_SELECTION_DISABLED/
    );
  });

  test("cancellation at " + stage + " prevents selection", async () => {
    const controller = new AbortController();

    const f = fixture({
      checkpoint(name) {
        if (name === stage) controller.abort();
      }
    });

    await assert.rejects(
      () => f.run(runId, controller.signal)
    );
  });
}

test("original signal reaches connection and scheduler fence", async () => {
  const controller = new AbortController();
  const f = fixture();

  await f.run(runId, controller.signal);

  assert.equal(
    f.connectionSignals[0],
    controller.signal
  );

  assert.deepEqual(
    f.fenceCalls[0],
    [runId, controller.signal]
  );
});

test("scope inspection uses exact persisted authority", async () => {
  const f = fixture();

  await f.run();

  assert.equal(f.calls.length, 2);

  assert.deepEqual(
    f.calls[1].values,
    [generation, 1, "executive-test"]
  );
});

const authorityContracts = [
  ["registration workflow", /a\.workflow = 'registration_outreach'/],
  ["campaign classification", /a\.authorityKind = 'campaign'/],
  ["unrevoked authority", /a\.revokedAt IS NULL/],
  ["unsuspended authority", /a\.suspendedAt IS NULL/],
  ["active start", /a\.authorizedAt <= UTC_TIMESTAMP\(\)/],
  ["unexpired authority", /a\.expiresAt > UTC_TIMESTAMP\(\)/],
  ["bounded locking query", /LIMIT 2\s+FOR UPDATE/]
];

for (const [label, pattern] of authorityContracts) {
  test("Authority SQL: " + label, async () => {
    const f = fixture();
    await f.run();

    assert.match(f.calls[0].text, pattern);
    assert.match(f.calls[1].text, pattern);
  });
}

const scopeContracts = [
  ["authority binding", /JOIN skipper_campaign_authority_bindings b/],
  ["persisted scope", /JOIN skipper_campaign_scopes s/],
  ["governance journal", /JOIN skipper_governance_requests g/],
  ["completed snapshot", /JOIN skipper_campaign_recipient_snapshots snap/],
  ["initial binding", /JOIN skipper_campaign_authority_bindings initialBinding/],
  ["exact generation", /BINARY a\.authorityGeneration\s*=\s*BINARY \?/],
  ["exact executive owner", /a\.authorizedBy = \?/],
  ["fingerprint version", /s\.fingerprintVersion = 2/],
  ["pending-account audience", /s\.audience = 'pending_accounts'/],
  ["scope ownership", /s\.adminUserId = a\.authorizedBy/],
  ["bounded duration", /s\.durationHours BETWEEN 1 AND 720/],
  ["reply scope", /s\.repliesEnabled IN \(0, 1\)/],
  ["notification scope", /s\.notificationsEnabled IN \(0, 1\)/],
  ["committed grant", /g\.status = 'committed'/],
  ["grant action", /g\.action = 'grant'/],
  ["grant workflow", /g\.workflow = 'registration_outreach'/],
  ["grant owner", /g\.adminUserId = s\.adminUserId/],
  ["original fingerprint", /g\.requestFingerprint\s*=\s*s\.requestFingerprint/],
  ["audit identity", /g\.auditId IS NOT NULL/],
  ["resolved grant", /g\.resolvedAt IS NOT NULL/],
  ["no rejection", /g\.rejectionCode IS NULL/],
  ["original authority generation", /g\.resultingAuthorityGeneration\s*=\s*snap\.initialAuthorityGeneration/],
  ["nonempty snapshot", /snap\.recipientCount > 0/],
  ["snapshot chronology", /snap\.completedAt >= a\.authorizedAt/],
  ["completed before grant resolution", /snap\.completedAt <= g\.resolvedAt/],
  ["grant not in future", /g\.resolvedAt <= UTC_TIMESTAMP\(\)/],
  ["exact duration", /TIMESTAMPDIFF\([\s\S]*?\) = s\.durationHours \* 3600/],
  ["exact executive username", /BINARY admin\.username\s*=\s*BINARY \?/],
  ["active executive", /admin\.isActive = 1/],
  ["approved executive", /admin\.isApproved = 1/]
];

for (const [label, pattern] of scopeContracts) {
  test("Scope SQL: " + label, async () => {
    const f = fixture();
    await f.run();

    assert.match(f.calls[1].text, pattern);
  });
}

test("selector uses read-only transaction-owned queries", async () => {
  const f = fixture();
  await f.run();

  for (const query of f.calls) {
    assert.match(query.text.trim(), /^SELECT\b/);

    assert.doesNotMatch(
      query.text,
      /\b(INSERT|DELETE|ALTER|DROP|REPLACE|TRUNCATE)\b/i
    );

    assert.doesNotMatch(
      query.text,
      /\bUPDATE\s+skipper_/i
    );
  }
});

test("selector has no independent execution capability", () => {
  assert.doesNotMatch(
    source,
    /fetch\(|gmail\.googleapis|executeSkipperCampaignSingleTransmission\(|claimSkipperCampaignRegistration\(|getActiveSkipperPilotAuthorization\(/
  );
});
