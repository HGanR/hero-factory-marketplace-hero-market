const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const { createHash } = require("node:crypto");
const { MySqlDialect } =
  require("drizzle-orm/mysql-core");

const dir = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

function loadModule(name, dependencies) {
  const filename = path.join(dir, name + ".ts");

  const compiled = ts.transpileModule(
    fs.readFileSync(filename, "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        strict: true,
      },
    }
  ).outputText;

  const loaded = { exports: {} };

  function restrictedRequire(name) {
    if (name === "server-only") return {};

    if (
      name === "node:crypto" ||
      name === "drizzle-orm"
    ) return require(name);

    if (
      Object.prototype.hasOwnProperty.call(
        dependencies,
        name
      )
    ) return dependencies[name];

    throw new Error(
      "Unexpected dependency: " + name
    );
  }

  vm.runInThisContext(
    "(function(require,module,exports){" +
      compiled +
      "\n})",
    { filename }
  )(
    restrictedRequire,
    loaded,
    loaded.exports
  );

  return loaded.exports;
}

// Load the actual authority shape validator.
// Dependencies unrelated to shape validation must
// never be invoked by historical recovery.

const authorityFile = path.join(
  dir,
  "skipper-campaign-transmission-authority.ts"
);

const authoritySource = fs.readFileSync(
  authorityFile,
  "utf8"
);

const authorityCompiled = ts.transpileModule(
  authoritySource,
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

const generationModule = loadModule(
  "skipper-authority-generation",
  {}
);

assert.equal(
  typeof generationModule.isSkipperAuthorityGeneration,
  "function"
);

const authorityModule = { exports: {} };

vm.runInThisContext(
  "(function(require,module,exports){" +
    authorityCompiled +
    "\n})",
  { filename: authorityFile }
)(
  name => {
    if (name === "server-only") return {};

    if (
      name === "node:crypto" ||
      name === "drizzle-orm"
    ) return require(name);

    if (name === "./skipper-authority-generation") {
      return Object.freeze({
        isSkipperAuthorityGeneration:
          generationModule.isSkipperAuthorityGeneration,

        createSkipperAuthorityGeneration() {
          throw new Error(
            "Authority generation creation forbidden"
          );
        },

        matchesSkipperAuthorityGeneration() {
          throw new Error(
            "Current authority comparison forbidden"
          );
        },
      });
    }

    return new Proxy({}, {
      get(_, property) {
        return () => {
          throw new Error(
            "Forbidden authority dependency: " +
            name + "." + String(property)
          );
        };
      },
    });
  },
  authorityModule,
  authorityModule.exports
);

const projectionModule = loadModule(
  "skipper-campaign-recovery-projection",
  {}
);

const {
  inspectLockedSkipperCampaignRecoveryProjection:
    inspectProjection,
} = loadModule(
  "skipper-campaign-registration-locked-evidence",
  {
    "./skipper-campaign-recovery-projection":
      projectionModule,

    "./skipper-campaign-transmission-authority": {
      isSkipperCampaignTransmissionAuthority:
        authorityModule.exports
          .isSkipperCampaignTransmissionAuthority,

      verifySkipperCampaignTransmissionAuthority() {
        throw new Error(
          "CURRENT_AUTHORITY_CHECK_FORBIDDEN"
        );
      },
    },
  }
);

const CAMPAIGN =
  "11111111-1111-4111-8111-111111111111";

const GENERATION =
  "22222222-2222-4222-8222-222222222222";

const CLAIM =
  "33333333-3333-4333-8333-333333333333";

const AUDIT =
  "44444444-4444-4444-8444-444444444444";

function reservation(memberId = 7) {
  return "skipper-" + createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

function authority(overrides = {}) {
  return {
    campaignRequestId: CAMPAIGN,
    authorityGeneration: GENERATION,
    registrationClaimId: CLAIM,
    adminUserId: 1,
    approvalId: "standing-" + CLAIM,
    memberId: 7,
    recipientEmail: "member@example.com",
    ...overrides,
  };
}

function row(overrides = {}) {
  return {
    campaignRequestId: CAMPAIGN,
    authorityGeneration: GENERATION,
    claimId: CLAIM,
    reservationId: reservation(),
    memberId: 7,
    originalAdministratorId: 1,
    recipientEmail: "member@example.com",
    approvalId: "standing-" + CLAIM,
    requestFingerprint: "a".repeat(64),
    auditId: AUDIT,
    claimedAt: "2026-12-25T12:00:00.000000Z",
    reviewedAt: "2026-12-25T12:05:00.000000Z",
    selectedAt: "2026-12-25T11:00:00.000000Z",
    boundAt: "2026-12-25T11:00:00.000000Z",
    snapshotCompletedAt:
      "2026-12-25T11:30:00.000000Z",
    sentAt: "2026-12-25T12:01:00.000000Z",
    gmailMessageId: "message_123",
    gmailThreadId: "thread_123",
    queueStatus: "review",
    authorizationMode: "campaign_registration",
    notificationStatus: "SENT",
    purpose: "initial_outreach",
    reconciliationRequired: "false",
    fingerprintVersion: 2,
    campaignMetadataVersion: "1",
    ...overrides,
  };
}

function transaction(rows = [row()], options = {}) {
  const calls = [];

  return {
    calls,

    async execute(query) {
      calls.push(query);

      if (options.error) throw options.error;

      if (options.onExecute) options.onExecute();

      return [rows];
    },
  };
}

async function inspect(tx, input = authority(), signal) {
  return inspectProjection(
    tx,
    input,
    reservation(),
    signal
  );
}

test("complete persisted projection is returned", async () => {
  const tx = transaction();
  const result = await inspect(tx);

  assert.ok(result);
  assert.equal(tx.calls.length, 1);
  assert.equal(result.evidenceProjectionVersion, 1);
  assert.equal(result.policyVersion, 1);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.projection), true);
  assert.equal(Object.keys(result.projection).length, 25);

  assert.equal(
    result.projection.registrationClaimId,
    CLAIM
  );

  assert.equal(
    result.projection.reconciliationRequired,
    false
  );

  assert.match(
    result.evidenceDigest,
    /^[a-f0-9]{64}$/
  );
});

