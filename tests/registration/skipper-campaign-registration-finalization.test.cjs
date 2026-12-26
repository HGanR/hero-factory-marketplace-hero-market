const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const { createHash } = require("node:crypto");

const root = path.join(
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

function reservationFor(memberId) {
  return "skipper-" + createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

const reservationId = reservationFor(7);

function load(filename, dependencies) {
  const source = fs.readFileSync(
    path.join(root, filename),
    "utf8"
  );

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });

  const module = { exports: {} };

  vm.runInNewContext(outputText, {
    module,
    exports: module.exports,
    require(name) {
      if (name === "server-only") return {};

      if (!Object.hasOwn(dependencies, name)) {
        throw Error("Unexpected dependency: " + name);
      }

      return dependencies[name];
    },
    fetch() {
      throw Error("Network access prohibited.");
    },
  });

  return module.exports;
}

function setup(options = {}) {
  const calls = [];
  let databaseCalls = 0;

  const generation = load(
    "skipper-authority-generation.ts",
    {
      "node:crypto": require("node:crypto"),
    }
  );

  const validator = load(
    "skipper-campaign-transmission-authority.ts",
    {
      "./skipper-authority-generation": generation,
      "./skipper-campaign-registration-claim": {
        campaignRegistrationEnabled() {
          throw Error("Active authority must not be queried.");
        },
      },
      "./skipper-campaign-claim-revalidation": {
        revalidateSkipperCampaignClaim() {
          throw Error("Transmission authority must not be queried.");
        },
      },
    }
  );

  const api = load(
    "skipper-campaign-registration-finalization.ts",
    {
      "node:crypto": { createHash },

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
        async withSkipperCommercialDb(fn) {
          databaseCalls++;

          return fn({
            async execute(query) {
              calls.push(query);

              if (options.error) {
                throw options.error;
              }

              if (options.execute) {
                return options.execute(query);
              }

              if (Object.hasOwn(options, "response")) {
                return options.response;
              }

              return [{ affectedRows: 1 }];
            },
          });
        },
      },
    }
  );

  return {
    run: api.finalizeSkipperCampaignRegistration,
    calls,
    databaseCalls: () => databaseCalls,
  };
}

test("confirmed campaign delivery completes exactly once", async () => {
  const f = setup();

  assert.equal(
    await f.run(authority, reservationId),
    true
  );

  assert.equal(f.calls.length, 1);
  assert.equal(f.databaseCalls(), 1);
});

test("completion requires no active transmission authority", async () => {
  const f = setup();

  assert.equal(
    await f.run(authority, reservationId),
    true
  );

  assert.equal(f.calls.length, 1);
});

test("zero matching rows cannot confirm completion", async () => {
  const f = setup({
    response: [{ affectedRows: 0 }],
  });

  assert.equal(
    await f.run(authority, reservationId),
    false
  );

  assert.equal(f.calls.length, 1);
});

for (const value of [
  undefined, null, true, false,
  "1", -1, 2, 1.5, NaN, Infinity,
]) {
  test(
    "ambiguous affectedRows rejected: " + String(value),
    async () => {
      const f = setup({
        response: [{ affectedRows: value }],
      });

      await assert.rejects(
        f.run(authority, reservationId),
        /CAMPAIGN_FINALIZATION_OUTCOME_UNCONFIRMED/
      );

      assert.equal(f.calls.length, 1);
    }
  );
}

test("missing mutation result cannot confirm completion", async () => {
  const f = setup({ response: [] });

  await assert.rejects(
    f.run(authority, reservationId),
    /CAMPAIGN_FINALIZATION_OUTCOME_UNCONFIRMED/
  );

  assert.equal(f.calls.length, 1);
});

test("storage failure propagates without retry", async () => {
  const f = setup({
    error: Error("database unavailable"),
  });

  await assert.rejects(
    f.run(authority, reservationId),
    /database unavailable/
  );

  assert.equal(f.calls.length, 1);
});

