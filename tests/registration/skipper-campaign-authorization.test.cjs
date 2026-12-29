
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const now = Math.floor(Date.now() / 1000);
const email = "member@example.test";

const generation =
  "11111111-1111-4111-8111-111111111111";

const campaignRequestId =
  "22222222-2222-4222-8222-222222222222";

const valid = {
  campaignRequestId,
  authorityGeneration: generation,
  authorizedBy: 1,
  authorizedAfter: now - 120,
  enrolledAfter: now - 3600
};

function fixture(options = {}) {
  const calls = [];
  const mod = { exports: {} };

  const source = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../src/lib/executive-agent/" +
      "skipper-campaign-authorization.ts"
    ),
    "utf8"
  );

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

  const db = {
    async execute(query) {
      calls.push(query);

      if (options.error) throw options.error;

      return [options.rows ?? [valid]];
    }
  };

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    process: {
      env: {
        ADMIN_USERNAME: "executive-test",
        SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED: "true",
        SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED: "true",
        SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED: "true",
        ...options.env
      }
    },
    require(name) {
      if (name === "server-only") return {};

      if (name === "drizzle-orm") {
        return {
          sql(strings, ...values) {
            return {
              text: strings.join("?"),
              values
            };
          }
        };
      }

      if (name === "./skipper-commercial-db") {
        return {
          async withSkipperCommercialDb(run, signal) {
            signal?.throwIfAborted();
            const result = await run(db);
            options.afterQuery?.();
            return result;
          }
        };
      }

      if (
        name ===
        "@/lib/marketplace/skipper-email-verification-store"
      ) {
        return {
          SKIPPER_EMAIL_CONSENT_VERSION:
            "skipper-email-consent-v1"
        };
      }

      if (name === "./skipper-database-integer") {
        const numericSource = fs.readFileSync(
          path.resolve(
            __dirname,
            "../../src/lib/executive-agent/" +
            "skipper-database-integer.ts"
          ),
          "utf8"
        );

        const numericModule = { exports: {} };

        const numericCompiled = ts.transpileModule(
          numericSource,
          {
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2022
            }
          }
        ).outputText;

        vm.runInNewContext(numericCompiled, {
          module: numericModule,
          exports: numericModule.exports,
          require(dependency) {
            if (dependency === "server-only") {
              return {};
            }

            throw new Error(
              "Unexpected numeric dependency: " +
              dependency
            );
          }
        });

        return numericModule.exports;
      }

      if (name === "./skipper-authority-generation") {
        const generationSource = fs.readFileSync(
          path.resolve(
            __dirname,
            "../../src/lib/executive-agent/" +
            "skipper-authority-generation.ts"
          ),
          "utf8"
        );

        const generationModule = { exports: {} };

        const generationCompiled = ts.transpileModule(
          generationSource,
          {
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2022
            }
          }
        ).outputText;

        vm.runInNewContext(generationCompiled, {
          module: generationModule,
          exports: generationModule.exports,
          require(dependency) {
            if (dependency === "server-only") return {};

            if (dependency === "node:crypto") {
              return require("node:crypto");
            }

            throw new Error(
              "Unexpected generation dependency: " +
              dependency
            );
          }
        });

        return generationModule.exports;
      }

      throw new Error("Unexpected dependency: " + name);
    }
  });

  return {
    calls,
    revalidate(
      expectedGeneration,
      signal,
      requestId = campaignRequestId,
      memberId = 7,
      recipient = email
    ) {
      return mod.exports.revalidateSkipperCampaignAuthorization(
        requestId,
        memberId,
        recipient,
        expectedGeneration,
        signal
      );
    },
    run(
      requestId = campaignRequestId,
      memberId = 7,
      recipient = email,
      signal
    ) {
      return mod.exports.getActiveSkipperCampaignAuthorization(
        requestId,
        memberId,
        recipient,
        signal
      );
    }
  };
}

test("valid campaign authorizes an existing enrollment", async () => {
  const f = fixture();
  const result = await f.run();

  assert.ok(result);
  assert.equal(result.campaignRequestId, campaignRequestId);
  assert.equal(result.authorityGeneration, generation);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.mode, "autonomous");
  assert.equal(result.authorizedAfter, now - 120);
  assert.equal(result.enrolledAfter, now - 3600);
  assert.equal(result.effectiveAfter, now - 120);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.calls.length, 1);
});

