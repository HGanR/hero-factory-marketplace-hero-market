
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

const obsoleteGeneration =
  "22222222-2222-4222-8222-222222222222";

const valid = {
  authorityGeneration: generation,
  authorizedBy: 1,
  authorizedAfter: now - 120,
  enrolledAfter: now - 60
};

function fixture(options = {}) {
  const calls = [];
  const mod = { exports: {} };

  const source = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../src/lib/executive-agent/" +
      "skipper-autonomous-correspondence-authorization.ts"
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
        SKIPPER_EMAIL_VERIFICATION_ENABLED: "true",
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
      signal
    ) {
      return mod.exports.revalidateSkipperStandingAuthorization(
        "registration_outreach",
        7,
        email,
        expectedGeneration,
        signal
      );
    },
    run(
      workflow = "registration_outreach",
      memberId = 7,
      recipient = email,
      signal
    ) {
      return mod.exports.getActiveSkipperStandingAuthorization(
        workflow,
        memberId,
        recipient,
        signal
      );
    }
  };
}

test("valid verified registration receives standing authority", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.authorizedBy, 1);
  assert.equal(result.mode, "autonomous");
  assert.equal(result.effectiveAfter, now - 60);
});

test("incoming correspondence uses its own workflow", async () => {
  const f = fixture();

  assert.ok(await f.run("incoming_reply"));

  assert.ok(
    f.calls[0].values.includes("incoming_reply")
  );
});

for (const flag of [
  "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
  "SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED",
  "SKIPPER_EMAIL_VERIFICATION_ENABLED"
]) {
  test("disabled " + flag + " prevents authorization", async () => {
    const f = fixture({
      env: { [flag]: "false" }
    });

    assert.equal(await f.run(), null);
    assert.equal(f.calls.length, 0);
  });
}

test("missing executive identity fails closed", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: "" }
  });

  assert.equal(await f.run(), null);
  assert.equal(f.calls.length, 0);
});

test("unsupported workflow fails before database access", async () => {
  const f = fixture();

  assert.equal(await f.run("payment"), null);
  assert.equal(f.calls.length, 0);
});

test("invalid member identity fails closed", async () => {
  const f = fixture();

  for (const id of [0, -1, 1.5, NaN, Infinity]) {
    assert.equal(
      await f.run("registration_outreach", id),
      null
    );
  }

  assert.equal(f.calls.length, 0);
});

test("noncanonical recipient is rejected", async () => {
  const f = fixture();

  assert.equal(
    await f.run("registration_outreach", 7, "Member@example.test"),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("recipient header injection is rejected", async () => {
  const f = fixture();

  assert.equal(
    await f.run(
      "registration_outreach",
      7,
      email + "\r\nBcc: other@example.test"
    ),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("missing authorization or enrollment denies execution", async () => {
  const f = fixture({ rows: [] });

  assert.equal(await f.run(), null);
});

test("ambiguous authorization records deny execution", async () => {
  const f = fixture({
    rows: [valid, valid]
  });

  assert.equal(await f.run(), null);
});

test("invalid authorizing administrator is rejected", async () => {
  const f = fixture({
    rows: [{ ...valid, authorizedBy: 0 }]
  });

  assert.equal(await f.run(), null);
});

test("future authorization timestamp is rejected", async () => {
  const f = fixture({
    rows: [{ ...valid, authorizedAfter: now + 3600 }]
  });

  assert.equal(await f.run(), null);
});

test("future enrollment timestamp is rejected", async () => {
  const f = fixture({
    rows: [{ ...valid, enrolledAfter: now + 3600 }]
  });

  assert.equal(await f.run(), null);
});

test("invalid timestamp evidence fails closed", async () => {
  const f = fixture({
    rows: [{ ...valid, enrolledAfter: null }]
  });

  assert.equal(await f.run(), null);
});

test("later executive grant controls effective boundary", async () => {
  const f = fixture({
    rows: [{
      ...valid,
      authorizedAfter: now - 30
    }]
  });

  const result = await f.run();

  assert.equal(result.effectiveAfter, now - 30);
});

test("storage failure never grants authority", async () => {
  const f = fixture({
    error: new Error("Storage unavailable")
  });

  assert.equal(await f.run(), null);
});

test("cancelled authorization performs no database access", async () => {
  const f = fixture();
  const controller = new AbortController();

  controller.abort();

  await assert.rejects(
    () => f.run(
      "registration_outreach",
      7,
      email,
      controller.signal
    )
  );

  assert.equal(f.calls.length, 0);
});

test("cancellation after database read prevents authorization", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterQuery() {
      controller.abort();
    }
  });

  await assert.rejects(
    () => f.run(
      "registration_outreach",
      7,
      email,
      controller.signal
    )
  );
});

test("authorization query requires active approved executive", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[0];

  assert.match(query.text, /admin\.isActive = 1/);
  assert.match(query.text, /admin\.isApproved = 1/);
  assert.match(query.text, /a\.revokedAt IS NULL/);
  assert.match(query.text, /a\.expiresAt > UTC_TIMESTAMP/);
  assert.ok(query.values.includes("executive-test"));
});

test("authorization query requires verified enrollment and consent", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[0];

  assert.match(query.text, /e\.revokedAt IS NULL/);
  assert.match(query.text, /p\.suppressedAt IS NULL/);
  assert.match(query.text, /v\.revokedAt IS NULL/);
  assert.match(query.text, /v\.consumedAt IS NOT NULL/);
  assert.match(query.text, /v\.consumedAt < v\.expiresAt/);
  assert.match(
    query.text,
    /p\.consentRecordedAt = e\.consentRecordedAt/
  );

  assert.ok(
    query.values.includes("skipper-email-consent-v1")
  );
});

test("authorization binds all recipient identity records", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[0];

  assert.match(query.text, /LOWER\(TRIM\(member\.email\)\)/);
  assert.match(query.text, /BINARY e\.recipientEmail/);
  assert.match(query.text, /BINARY p\.recipientEmail/);
  assert.match(query.text, /BINARY v\.recipientEmail/);

  assert.equal(
    query.values.filter(value => value === email).length,
    4
  );
});