for (const invalid of [
  null, undefined, false, true, 7, "", [], {},
]) {
  test(
    "invalid authority rejected: " + String(invalid),
    async () => {
      const f = setup();

      assert.equal(
        await f.run(invalid, reservationId),
        false
      );

      assert.equal(f.databaseCalls(), 0);
    }
  );
}

for (const key of Object.keys(authority)) {
  test("missing authority field: " + key, async () => {
    const f = setup();
    const invalid = { ...authority };

    delete invalid[key];

    assert.equal(
      await f.run(invalid, reservationId),
      false
    );

    assert.equal(f.databaseCalls(), 0);
  });
}

for (const [key, value] of [
  ["campaignRequestId", "invalid"],
  ["campaignRequestId", authorityGeneration],
  ["authorityGeneration", registrationClaimId],
  ["registrationClaimId", campaignRequestId],
  ["adminUserId", 0],
  ["adminUserId", "1"],
  ["adminUserId", 2147483648],
  ["memberId", -1],
  ["memberId", 1.5],
  ["memberId", "7"],
  ["approvalId", "individual-approval"],
  ["recipientEmail", "Member@example.test"],
  ["recipientEmail", "invalid"],
  ["recipientEmail", "a@b.test\nBcc: c@d.test"],
]) {
  test("invalid authority: " + key + "=" + value, async () => {
    const f = setup();

    assert.equal(
      await f.run({
        ...authority,
        [key]: value,
      }, reservationId),
      false
    );

    assert.equal(f.databaseCalls(), 0);
  });
}

for (const invalid of [
  null,
  undefined,
  123,
  "",
  "invalid",
  reservationId.toUpperCase(),
  reservationFor(8),
  "skipper-" + "a".repeat(64),
]) {
  test(
    "invalid reservation rejected: " + String(invalid),
    async () => {
      const f = setup();

      assert.equal(
        await f.run(authority, invalid),
        false
      );

      assert.equal(f.databaseCalls(), 0);
    }
  );
}

test("reservation cannot be reused for another member", async () => {
  const f = setup();

  assert.equal(
    await f.run({
      ...authority,
      memberId: 8,
    }, reservationId),
    false
  );

  assert.equal(f.databaseCalls(), 0);
});

test("simulated competing finalizers complete only once", async () => {
  let completed = false;

  const f = setup({
    execute() {
      if (completed) {
        return [{ affectedRows: 0 }];
      }

      completed = true;
      return [{ affectedRows: 1 }];
    },
  });

  const results = await Promise.all([
    f.run(authority, reservationId),
    f.run(authority, reservationId),
  ]);

  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(f.calls.length, 2);
});

test("exact campaign ownership parameters reach SQL", async () => {
  const f = setup();

  await f.run(authority, reservationId);

  const values = f.calls[0].values;

  for (const value of [
    campaignRequestId,
    authorityGeneration,
    registrationClaimId,
    authority.adminUserId,
    authority.approvalId,
    authority.memberId,
    authority.recipientEmail,
    reservationId,
    String(authority.adminUserId),
  ]) {
    assert.ok(values.includes(value));
  }
});