test("digest matches canonical projection utility", async () => {
  const result = await inspect(transaction());

  assert.equal(
    result.evidenceDigest,
    projectionModule.createCampaignRecoveryEvidenceDigest(
      result.projection
    )
  );
});

test("database integer strings normalize consistently",
async () => {
  const original = await inspect(transaction());

  const converted = await inspect(transaction([
    row({
      memberId: "7",
      originalAdministratorId: "1",
      fingerprintVersion: "2",
      campaignMetadataVersion: 1,
    }),
  ]));

  assert.equal(
    original.evidenceDigest,
    converted.evidenceDigest
  );
});

test("persisted timestamps retain microseconds", async () => {
  const value = "2026-12-25T12:01:00.123456Z";

  const result = await inspect(transaction([
    row({ sentAt: value }),
  ]));

  assert.equal(result.projection.sentAt, value);
});

test("persisted provider identity determines digest",
async () => {
  const first = await inspect(transaction());

  const second = await inspect(transaction([
    row({ gmailMessageId: "message_456" }),
  ]));

  assert.notEqual(
    first.evidenceDigest,
    second.evidenceDigest
  );
});

test("persisted governance fingerprint determines digest",
async () => {
  const first = await inspect(transaction());

  const second = await inspect(transaction([
    row({ requestFingerprint: "b".repeat(64) }),
  ]));

  assert.notEqual(
    first.evidenceDigest,
    second.evidenceDigest
  );
});

test("missing historical evidence returns null", async () => {
  const tx = transaction([]);

  assert.equal(await inspect(tx), null);
  assert.equal(tx.calls.length, 1);
});

test("ambiguous historical evidence returns null",
async () => {
  assert.equal(
    await inspect(transaction([row(), row()])),
    null
  );
});

for (const value of [null, false, 42, {}, "invalid"]) {
  test(
    "invalid result collection: " + String(value),
    async () => {
      assert.equal(
        await inspect(transaction(value)),
        null
      );
    }
  );
}

for (const value of [null, false, 42, [], "invalid"]) {
  test(
    "invalid result row: " + String(value),
    async () => {
      assert.equal(
        await inspect(transaction([value])),
        null
      );
    }
  );
}

