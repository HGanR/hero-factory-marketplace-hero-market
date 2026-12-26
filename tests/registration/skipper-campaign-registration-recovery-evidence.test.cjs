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

const campaignRequestId =
  "11111111-1111-4111-8111-111111111111";

const authorityGeneration =
  "22222222-2222-4222-8222-222222222222";

const registrationClaimId =
  "33333333-3333-4333-8333-333333333333";

const authority = Object.freeze({
  campaignRequestId,
  authorityGeneration,
  registrationClaimId,
  adminUserId: 1,
  approvalId: "standing-" + registrationClaimId,
  memberId: 7,
  recipientEmail: "member@example.test",
});

const reservationId =
  "skipper-" + crypto.createHash("sha256")
    .update(JSON.stringify([7, "initial"]))
    .digest("hex");

const persisted = Object.freeze({
  memberId: 7,
  campaignRequestId,
  authorityGeneration,
  claimId: registrationClaimId,
  reservationId,
  queueStatus: "processing",
});

function load(filename, dependencies) {
  const source = fs.readFileSync(
    path.join(root, filename),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;

  const module = { exports: {} };

  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    require(name) {
      if (name === "server-only") return {};

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies,
          name
        )
      ) return dependencies[name];

      throw new Error(
        "Unexpected dependency: " + name
      );
    },
    fetch() {
      throw new Error("PROVIDER_ACCESS_PROHIBITED");
    },
  }, { filename });

  return module.exports;
}

function setup(options = {}) {
  const calls = [];

  const generation = load(
    "skipper-authority-generation.ts",
    { "node:crypto": crypto }
  );

  const validator = load(
    "skipper-campaign-transmission-authority.ts",
    {
      "./skipper-authority-generation": generation,

      "./skipper-campaign-registration-claim": {
        campaignRegistrationEnabled() {
          throw new Error(
            "ACTIVE_AUTHORITY_CHECK_PROHIBITED"
          );
        },
      },

      "./skipper-campaign-claim-revalidation": {
        revalidateSkipperCampaignClaim() {
          throw new Error(
            "ACTIVE_CLAIM_CHECK_PROHIBITED"
          );
        },
      },
    }
  );

  const reader = load(
    "skipper-campaign-registration-recovery-evidence.ts",
    {
      "node:crypto": crypto,

      "drizzle-orm": {
        sql(strings, ...values) {
          return {
            text: strings.join("?"),
            values,
          };
        },
      },

      "./skipper-campaign-transmission-authority":
        validator,

      "./skipper-commercial-db": {
        async withSkipperCommercialDb(operation) {
          return operation({
            async execute(query) {
              calls.push(query);

              if (options.error) {
                throw options.error;
              }

              if (
                Object.prototype.hasOwnProperty.call(
                  options,
                  "response"
                )
              ) return options.response;

              return [[{ ...persisted }]];
            },
          });
        },
      },
    }
  );

  return {
    calls,
    inspect:
      reader.inspectConfirmedSkipperCampaignDelivery,
  };
}

test("confirmed processing evidence is recognized",
async () => {
  const f = setup();

  assert.equal(
    await f.inspect(authority, reservationId),
    true
  );

  assert.equal(f.calls.length, 1);
});

test("confirmed reviewed evidence is recognized",
async () => {
  const f = setup({
    response: [[{
      ...persisted,
      queueStatus: "review",
    }]],
  });

  assert.equal(
    await f.inspect(authority, reservationId),
    true
  );
});

test("canonical database numeric string accepted",
async () => {
  const f = setup({
    response: [[{
      ...persisted,
      memberId: "7",
    }]],
  });

  assert.equal(
    await f.inspect(authority, reservationId),
    true
  );
});

for (const rows of [
  [],
  null,
  undefined,
  {},
  false,
  1,
  "invalid",
  [null],
  [undefined],
  [[]],
  [42],
  ["invalid"],
  [{ ...persisted }, { ...persisted }],
]) {
  test(
    "ambiguous evidence rejected: " +
      JSON.stringify(rows),
    async () => {
      const f = setup({ response: [rows] });

      assert.equal(
        await f.inspect(authority, reservationId),
        false
      );

      assert.equal(f.calls.length, 1);
    }
  );
}

const substitutions = [
  ["memberId", 8],
  ["memberId", "07"],
  ["memberId", "7.0"],
  ["memberId", " 7"],
  ["memberId", true],
  ["memberId", null],
  ["campaignRequestId", authorityGeneration],
  ["authorityGeneration", campaignRequestId],
  ["claimId", campaignRequestId],
  ["reservationId", "skipper-" + "a".repeat(64)],
  ["queueStatus", "queued"],
  ["queueStatus", "sent"],
  ["queueStatus", "suppressed"],
  ["queueStatus", "unknown"],
  ["queueStatus", null],
];

for (const [field, value] of substitutions) {
  test(
    "persisted substitution rejected: " +
      field + "=" + String(value),
    async () => {
      const f = setup({
        response: [[{
          ...persisted,
          [field]: value,
        }]],
      });

      assert.equal(
        await f.inspect(authority, reservationId),
        false
      );
    }
  );
}

for (const field of Object.keys(persisted)) {
  test("missing persisted field: " + field,
  async () => {
    const row = { ...persisted };
    delete row[field];

    const f = setup({ response: [[row]] });

    assert.equal(
      await f.inspect(authority, reservationId),
      false
    );
  });
}

for (const value of [
  null,
  undefined,
  false,
  true,
  42,
  [],
  {},
]) {
  test("invalid authority rejected before storage: " +
    String(value), async () => {
      const f = setup();

      assert.equal(
        await f.inspect(value, reservationId),
        false
      );

      assert.equal(f.calls.length, 0);
    }
  );
}