const contracts = [
  ["sent transition", /SET q\.status = 'sent'/],
  ["processing ownership", /q\.status = 'processing'/],
  ["campaign identity", /BINARY q\.campaignRequestId/],
  ["generation identity", /BINARY q\.authorityGeneration/],
  ["claim identity", /BINARY q\.claimId/],
  ["reservation identity", /BINARY q\.reservationId/],
  ["member identity", /q\.memberId = \?/],
  ["claim timestamp", /q\.claimedAt IS NOT NULL/],
  ["incomplete queue task", /q\.completedAt IS NULL/],
  ["recipient snapshot", /FROM skipper_campaign_recipients r/],
  ["exact snapshot recipient", /BINARY r\.recipientEmail/],
  ["historical generation binding", /skipper_campaign_authority_bindings/],
  ["original campaign scope", /skipper_campaign_scopes/],
  ["committed governance", /g\.status = 'committed'/],
  ["original grant", /g\.action = 'grant'/],
  ["registration workflow", /g\.workflow = 'registration_outreach'/],
  ["pending account audience", /s\.audience = 'pending_accounts'/],
  ["fingerprint version", /s\.fingerprintVersion = 2/],
  ["matching fingerprint", /BINARY g\.requestFingerprint\s*=\s*BINARY s\.requestFingerprint/],
  ["original audit reference", /g\.auditId IS NOT NULL/],
  ["snapshot chronology", /snap\.completedAt <= q\.claimedAt/],
  ["generation chronology", /b\.boundAt <= q\.claimedAt/],
  ["notification ownership", /e\.userId = q\.memberId/],
  ["exact notification recipient", /BINARY e\.recipientEmail/],
  ["notification type", /e\.emailType = 'SKIPPER_OUTREACH'/],
  ["confirmed notification", /e\.status = 'SENT'/],
  ["acceptance timestamp", /e\.sentAt IS NOT NULL/],
  ["acceptance chronology", /e\.sentAt >= q\.claimedAt/],
  ["acceptance not in future", /e\.sentAt <= UTC_TIMESTAMP\(\)/],
  ["valid metadata", /WHEN JSON_VALID\(e\.metadata\) = 1/],
  ["campaign classification", /'campaign_registration'/],
  ["metadata campaign", /\$\.campaignRequestId/],
  ["metadata generation", /\$\.authorityGeneration/],
  ["metadata claim", /\$\.registrationClaimId/],
  ["metadata approval", /\$\.approvalId/],
  ["metadata administrator", /\$\.authorizedBy/],
  ["metadata version", /\$\.campaignMetadataVersion/],
  ["initial outreach purpose", /'initial_outreach'/],
  ["Gmail message identity", /\$\.gmailMessageId/],
  ["Gmail thread identity", /\$\.gmailThreadId/],
  ["cleared reconciliation", /\$\.reconciliationRequired/],
  ["fail-closed metadata", /ELSE FALSE/],
];

for (const [name, pattern] of contracts) {
  test("Finalization SQL contract: " + name, async () => {
    const f = setup();

    await f.run(authority, reservationId);

    assert.match(f.calls[0].text, pattern);
  });
}

test("completion does not depend on current account status", async () => {
  const f = setup();

  await f.run(authority, reservationId);

  assert.doesNotMatch(
    f.calls[0].text,
    /marketplace_users|isApproved/
  );
});

test("completion does not depend on unexpired authority", async () => {
  const f = setup();

  await f.run(authority, reservationId);

  assert.doesNotMatch(
    f.calls[0].text,
    /expiresAt|revokedAt|suspendedAt/
  );
});

test("finalizer cannot reset or resend a task", async () => {
  const f = setup();

  await f.run(authority, reservationId);

  assert.doesNotMatch(
    f.calls[0].text,
    /INSERT INTO|DELETE FROM|SET q\.status = 'queued'/
  );

  assert.equal(
    (f.calls[0].text.match(/\bUPDATE\b/g) || []).length,
    1
  );
});

test("legacy finalization and review exclude campaign ownership", () => {
  const source = fs.readFileSync(
    path.join(
      root,
      "skipper-registration-outreach-ownership.ts"
    ),
    "utf8"
  );

  const review = source.slice(
    source.indexOf(
      "export async function reviewOwnedSkipperRegistrationClaim"
    ),
    source.indexOf(
      "export async function finalizeOwnedSkipperRegistrationClaim"
    )
  );

  const finalize = source.slice(
    source.indexOf(
      "export async function finalizeOwnedSkipperRegistrationClaim"
    )
  );

  assert.match(
    review,
    /AND campaignRequestId IS NULL/
  );

  assert.match(
    finalize,
    /AND q\.campaignRequestId IS NULL/
  );
});