test("later enrollment controls effective boundary", async () => {
  const f = fixture({
    rows: [{ ...valid, enrolledAfter: now - 30 }]
  });

  const result = await f.run();

  assert.equal(result.effectiveAfter, now - 30);
});

for (const flag of [
  "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
  "SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED",
  "SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED"
]) {
  test("disabled " + flag + " denies campaign authority", async () => {
    const f = fixture({ env: { [flag]: "false" } });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 0);
  });
}

test("missing executive identity denies authority", async () => {
  const f = fixture({ env: { ADMIN_USERNAME: "" } });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("invalid campaign identifiers cannot access storage", async () => {
  const f = fixture();

  for (const value of [
    null, "", "invalid", 123,
    "00000000-0000-0000-0000-000000000000"
  ]) {
    assert.equal(await f.run(value), null);
  }

  assert.equal(f.calls.length, 0);
});

test("invalid member identifiers cannot access storage", async () => {
  const f = fixture();

  for (const value of [
    0, -1, 1.5, NaN, Infinity,
    Number.MAX_SAFE_INTEGER + 1
  ]) {
    assert.equal(
      await f.run(campaignRequestId, value),
      null
    );
  }

  assert.equal(f.calls.length, 0);
});

test("invalid recipient identities cannot access storage", async () => {
  const f = fixture();

  for (const value of [
    null,
    "",
    "Member@example.test",
    " member@example.test",
    "invalid",
    email + "\r\nBcc: other@example.test"
  ]) {
    assert.equal(
      await f.run(campaignRequestId, 7, value),
      null
    );
  }

  assert.equal(f.calls.length, 0);
});

test("missing campaign evidence denies authority", async () => {
  assert.equal(
    await fixture({ rows: [] }).run(),
    null
  );
});

test("ambiguous campaign evidence denies authority", async () => {
  assert.equal(
    await fixture({ rows: [valid, valid] }).run(),
    null
  );
});

test("malformed campaign evidence denies authority", async () => {
  for (const value of [null, [], true, 123, "invalid"]) {
    assert.equal(
      await fixture({ rows: [value] }).run(),
      null
    );
  }
});

test("substituted campaign identity denies authority", async () => {
  const f = fixture({
    rows: [{ ...valid, campaignRequestId: generation }]
  });

  assert.equal(await f.run(), null);
});

test("missing campaign identity denies authority", async () => {
  const row = { ...valid };
  delete row.campaignRequestId;

  assert.equal(
    await fixture({ rows: [row] }).run(),
    null
  );
});

test("campaign identity cannot substitute authority generation", async () => {
  const f = fixture({
    rows: [{
      ...valid,
      authorityGeneration: campaignRequestId
    }]
  });

  assert.equal(await f.run(), null);
});

test("malformed authority generations deny execution", async () => {
  for (const value of [
    undefined, null, "", "invalid", 123,
    "00000000-0000-0000-0000-000000000000",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  ]) {
    const f = fixture({
      rows: [{ ...valid, authorityGeneration: value }]
    });

    assert.equal(await f.run(), null);
  }
});

test("malformed administrator evidence denies execution", async () => {
  for (const value of [
    true, false, null, undefined,
    0, -1, 1.5,
    "01", " 1", "1e0", [1],
    2147483648, "2147483648"
  ]) {
    const f = fixture({
      rows: [{ ...valid, authorizedBy: value }]
    });

    assert.equal(await f.run(), null);
  }
});

for (const field of [
  "authorizedAfter",
  "enrolledAfter"
]) {
  test("invalid " + field + " denies authority", async () => {
    for (const value of [
      true, false, null, undefined,
      0, -1, 1.5, "01", "1e3",
      " 123", [123], now + 3600,
      Number.MAX_SAFE_INTEGER + 1
    ]) {
      const f = fixture({
        rows: [{ ...valid, [field]: value }]
      });

      assert.equal(await f.run(), null);
    }
  });
}

test("canonical database integers preserve campaign authority", async () => {
  const f = fixture({
    rows: [{
      ...valid,
      authorizedBy: String(valid.authorizedBy),
      authorizedAfter: String(valid.authorizedAfter),
      enrolledAfter: String(valid.enrolledAfter)
    }]
  });

  const result = await f.run();

  assert.equal(result.authorizedBy, valid.authorizedBy);
  assert.equal(result.authorizedAfter, valid.authorizedAfter);
  assert.equal(result.enrolledAfter, valid.enrolledAfter);
});

test("storage failure cannot grant campaign authority", async () => {
  const f = fixture({
    error: new Error("Storage unavailable")
  });

  assert.equal(await f.run(), null);
});

test("pre-cancelled authorization cannot access storage", async () => {
  const f = fixture();
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(() => f.run(
    campaignRequestId, 7, email, controller.signal
  ));

  assert.equal(f.calls.length, 0);
});

test("cancellation after database read prevents authority", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterQuery() {
      controller.abort();
    }
  });

  await assert.rejects(() => f.run(
    campaignRequestId, 7, email, controller.signal
  ));

  assert.equal(f.calls.length, 1);
});