for (const field of Object.keys(authority)) {
  test("missing authority field: " + field,
  async () => {
    const input = { ...authority };
    delete input[field];

    const f = setup();

    assert.equal(
      await f.inspect(input, reservationId),
      false
    );

    assert.equal(f.calls.length, 0);
  });
}

for (const value of [
  null,
  undefined,
  42,
  "",
  "invalid",
  reservationId.toUpperCase(),
  "skipper-" + "a".repeat(64),
]) {
  test("invalid reservation rejected: " +
    String(value), async () => {
      const f = setup();

      assert.equal(
        await f.inspect(authority, value),
        false
      );

      assert.equal(f.calls.length, 0);
    }
  );
}

test("reservation cannot be reused for another member",
async () => {
  const f = setup();

  assert.equal(
    await f.inspect(
      { ...authority, memberId: 8 },
      reservationId
    ),
    false
  );

  assert.equal(f.calls.length, 0);
});

test("database failure propagates without retry",
async () => {
  const f = setup({
    error: new Error("STORAGE_UNAVAILABLE"),
  });

  await assert.rejects(
    f.inspect(authority, reservationId),
    /STORAGE_UNAVAILABLE/
  );

  assert.equal(f.calls.length, 1);
});

test("exact historical identity is parameterized",
async () => {
  const f = setup();

  await f.inspect(authority, reservationId);

  const query = f.calls[0];

  for (const value of [
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    reservationId,
    authority.approvalId,
    authority.adminUserId,
    String(authority.adminUserId),
    authority.memberId,
    authority.recipientEmail,
  ]) {
    assert.ok(
      query.values.includes(value),
      "Missing parameter: " + value
    );
  }
});

const contracts = [
  ["read-only selection", /\bSELECT\b/],
  ["unique evidence", /LIMIT 2/],
  ["processing and review",
    /q\.status IN \('processing', 'review'\)/],
  ["campaign ownership", /BINARY q\.campaignRequestId/],
  ["generation ownership", /BINARY q\.authorityGeneration/],
  ["claim ownership", /BINARY q\.claimId/],
  ["reservation ownership", /BINARY q\.reservationId/],
  ["member ownership", /q\.memberId\s*=\s*\?/],
  ["claim chronology", /q\.claimedAt <= UTC_TIMESTAMP/],
  ["processing incomplete", /q\.completedAt IS NULL/],
  ["review completed", /q\.completedAt IS NOT NULL/],
  ["review chronology", /q\.completedAt >= q\.claimedAt/],
  ["immutable recipients", /skipper_campaign_recipients/],
  ["historical bindings", /skipper_campaign_authority_bindings/],
  ["original scope", /skipper_campaign_scopes/],
  ["original governance", /skipper_governance_requests/],
  ["completed snapshot", /skipper_campaign_recipient_snapshots/],
  ["exact recipient", /BINARY r\.recipientEmail/],
  ["fingerprint version", /s\.fingerprintVersion = 2/],
  ["pending audience", /s\.audience = 'pending_accounts'/],
  ["committed grant", /g\.status = 'committed'/],
  ["original grant action", /g\.action = 'grant'/],
  ["registration workflow", /g\.workflow = 'registration_outreach'/],
  ["fingerprint binding",
    /BINARY g\.requestFingerprint\s*=\s*BINARY s\.requestFingerprint/],
  ["audit reference", /g\.auditId IS NOT NULL/],
  ["snapshot chronology", /snap\.completedAt <= q\.claimedAt/],
  ["generation chronology", /b\.boundAt <= q\.claimedAt/],
  ["notification evidence", /FROM email_notifications e/],
  ["confirmed acceptance", /e\.status = 'SENT'/],
  ["acceptance chronology", /e\.sentAt >= q\.claimedAt/],
  ["acceptance upper bound", /e\.sentAt <= UTC_TIMESTAMP/],
  ["valid metadata", /JSON_VALID\(e\.metadata\)/],
  ["campaign classification", /campaign_registration/],
  ["metadata campaign", /\$\.campaignRequestId/],
  ["metadata generation", /\$\.authorityGeneration/],
  ["metadata claim", /\$\.registrationClaimId/],
  ["metadata approval", /\$\.approvalId/],
  ["metadata administrator", /\$\.authorizedBy/],
  ["metadata version", /\$\.campaignMetadataVersion/],
  ["initial outreach", /initial_outreach/],
  ["Gmail message identity", /\$\.gmailMessageId/],
  ["Gmail thread identity", /\$\.gmailThreadId/],
  ["reconciliation flag", /\$\.reconciliationRequired/],
  ["fail-closed metadata", /ELSE FALSE/],
];

for (const [name, pattern] of contracts) {
  test("recovery SQL contract: " + name,
  async () => {
    const f = setup();

    await f.inspect(authority, reservationId);

    assert.match(f.calls[0].text, pattern);
  });
}

test("recovery cannot mutate or retransmit",
async () => {
  const f = setup();

  await f.inspect(authority, reservationId);

  assert.doesNotMatch(
    f.calls[0].text,
    /\b(UPDATE|INSERT|DELETE|REPLACE|ALTER|DROP)\b/i
  );

  assert.doesNotMatch(
    f.calls[0].text,
    /FOR UPDATE/i
  );
});

test("historical recovery does not require active authority",
async () => {
  const f = setup();

  assert.equal(
    await f.inspect(authority, reservationId),
    true
  );

  assert.doesNotMatch(
    f.calls[0].text,
    /\b(expiresAt|revokedAt|suspendedAt)\b/
  );
});

test("historical recovery does not require current account status",
async () => {
  const f = setup();

  await f.inspect(authority, reservationId);

  assert.doesNotMatch(
    f.calls[0].text,
    /marketplace_users|isApproved/
  );
});