test("standing authority query is read-only and bounded", async () => {
  const f = fixture();

  await f.run();

  const query = f.calls[0].text;

  assert.match(query.trim(), /^SELECT\b/);
  assert.match(query, /LIMIT 2/);
  assert.doesNotMatch(
    query,
    /\b(INSERT|UPDATE|DELETE|ALTER|DROP)\b/i
  );
});


test("standing authority requires unsuspended grant", async () => {
  const f = fixture();

  await f.run();

  assert.match(
    f.calls[0].text,
    /a\.suspendedAt IS NULL/
  );
});

test("standing authority requires unexpired grant", async () => {
  const f = fixture();

  await f.run();

  assert.match(
    f.calls[0].text,
    /a\.expiresAt > UTC_TIMESTAMP\(\)/
  );
});

test("standing authority rejects grants not yet effective", async () => {
  const f = fixture();

  await f.run();

  assert.match(
    f.calls[0].text,
    /a\.authorizedAt <= UTC_TIMESTAMP\(\)/
  );
});


test("standing authority returns persisted generation", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(
    result.authorityGeneration,
    generation
  );

  assert.match(
    f.calls[0].text,
    /a\.authorityGeneration/
  );
});

test("missing persisted generation denies authority", async () => {
  const row = { ...valid };
  delete row.authorityGeneration;

  const f = fixture({ rows: [row] });

  assert.equal(await f.run(), null);
});

test("malformed persisted generation denies authority", async () => {
  for (const value of [
    null,
    "",
    "invalid",
    123,
    "00000000-0000-0000-0000-000000000000",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  ]) {
    const f = fixture({
      rows: [{
        ...valid,
        authorityGeneration: value
      }]
    });

    assert.equal(await f.run(), null);
  }
});

test("exact claimed generation revalidates authority", async () => {
  const f = fixture();

  const result = await f.revalidate(generation);

  assert.equal(
    result.authorityGeneration,
    generation
  );

  assert.equal(f.calls.length, 1);
});

test("obsolete generation cannot regain authority", async () => {
  const f = fixture();

  assert.equal(
    await f.revalidate(obsoleteGeneration),
    null
  );

  assert.equal(f.calls.length, 1);
});

test("invalid claimed generation performs no database access", async () => {
  const f = fixture();

  for (const value of [
    undefined,
    null,
    "",
    "invalid",
    123
  ]) {
    assert.equal(
      await f.revalidate(value),
      null
    );
  }

  assert.equal(f.calls.length, 0);
});

test("matching generation cannot override revoked authority", async () => {
  const f = fixture({ rows: [] });

  assert.equal(
    await f.revalidate(generation),
    null
  );
});

test("matching generation cannot override disabled execution", async () => {
  const f = fixture({
    env: {
      SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED:
        "false"
    }
  });

  assert.equal(
    await f.revalidate(generation),
    null
  );

  assert.equal(f.calls.length, 0);
});

test("generation revalidation denies storage failure", async () => {
  const f = fixture({
    error: new Error("Storage unavailable")
  });

  assert.equal(
    await f.revalidate(generation),
    null
  );
});

test("generation revalidation respects cancellation", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterQuery() {
      controller.abort();
    }
  });

  await assert.rejects(
    () => f.revalidate(
      generation,
      controller.signal
    )
  );
});


test("malformed standing administrator evidence denies authority", async () => {
  for (const value of [
    true, false, null, undefined,
    "01", " 1", "1 ", "1e0",
    "0x1", "1\n", [1],
    2147483648, "2147483648"
  ]) {
    const f = fixture({
      rows: [{
        ...valid,
        authorizedBy: value
      }]
    });

    assert.equal(await f.run(), null);
  }
});

test("malformed standing timestamp evidence denies authority", async () => {
  for (const field of [
    "authorizedAfter",
    "enrolledAfter"
  ]) {
    for (const value of [
      true, false, null, undefined,
      "01", "1e3", " 123",
      "123\n", [123], 1.5,
      Number.MAX_SAFE_INTEGER + 1
    ]) {
      const f = fixture({
        rows: [{
          ...valid,
          [field]: value
        }]
      });

      assert.equal(await f.run(), null);
    }
  }
});

test("canonical database decimal strings preserve standing authority", async () => {
  const f = fixture({
    rows: [{
      ...valid,
      authorizedBy: String(valid.authorizedBy),
      authorizedAfter: String(valid.authorizedAfter),
      enrolledAfter: String(valid.enrolledAfter)
    }]
  });

  const result = await f.run();

  assert.ok(result);

  assert.equal(
    result.authorizedBy,
    valid.authorizedBy
  );

  assert.equal(
    result.authorizedAfter,
    valid.authorizedAfter
  );

  assert.equal(
    result.enrolledAfter,
    valid.enrolledAfter
  );
});

test("matching generation cannot override malformed numeric evidence", async () => {
  const f = fixture({
    rows: [{
      ...valid,
      authorizedBy: true
    }]
  });

  assert.equal(
    await f.revalidate(generation),
    null
  );
});
