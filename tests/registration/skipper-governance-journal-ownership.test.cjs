const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const crypto = require("node:crypto");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

function load(filename, dependencies = {}, env = {}) {
  const mod = { exports: {} };

  const source = fs.readFileSync(
    path.join(root, filename),
    "utf8"
  );

  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  vm.runInNewContext(code, {
    module: mod,
    exports: mod.exports,
    Buffer,
    process: { env },
    require(name) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return crypto;

      if (Object.hasOwn(dependencies, name)) {
        return dependencies[name];
      }

      throw new Error(
        "Unexpected dependency: " + name
      );
    }
  });

  return mod.exports;
}


const generation = load(
  "skipper-authority-generation.ts"
);

const integer = load(
  "skipper-database-integer.ts"
);

const fingerprint = load(
  "skipper-governance-fingerprint.ts",
  {
    "./skipper-authority-generation": generation,
    "./skipper-campaign-scope": load("skipper-campaign-scope.ts")
  }
);

const input = Object.freeze({
  requestId: "11111111-1111-4111-8111-111111111111",
  adminUserId: 1,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Executive approved standing authority.",
  humanConfirmed: true,
  expectedAuthorityGeneration: null,
  durationHours: 24
});


function fixture(options = {}) {
  const queries = [];

  const row = {
    requestId: input.requestId,
    adminUserId: input.adminUserId,
    workflow: input.workflow,
    action: input.action,
    requestFingerprint:
      fingerprint.createGovernanceFingerprint(input),
    expectedAuthorityGeneration: null,
    status: "pending",
    auditId: null,
    resultingAuthorityGeneration: null,
    rejectionCode: null,
    resolvedAt: null,
    createdAfter: 1700000000,
    databaseNow: 1700000010,
    ...options.row
  };

  const owner = load(
    "skipper-governance-journal-ownership.ts",
    {
      "drizzle-orm": {
        sql(strings, ...values) {
          return {
            text: strings.join("?"),
            values
          };
        }
      },
      "./skipper-governance-fingerprint": fingerprint,
      "./skipper-database-integer": integer
    },
    {
      ADMIN_USERNAME:
        Object.hasOwn(options, "username")
          ? options.username
          : "executive",
      ...options.env
    }
  );

  const tx = {
    async execute(query) {
      queries.push(query);

      if (/FROM marketplace_users/i.test(query.text)) {
        options.afterAdmin?.();

        return Object.hasOwn(options, "admin")
          ? options.admin
          : [[{ id: 1 }], []];
      }

      if (
        /FROM skipper_governance_requests/i
          .test(query.text)
      ) {
        options.afterJournal?.();

        if (options.storageFailure) {
          throw new Error("STORAGE_FAILURE");
        }

        return Object.hasOwn(options, "journal")
          ? options.journal
          : [[row], []];
      }

      if (
        /FROM skipper_campaign_scopes/i.test(query.text)
      ) {
        options.afterCampaign?.();

        if (options.campaignStorageFailure) {
          throw new Error("CAMPAIGN_STORAGE_FAILURE");
        }

        return options.campaign;
      }

      throw new Error("UNEXPECTED_SQL");
    }
  };

  return {
    queries,
    row,
    run(request = input, signal) {
      return owner.lockPendingGovernanceRequest(
        tx, request, signal
      );
    }
  };
}

test("exact pending request returns immutable evidence", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.requestId, input.requestId);
  assert.equal(result.adminUserId, input.adminUserId);
  assert.equal(result.workflow, input.workflow);
  assert.equal(result.action, input.action);
  assert.equal(result.status, "pending");
  assert.equal(result.expectedAuthorityGeneration, null);

  assert.equal(
    result.requestFingerprint,
    fingerprint.createGovernanceFingerprint(input)
  );

  assert.equal(f.queries.length, 2);
});