for (const overrides of [
  { campaignRequestId: GENERATION },
  { authorityGeneration: CLAIM },
  { claimId: CAMPAIGN },
  { reservationId: reservation(8) },
  { memberId: 8 },
  { memberId: "07" },
  { queueStatus: "processing" },
  { queueStatus: "sent" },
  { queueStatus: "queued" },
]) {
  test(
    "historical identity mismatch: " +
      JSON.stringify(overrides),
    async () => {
      assert.equal(
        await inspect(transaction([row(overrides)])),
        null
      );
    }
  );
}

const identityFields = new Set([
  "campaignRequestId",
  "authorityGeneration",
  "claimId",
  "reservationId",
  "memberId",
  "queueStatus",
]);

for (const key of Object.keys(row())) {
  test("missing persisted field: " + key, async () => {
    const input = row();

    delete input[key];

    const tx = transaction([input]);

    if (identityFields.has(key)) {
      assert.equal(await inspect(tx), null);
    } else {
      await assert.rejects(
        () => inspect(tx),
        /INVALID_CAMPAIGN_RECOVERY/
      );
    }

    assert.equal(tx.calls.length, 1);
  });
}

for (const key of [
  "originalAdministratorId",
  "fingerprintVersion",
  "campaignMetadataVersion",
]) {
  for (const value of [
    null, false, 0, -1, 1.5,
    "01", "1.0", "1e0",
    " 1", "1\n",
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    test(
      "invalid database integer: " +
        key + " " + String(value),
      async () => {
        await assert.rejects(
          () => inspect(transaction([
            row({ [key]: value }),
          ])),
          /INVALID_CAMPAIGN_RECOVERY/
        );
      }
    );
  }
}

for (const value of [
  false, true, null, 0,
  "true", "FALSE", "false\n",
]) {
  test(
    "invalid reconciliation classification: " +
      String(value),
    async () => {
      await assert.rejects(
        () => inspect(transaction([
          row({ reconciliationRequired: value }),
        ])),
        /INVALID_CAMPAIGN_RECOVERY/
      );
    }
  );
}

for (const overrides of [
  { originalAdministratorId: 2147483648 },
  { fingerprintVersion: 1 },
  { campaignMetadataVersion: "2" },
  { recipientEmail: "INVALID" },
  { approvalId: "invalid" },
  { requestFingerprint: "invalid" },
  { auditId: "invalid" },
  { gmailMessageId: "invalid message" },
  { gmailThreadId: "" },
  { notificationStatus: "FAILED" },
  { authorizationMode: "manual" },
  { purpose: "reply" },
  {
    sentAt: "2026-12-25T11:59:59.999999Z",
  },
  {
    reviewedAt: "2026-12-25T11:59:59.999999Z",
  },
]) {
  test(
    "invalid persisted projection: " +
      JSON.stringify(overrides),
    async () => {
      await assert.rejects(
        () => inspect(transaction([row(overrides)])),
        /INVALID_CAMPAIGN_RECOVERY/
      );
    }
  );
}

test("unrestricted fields are excluded from projection",
async () => {
  const first = await inspect(transaction());

  const second = await inspect(transaction([
    row({
      metadata: "synthetic-metadata",
      messageBody: "synthetic-body",
      accessToken: "synthetic-token",
      credentials: "synthetic-credentials",
    }),
  ]));

  assert.equal(
    first.evidenceDigest,
    second.evidenceDigest
  );

  for (const key of [
    "metadata",
    "messageBody",
    "accessToken",
    "credentials",
  ]) {
    assert.equal(
      Object.hasOwn(second.projection, key),
      false
    );
  }
});

test("invalid authority prevents database access",
async () => {
  const tx = transaction();

  assert.equal(
    await inspect(tx, authority({ memberId: 0 })),
    null
  );

  assert.equal(tx.calls.length, 0);
});

test("pre-aborted projection performs no SQL", async () => {
  const controller = new AbortController();

  controller.abort();

  const tx = transaction();

  await assert.rejects(
    () => inspect(tx, authority(), controller.signal)
  );

  assert.equal(tx.calls.length, 0);
});

test("cancellation during read prevents projection",
async () => {
  const controller = new AbortController();

  const tx = transaction([row()], {
    onExecute() {
      controller.abort();
    },
  });

  await assert.rejects(
    () => inspect(tx, authority(), controller.signal)
  );

  assert.equal(tx.calls.length, 1);
});

test("database failure propagates without retry",
async () => {
  const error = new Error("SYNTHETIC_DB_FAILURE");

  const tx = transaction([row()], { error });

  await assert.rejects(
    () => inspect(tx),
    /SYNTHETIC_DB_FAILURE/
  );

  assert.equal(tx.calls.length, 1);
});

test("query selects persisted fields under one lock",
async () => {
  const tx = transaction();

  await inspect(tx);

  assert.equal(tx.calls.length, 1);

  const dialect = new MySqlDialect();

  const query = dialect.sqlToQuery(tx.calls[0]);

  assert.match(query.sql, /LIMIT 2\s+FOR UPDATE/);

  assert.equal(
    (query.sql.match(/DATE_FORMAT\(/g) || []).length,
    6
  );

  for (const field of [
    "s.adminUserId AS originalAdministratorId",
    "r.recipientEmail",
    "s.requestFingerprint",
    "g.auditId",
    "AS claimedAt",
    "AS reviewedAt",
    "AS selectedAt",
    "AS boundAt",
    "AS snapshotCompletedAt",
    "AS sentAt",
    "AS gmailMessageId",
    "AS gmailThreadId",
    "AS approvalId",
    "AS authorizationMode",
    "AS reconciliationRequired",
    "AS campaignMetadataVersion",
  ]) {
    assert.ok(query.sql.includes(field), field);
  }

  assert.ok(query.params.includes(CAMPAIGN));
  assert.ok(query.params.includes(GENERATION));
  assert.ok(query.params.includes(CLAIM));
  assert.ok(query.params.includes(reservation()));
  assert.ok(query.params.includes("member@example.com"));

  assert.ok(!query.sql.includes(CAMPAIGN));
  assert.ok(!query.sql.includes("member@example.com"));

  assert.doesNotMatch(
    query.sql,
    /SELECT\s+\*|INSERT INTO|DELETE FROM/
  );
});

test("database row mutation cannot change returned evidence",
async () => {
  const input = row();

  const result = await inspect(transaction([input]));

  const original = result.evidenceDigest;

  input.gmailMessageId = "substituted";
  input.requestFingerprint = "b".repeat(64);

  assert.equal(
    result.projection.gmailMessageId,
    "message_123"
  );

  assert.equal(
    projectionModule.createCampaignRecoveryEvidenceDigest(
      result.projection
    ),
    original
  );
});

for (const overrides of [
  { originalAdministratorId: 2 },
  { originalAdministratorId: "2" },
  { originalAdministratorId: 2147483647 },
  { recipientEmail: "different@example.com" },
  { recipientEmail: "another@example.com" },
  { approvalId: "standing-" + GENERATION },
  { approvalId: "standing-" + CAMPAIGN },
]) {
  test(
    "historical identity substitution rejected: " +
      JSON.stringify(overrides),
    async () => {
      const tx = transaction([row(overrides)]);

      await assert.rejects(
        () => inspect(tx),
        /INVALID_CAMPAIGN_RECOVERY_HISTORICAL_IDENTITY/
      );

      assert.equal(tx.calls.length, 1);
    }
  );
}

test("authority mutation cannot substitute historical identities",
async () => {
  const input = authority();

  const tx = transaction([
    row({
      originalAdministratorId: 2,
      recipientEmail: "different@example.com",
    }),
  ], {
    onExecute() {
      input.adminUserId = 2;
      input.recipientEmail = "different@example.com";
    },
  });

  await assert.rejects(
    () => inspect(tx, input),
    /INVALID_CAMPAIGN_RECOVERY_HISTORICAL_IDENTITY/
  );

  assert.equal(tx.calls.length, 1);
});

test("matching canonical administrator string accepted",
async () => {
  const result = await inspect(transaction([
    row({ originalAdministratorId: "1" }),
  ]));

  assert.ok(result);

  assert.equal(
    result.projection.originalAdministratorId,
    1
  );
});

test("matching non-default historical administrator accepted",
async () => {
  const result = await inspect(
    transaction([
      row({ originalAdministratorId: 42 }),
    ]),
    authority({ adminUserId: 42 })
  );

  assert.ok(result);

  assert.equal(
    result.projection.originalAdministratorId,
    42
  );
});