test("campaign query is read-only and bounded", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[0].text;

  assert.match(query.trim(), /^SELECT\b/);
  assert.match(query, /LIMIT 2/);

  assert.doesNotMatch(
    query,
    /\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i
  );

  assert.doesNotMatch(
    query,
    /authorityKind = 'legacy'/
  );
});

const contracts = [
  ["campaign classification",
    /a\.authorityKind = 'campaign'/],

  ["pending audience",
    /s\.audience = 'pending_accounts'/],

  ["original committed governance",
    /g\.status = 'committed'/],

  ["original grant action",
    /g\.action = 'grant'/],

  ["matching request fingerprint",
    /g\.requestFingerprint = s\.requestFingerprint/],

  ["audit reference required",
    /g\.auditId IS NOT NULL/],

  ["current generation binding",
    /b\.authorityGeneration = a\.authorityGeneration/],

  ["original generation binding",
    /initialBinding\.requestId = s\.requestId/],

  ["completed recipient snapshot",
    /snap\.recipientCount > 0/],

  ["snapshot chronology",
    /snap\.completedAt <= g\.resolvedAt/],

  ["recipient selection chronology",
    /r\.selectedAt <= snap\.completedAt/],

  ["original authorization duration",
    /TIMESTAMPDIFF\(\s*SECOND,\s*a\.authorizedAt,\s*a\.expiresAt\s*\) = s\.durationHours \* 3600/],

  ["persistent queue ownership",
    /q\.campaignRequestId = s\.requestId/],

  ["pending member status",
    /member\.isApproved = 0/],

  ["active executive",
    /admin\.isActive = 1/],

  ["approved executive",
    /admin\.isApproved = 1/],

  ["unrevoked authority",
    /a\.revokedAt IS NULL/],

  ["unsuspended authority",
    /a\.suspendedAt IS NULL/],

  ["unexpired authority",
    /a\.expiresAt > UTC_TIMESTAMP\(\)/],

  ["effective authorization",
    /a\.authorizedAt <= UTC_TIMESTAMP\(\)/],

  ["no revoked enrollment",
    /revoked\.revokedAt IS NOT NULL/],

  ["unsuppressed correspondence",
    /p\.suppressedAt IS NULL/],

  ["current consent",
    /p\.consentRecordedAt IS NOT NULL/],

  ["revoked enrollment excluded", /revoked\.memberId = member\.id AND revoked\.revokedAt IS NOT NULL/],

  ["consent before snapshot", /p\.consentRecordedAt <= r\.selectedAt/],

  ["consent not future dated", /p\.consentRecordedAt <= UTC_TIMESTAMP\(\)/],

  ["duplicate address exclusion",
    /duplicateMember\.id <> member\.id/],

  ["normalized duplicate address comparison",
    /LOWER\(TRIM\(duplicateMember\.email\)\)/],

  ["exact snapshot recipient email",
    /BINARY r\.recipientEmail/],

  ["exact current member email",
    /BINARY member\.email/],

  ["exact consent address", /BINARY p\.recipientEmail/],

  ["exact preference email",
    /BINARY p\.recipientEmail/],

  ["consent before selection", /p\.consentRecordedAt <= r\.selectedAt/]
];

for (const [label, predicate] of contracts) {
  test("SQL contract: " + label, async () => {
    const f = fixture();

    await f.run();

    assert.equal(f.calls.length, 1);
    assert.match(f.calls[0].text, predicate);
  });
}