test("administrator is locked before journal", async () => {
  const f = fixture();
  await f.run();

  assert.match(
    f.queries[0].text,
    /FROM marketplace_users/i
  );

  assert.match(
    f.queries[1].text,
    /FROM skipper_governance_requests/i
  );

  for (const query of f.queries) {
    assert.match(query.text, /FOR UPDATE/i);
    assert.match(query.text, /LIMIT 2/i);

    assert.doesNotMatch(
      query.text,
      /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i
    );
  }

  assert.deepEqual(
    Array.from(f.queries[0].values),
    [1, "executive"]
  );

  assert.deepEqual(
    Array.from(f.queries[1].values),
    [input.requestId, 1]
  );
});

test("executive eligibility is revalidated", async () => {
  const f = fixture();
  await f.run();

  const query = f.queries[0].text;

  assert.match(query, /isActive\s*=\s*1/);
  assert.match(query, /isApproved\s*=\s*1/);
  assert.match(query, /BINARY username/i);
});

test("invalid input cannot reach storage", async () => {
  for (const value of [
    null,
    [],
    {},
    { ...input, requestId: "invalid" },
    { ...input, humanConfirmed: false }
  ]) {
    const f = fixture();

    await assert.rejects(f.run(value));

    assert.equal(f.queries.length, 0);
  }
});

test("missing executive configuration denies storage access", async () => {
  const f = fixture({ username: " " });

  await assert.rejects(
    f.run(),
    /EXECUTIVE_IDENTITY_UNAVAILABLE/
  );

  assert.equal(f.queries.length, 0);
});

for (const [name, admin] of [
  ["missing executive", [[], []]],
  ["incorrect executive", [[{ id: 2 }], []]],
  ["ambiguous executive", [[{ id: 1 }, { id: 1 }], []]],
  ["malformed executive", null],
  ["null executive row", [[null], []]],
  ["array executive row", [[[]], []]],
  ["noncanonical executive", [[{ id: "01" }], []]]
]) {
  test(name + " cannot acquire journal ownership", async () => {
    const f = fixture({ admin });

    await assert.rejects(
      f.run(),
      /EXECUTIVE_AUTHORITY_REQUIRED/
    );

    assert.equal(f.queries.length, 1);
  });
}

test("canonical database decimal evidence is accepted", async () => {
  const f = fixture({
    admin: [[{ id: "1" }], []],
    row: {
      adminUserId: "1",
      createdAfter: "1700000000",
      databaseNow: "1700000010"
    }
  });

  const result = await f.run();

  assert.equal(result.adminUserId, 1);
  assert.equal(result.status, "pending");
});

for (const [name, journal, error] of [
  ["missing journal", [[], []],
    /GOVERNANCE_REQUEST_NOT_FOUND/],
  ["ambiguous journal", [[{}, {}], []],
    /AMBIGUOUS_GOVERNANCE_REQUEST/],
  ["malformed journal", null,
    /INVALID_JOURNAL_READBACK/],
  ["null journal row", [[null], []],
    /INVALID_JOURNAL_READBACK/],
  ["array journal row", [[[]], []],
    /INVALID_JOURNAL_READBACK/]
]) {
  test(name + " fails closed", async () => {
    const f = fixture({ journal });

    await assert.rejects(f.run(), error);

    assert.equal(f.queries.length, 2);
  });
}

for (const [name, row] of [
  ["substituted request ID",
    { requestId: "22222222-2222-4222-8222-222222222222" }],
  ["substituted administrator",
    { adminUserId: 2 }],
  ["substituted workflow",
    { workflow: "incoming_reply" }],
  ["substituted action",
    { action: "revoke" }],
  ["substituted fingerprint",
    { requestFingerprint: "a".repeat(64) }],
  ["malformed fingerprint",
    { requestFingerprint: "invalid" }],
  ["substituted authority generation",
    { expectedAuthorityGeneration:
      "33333333-3333-4333-8333-333333333333" }]
]) {
  test(name + " denies execution ownership", async () => {
    const f = fixture({ row });

    await assert.rejects(
      f.run(),
      /GOVERNANCE_REQUEST_MISMATCH/
    );
  });
}

for (const status of ["committed", "rejected"]) {
  test(status + " request cannot execute again", async () => {
    const f = fixture({
      row: { status }
    });

    await assert.rejects(
      f.run(),
      /GOVERNANCE_REQUEST_ALREADY_RESOLVED/
    );
  });
}

for (const [name, row] of [
  ["unknown status", { status: "processing" }],
  ["pending audit", { auditId: "unexpected" }],
  ["pending resulting generation",
    { resultingAuthorityGeneration: "unexpected" }],
  ["pending rejection", { rejectionCode: "unexpected" }],
  ["pending resolution", { resolvedAt: "unexpected" }],
  ["missing outcome evidence", { auditId: undefined }]
]) {
  test(name + " fails closed", async () => {
    const f = fixture({ row });

    await assert.rejects(
      f.run(),
      /INVALID_JOURNAL_STATE/
    );
  });
}

for (const [name, row] of [
  ["future creation",
    { createdAfter: 1700000011 }],
  ["zero creation",
    { createdAfter: 0 }],
  ["invalid database clock",
    { databaseNow: true }],
  ["noncanonical creation",
    { createdAfter: "01700000000" }],
  ["missing creation",
    { createdAfter: undefined }],
  ["negative database clock",
    { databaseNow: -1 }]
]) {
  test(name + " denies ownership", async () => {
    const f = fixture({ row });

    await assert.rejects(
      f.run(),
      /INVALID_JOURNAL_TIMESTAMP/
    );
  });
}

test("changed rationale cannot reuse registered fingerprint", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({
      ...input,
      rationale: "Substituted executive instructions."
    }),
    /GOVERNANCE_REQUEST_MISMATCH/
  );
});

test("changed duration cannot reuse registered fingerprint", async () => {
  const f = fixture();

  await assert.rejects(
    f.run({ ...input, durationHours: 720 }),
    /GOVERNANCE_REQUEST_MISMATCH/
  );
});

test("pre-aborted request never reaches storage", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.run(input, controller.signal)
  );

  assert.equal(f.queries.length, 0);
});

for (const stage of ["afterAdmin", "afterJournal"]) {
  test("cancellation at " + stage + " denies ownership", async () => {
    const controller = new AbortController();

    const f = fixture({
      [stage]() {
        controller.abort();
      }
    });

    await assert.rejects(
      f.run(input, controller.signal)
    );

    assert.equal(
      f.queries.length,
      stage === "afterAdmin" ? 1 : 2
    );
  });
}

test("storage failure never grants ownership", async () => {
  const f = fixture({ storageFailure: true });

  await assert.rejects(
    f.run(),
    /STORAGE_FAILURE/
  );

  assert.equal(f.queries.length, 2);
});

test("caller mutation cannot substitute reviewed decision", async () => {
  const request = { ...input };

  const f = fixture({
    afterAdmin() {
      request.durationHours = 720;
      request.rationale = "Changed after ownership started.";
    }
  });

  const result = await f.run(request);

  assert.equal(
    result.requestFingerprint,
    fingerprint.createGovernanceFingerprint(input)
  );
});


const campaignRequest = Object.freeze({
  ...input,
  durationHours: 72,
  campaignScope: Object.freeze({
    audience: "pending_accounts",
    durationHours: 72,
    replies: true,
    notify: true
  })
});

const campaignFingerprint =
  fingerprint.createGovernanceFingerprint(
    campaignRequest
  );

const campaignRow = Object.freeze({
  requestId: campaignRequest.requestId,
  requestFingerprint: campaignFingerprint,
  fingerprintVersion: 2,
  specialistConsultationEnabled: null,
  adminUserId: 1,
  audience: "pending_accounts",
  durationHours: 72,
  repliesEnabled: 1,
  notificationsEnabled: 1
});

function campaignFixture(options = {}) {
  return fixture({
    ...options,
    row: {
      requestFingerprint: campaignFingerprint,
      ...options.row
    },
    campaign: Object.hasOwn(options, "campaign")
      ? options.campaign
      : [[campaignRow], []]
  });
}