test("SQL parameters bind exact campaign and recipient", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[0];

  assert.equal(
    query.values.filter(v => v === campaignRequestId).length,
    1
  );

  assert.equal(
    query.values.filter(v => v === 7).length,
    2
  );

  assert.equal(
    query.values.filter(v => v === email).length,
    4
  );

  assert.ok(query.values.includes("executive-test"));
  assert.ok(!query.values.includes("skipper-email-consent-v1"));
  assert.doesNotMatch(query.text, /skipper_email_verifications/);
});

test("campaign permits enrollment predating authorization", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result.enrolledAfter < result.authorizedAfter);

  assert.doesNotMatch(
    f.calls[0].text,
    /p\.consentRecordedAt\s*>=\s*a\.authorizedAt/
  );
});

test("exact campaign generation revalidates authority", async () => {
  const f = fixture();

  const result = await f.revalidate(generation);

  assert.ok(result);
  assert.equal(result.authorityGeneration, generation);
  assert.equal(result.campaignRequestId, campaignRequestId);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(f.calls.length, 1);
});

test("obsolete campaign generation cannot regain authority", async () => {
  const f = fixture();

  assert.equal(
    await f.revalidate(
      "33333333-3333-4333-8333-333333333333"
    ),
    null
  );

  assert.equal(f.calls.length, 1);
});

test("rotated authority cannot replace a claimed generation", async () => {
  const f = fixture({
    rows: [{
      ...valid,
      authorityGeneration:
        "33333333-3333-4333-8333-333333333333"
    }]
  });

  assert.equal(await f.revalidate(generation), null);
  assert.equal(f.calls.length, 1);
});

for (const value of [
  undefined,
  null,
  "",
  "invalid",
  123,
  campaignRequestId,
  "00000000-0000-0000-0000-000000000000",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
]) {
  test(
    "invalid expected generation denies storage access: " +
      String(value),
    async () => {
      const f = fixture();

      assert.equal(await f.revalidate(value), null);
      assert.equal(f.calls.length, 0);
    }
  );
}

test("invalid campaign identity denies revalidation", async () => {
  const f = fixture();

  assert.equal(
    await f.revalidate(
      generation, undefined, "invalid"
    ),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("matching generation cannot override missing authority", async () => {
  const f = fixture({ rows: [] });

  assert.equal(await f.revalidate(generation), null);
});

test("matching generation cannot override ambiguous authority", async () => {
  const f = fixture({ rows: [valid, valid] });

  assert.equal(await f.revalidate(generation), null);
});

test("matching generation cannot override substituted campaign", async () => {
  const f = fixture({
    rows: [{
      ...valid,
      campaignRequestId:
        "33333333-3333-4333-8333-333333333333"
    }]
  });

  assert.equal(await f.revalidate(generation), null);
});

test("matching generation cannot override malformed owner", async () => {
  const f = fixture({
    rows: [{ ...valid, authorizedBy: true }]
  });

  assert.equal(await f.revalidate(generation), null);
});

for (const flag of [
  "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
  "SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED",
  "SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED"
]) {
  test(
    "matching generation cannot override disabled " + flag,
    async () => {
      const f = fixture({ env: { [flag]: "false" } });

      assert.equal(await f.revalidate(generation), null);
      assert.equal(f.calls.length, 0);
    }
  );
}

test("campaign revalidation denies storage failure", async () => {
  const f = fixture({
    error: new Error("Storage unavailable")
  });

  assert.equal(await f.revalidate(generation), null);
});

test("pre-cancelled revalidation cannot access storage", async () => {
  const f = fixture();
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(() =>
    f.revalidate(generation, controller.signal)
  );

  assert.equal(f.calls.length, 0);
});

test("cancellation after read prevents revalidation", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterQuery() {
      controller.abort();
    }
  });

  await assert.rejects(() =>
    f.revalidate(generation, controller.signal)
  );

  assert.equal(f.calls.length, 1);
});

test("invalid recipient cannot reuse valid generation", async () => {
  const f = fixture();

  assert.equal(
    await f.revalidate(
      generation,
      undefined,
      campaignRequestId,
      7,
      "Member@example.test"
    ),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("invalid member cannot reuse valid generation", async () => {
  const f = fixture();

  assert.equal(
    await f.revalidate(
      generation,
      undefined,
      campaignRequestId,
      0
    ),
    null
  );

  assert.equal(f.calls.length, 0);
});