test("exact campaign scope acquires locked ownership", async () => {
  const f = campaignFixture();

  const result = await f.run(campaignRequest);

  assert.equal(result.requestFingerprint, campaignFingerprint);
  assert.equal(result.status, "pending");
  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.queries.length, 3);

  assert.match(
    f.queries[2].text,
    /FROM skipper_campaign_scopes/i
  );

  assert.match(f.queries[2].text, /FOR UPDATE/i);

  assert.deepEqual(
    Array.from(f.queries[2].values),
    [campaignRequest.requestId]
  );
});

for (const [field, value] of [
  ["requestId", "substituted"],
  ["requestFingerprint", "0".repeat(64)],
  ["fingerprintVersion", 1],
  ["adminUserId", 2],
  ["audience", "future_enrollments"],
  ["durationHours", 73],
  ["repliesEnabled", 0],
  ["notificationsEnabled", 0],
  ["durationHours", "072"],
  ["repliesEnabled", true],
  ["notificationsEnabled", null]
]) {
  test("campaign rejects substituted " + field + ": " + value, async () => {
    const f = campaignFixture({
      campaign: [[{
        ...campaignRow,
        [field]: value
      }], []]
    });

    await assert.rejects(
      f.run(campaignRequest),
      /CAMPAIGN_SCOPE_MISMATCH/
    );
  });
}

test("canonical database decimals preserve campaign ownership", async () => {
  const f = campaignFixture({
    campaign: [[{
      ...campaignRow,
      fingerprintVersion: "2",
      adminUserId: "1",
      durationHours: "72",
      repliesEnabled: "1",
      notificationsEnabled: "1"
    }], []]
  });

  const result = await f.run(campaignRequest);

  assert.equal(result.status, "pending");
});

test("missing or ambiguous campaign records fail closed", async () => {
  for (const campaign of [
    undefined,
    null,
    [],
    [[], []],
    [[campaignRow, campaignRow], []]
  ]) {
    const f = campaignFixture({ campaign });

    await assert.rejects(
      f.run(campaignRequest),
      /CAMPAIGN_SCOPE_UNAVAILABLE/
    );
  }
});

test("campaign storage failure denies ownership", async () => {
  const f = campaignFixture({
    campaignStorageFailure: true
  });

  await assert.rejects(
    f.run(campaignRequest),
    /CAMPAIGN_STORAGE_FAILURE/
  );
});

test("campaign cancellation denies ownership", async () => {
  const controller = new AbortController();

  const f = campaignFixture({
    afterCampaign() {
      controller.abort();
    }
  });

  await assert.rejects(
    f.run(campaignRequest, controller.signal)
  );

  assert.equal(f.queries.length, 3);
});

test("caller mutation cannot substitute campaign permissions", async () => {
  const mutable = {
    ...campaignRequest,
    campaignScope: {
      ...campaignRequest.campaignScope
    }
  };

  const f = campaignFixture({
    afterJournal() {
      mutable.campaignScope.replies = false;
      mutable.campaignScope.notify = false;
    }
  });

  const result = await f.run(mutable);

  assert.equal(
    result.requestFingerprint,
    campaignFingerprint
  );
});

test("legacy fingerprint cannot acquire campaign ownership", async () => {
  const f = campaignFixture({
    row: {
      requestFingerprint:
        fingerprint.createGovernanceFingerprint(input)
    }
  });

  await assert.rejects(
    f.run(campaignRequest),
    /GOVERNANCE_REQUEST_MISMATCH/
  );

  assert.equal(f.queries.length, 2);
});

test("removing campaign scope cannot reuse V2 journal", async () => {
  const f = campaignFixture();

  await assert.rejects(
    f.run({
      ...campaignRequest,
      campaignScope: undefined
    }),
    /GOVERNANCE_REQUEST_MISMATCH/
  );

  assert.equal(f.queries.length, 2);
});
