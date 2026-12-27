const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function loadGovernanceDependency(
  name,
  resolveDependency
) {
  const allowed = new Set([
    "./skipper-governance-fingerprint",
    "./skipper-campaign-scope",
    "./skipper-governance-journal-ownership",
    "./skipper-governance-journal-finalization",
    "./skipper-campaign-authority-binding"
  ]);

  if (!allowed.has(name)) {
    throw new Error(
      "Unexpected governance dependency: " + name
    );
  }

  const filename = require("node:path").resolve(
    __dirname,
    "../../src/lib/executive-agent/",
    name.slice(2) + ".ts"
  );

  const source = fs.readFileSync(
    filename,
    "utf8"
  );

  const compiled = ts.transpileModule(
    source,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }
  ).outputText;

  const loaded = { exports: {} };

  vm.runInNewContext(compiled, {
    module: loaded,
    exports: loaded.exports,
    Buffer,
    process: {
      env: {
        ADMIN_USERNAME: "executive-test"
      }
    },
    require(dependency) {
      if (dependency === "server-only") {
        return {};
      }

      if (dependency === "node:crypto") {
        return require(dependency);
      }

      return resolveDependency(dependency);
    }
  });

  return loaded.exports;
}


const now = 1800000000;

const generation =
  "11111111-1111-4111-8111-111111111111";

const otherGeneration =
  "22222222-2222-4222-8222-222222222222";

const active = {
  authorityGeneration: generation,
  workflow: "registration_outreach",
  authorizedBy: 1,
  authorizedAfter: now - 3600,
  expiresAfter: now + 3600,
  suspendedAfter: null,
  revokedAfter: null,
  databaseNow: now
};

function fixture(options = {}) {
  const calls = [];
  const mod = { exports: {} };

  const env = {
    ADMIN_USERNAME: "synthetic-executive",
    ...options.env
  };

  const source = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../src/lib/executive-agent/" +
      "skipper-autonomous-governance.ts"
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

      if (options.storageError) {
        throw new Error("Storage unavailable");
      }

      if (calls.length === 1) {
        return [
          options.admins ?? [{ id: 1 }],
          []
        ];
      }

      if (options.controller) {
        options.controller.abort();
      }

      return [options.rows ?? [], []];
    }
  };

  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    process: { env },
    require: function resolveGovernanceModule(name) {
      if (name === "server-only") return {};

      if (name === "node:crypto") {
        return require("node:crypto");
      }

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

      if ([
        "./skipper-governance-fingerprint",
    "./skipper-campaign-scope",
        "./skipper-governance-journal-ownership",
        "./skipper-governance-journal-finalization",
        "./skipper-campaign-authority-binding"
      ].includes(name)) {
        return loadGovernanceDependency(
          name,
          dependency => resolveGovernanceModule(dependency)
        );
      }

      if (name === "./skipper-campaign-queue-preparation") {
        return {
          async prepareSkipperCampaignQueue() {
            throw new Error(
              "Authority status must never prepare campaign queues."
            );
          }
        };
      }

      if (name === "./skipper-commercial-db") {
        return {
          async withSkipperCommercialDb(run, signal) {
            signal?.throwIfAborted();
            return run(db);
          }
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
          require("node:path").resolve(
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
              "Unexpected generation import: " +
              dependency
            );
          }
        });

        return generationModule.exports;
      }

      throw new Error("Unexpected import: " + name);
    }
  });

  return {
    calls,
    run(adminUserId = 1, signal) {
      return mod.exports.getSkipperStandingAuthorityStatus(
        adminUserId,
        signal
      );
    }
  };
}

async function status(row) {
  const f = fixture({ rows: [row] });
  const result = await f.run();
  return result.authorizations[0].status;
}

test("missing grants report not authorized", async () => {
  const result = await fixture().run();

  assert.equal(result.authorizations.length, 2);

  for (const item of result.authorizations) {
    assert.equal(item.status, "not_authorized");
    assert.equal(item.authorization, null);
  }
});

test("valid standing grant reports active", async () => {
  assert.equal(await status(active), "active");
});

test("suspended grant reports suspended", async () => {
  assert.equal(
    await status({
      ...active,
      suspendedAfter: now - 60
    }),
    "suspended"
  );
});

test("expired grant reports expired", async () => {
  assert.equal(
    await status({
      ...active,
      expiresAfter: now
    }),
    "expired"
  );
});

test("revoked grant reports revoked", async () => {
  assert.equal(
    await status({
      ...active,
      revokedAfter: now - 60
    }),
    "revoked"
  );
});

test("revocation takes precedence over expiration", async () => {
  assert.equal(
    await status({
      ...active,
      expiresAfter: now - 30,
      revokedAfter: now - 60
    }),
    "revoked"
  );
});

test("expiration takes precedence over suspension", async () => {
  assert.equal(
    await status({
      ...active,
      expiresAfter: now,
      suspendedAfter: now - 60
    }),
    "expired"
  );
});

test("workflows maintain independent authority", async () => {
  const f = fixture({
    rows: [
      active,
      {
        ...active,
        workflow: "incoming_reply",
        authorityGeneration: otherGeneration,
        suspendedAfter: now - 60
      }
    ]
  });

  const result = await f.run();

  assert.equal(
    result.authorizations[0].status,
    "active"
  );

  assert.equal(
    result.authorizations[1].status,
    "suspended"
  );
});

test("invalid administrator cannot access status", async () => {
  const f = fixture();

  await assert.rejects(
    f.run(0),
    { code: "INVALID_ADMINISTRATOR" }
  );

  assert.equal(f.calls.length, 0);
});

test("missing executive configuration fails closed", async () => {
  const f = fixture({
    env: { ADMIN_USERNAME: "" }
  });

  await assert.rejects(
    f.run(),
    { code: "EXECUTIVE_IDENTITY_UNAVAILABLE" }
  );

  assert.equal(f.calls.length, 0);
});

test("unconfirmed executive cannot retrieve status", async () => {
  const f = fixture({ admins: [] });

  await assert.rejects(
    f.run(),
    { code: "EXECUTIVE_AUTHORITY_REQUIRED" }
  );

  assert.equal(f.calls.length, 1);
});

test("incorrect executive identity is rejected", async () => {
  const f = fixture({
    admins: [{ id: 99 }]
  });

  await assert.rejects(
    f.run(),
    { code: "EXECUTIVE_AUTHORITY_REQUIRED" }
  );
});

test("duplicate workflow records fail closed", async () => {
  const f = fixture({
    rows: [active, active]
  });

  await assert.rejects(
    f.run(),
    { code: "INVALID_AUTHORIZATION_STATE" }
  );
});

test("unknown workflow records fail closed", async () => {
  const f = fixture({
    rows: [{
      ...active,
      workflow: "deployment"
    }]
  });

  await assert.rejects(
    f.run(),
    { code: "INVALID_AUTHORIZATION_STATE" }
  );
});

test("future authorization timestamp is rejected", async () => {
  const f = fixture({
    rows: [{
      ...active,
      authorizedAfter: now + 1
    }]
  });

  await assert.rejects(
    f.run(),
    { code: "INVALID_AUTHORIZATION_STATE" }
  );
});

test("future suspension timestamp is rejected", async () => {
  const f = fixture({
    rows: [{
      ...active,
      suspendedAfter: now + 1
    }]
  });

  await assert.rejects(
    f.run(),
    { code: "INVALID_AUTHORIZATION_STATE" }
  );
});

test("active authority does not imply execution enabled", async () => {
  const result = await fixture({
    rows: [active]
  }).run();

  assert.equal(
    result.authorizations[0].status,
    "active"
  );

  for (const value of Object.values(
    result.executionFlags
  )) {
    assert.equal(value, false);
  }
});

test("execution flags do not create authority", async () => {
  const result = await fixture({
    env: {
      SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED: "true",
      SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED: "true",
      SKIPPER_EMAIL_VERIFICATION_ENABLED: "true",
      SKIPPER_COMMERCIAL_SCHEDULER_ENABLED: "true",
      SKIPPER_OUTREACH_SEND_ENABLED: "true"
    }
  }).run();

  for (const value of Object.values(
    result.executionFlags
  )) {
    assert.equal(value, true);
  }

  for (const item of result.authorizations) {
    assert.equal(item.status, "not_authorized");
  }
});

test("status retrieval is bounded and read only", async () => {
  const f = fixture({ rows: [active] });

  await f.run();

  assert.equal(f.calls.length, 2);

  for (const query of f.calls) {
    assert.match(query.text, /^\s*SELECT/i);
    assert.match(query.text, /LIMIT [23]/i);

    assert.doesNotMatch(
      query.text,
      /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i
    );
  }

  assert.match(f.calls[0].text, /isActive = 1/);
  assert.match(f.calls[0].text, /isApproved = 1/);
  assert.match(f.calls[1].text, /UTC_TIMESTAMP/);
});

test("cancellation prevents status disclosure", async () => {
  const controller = new AbortController();

  const f = fixture({
    rows: [active],
    controller
  });

  await assert.rejects(
    f.run(1, controller.signal),
    { name: "AbortError" }
  );
});


test("active status confirms generation and executive ownership", async () => {
  const f = fixture({ rows: [active] });
  const result = await f.run();
  const item = result.authorizations[0];

  assert.equal(item.authorityEligible, true);
  assert.equal(item.executiveOwnershipConfirmed, true);
  assert.equal(item.generationValidated, true);

  assert.equal(
    item.authorization.authorityGeneration,
    generation
  );

  assert.match(
    f.calls[1].text,
    /authorityGeneration/
  );
});

test("historical executive grant is not eligible", async () => {
  const result = await fixture({
    rows: [{
      ...active,
      authorizedBy: 99
    }]
  }).run();

  const item = result.authorizations[0];

  assert.equal(item.status, "active");
  assert.equal(item.authorityEligible, false);
  assert.equal(item.executiveOwnershipConfirmed, false);
  assert.equal(item.generationValidated, true);
});

test("missing authority has no generation or eligibility", async () => {
  const result = await fixture().run();

  for (const item of result.authorizations) {
    assert.equal(item.authorityEligible, false);
    assert.equal(item.executiveOwnershipConfirmed, false);
    assert.equal(item.generationValidated, false);
    assert.equal(item.authorization, null);
  }
});

test("inactive grants never report eligible authority", async () => {
  for (const row of [
    { ...active, suspendedAfter: now - 60 },
    { ...active, expiresAfter: now },
    { ...active, revokedAfter: now - 60 }
  ]) {
    const result = await fixture({
      rows: [row]
    }).run();

    assert.equal(
      result.authorizations[0].authorityEligible,
      false
    );
  }
});

test("malformed generation prevents status disclosure", async () => {
  for (const value of [
    undefined,
    null,
    "",
    123,
    "invalid",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
  ]) {
    await assert.rejects(
      fixture({
        rows: [{
          ...active,
          authorityGeneration: value
        }]
      }).run(),
      { code: "INVALID_AUTHORIZATION_STATE" }
    );
  }
});

test("generation with trailing characters is rejected", async () => {
  for (const suffix of [
    "\n",
    "\r",
    "\r\n",
    " ",
    "\u2028",
    "\u2029"
  ]) {
    await assert.rejects(
      fixture({
        rows: [{
          ...active,
          authorityGeneration: generation + suffix
        }]
      }).run(),
      { code: "INVALID_AUTHORIZATION_STATE" }
    );
  }
});

test("duplicate generations across workflows fail closed", async () => {
  await assert.rejects(
    fixture({
      rows: [
        active,
        {
          ...active,
          workflow: "incoming_reply"
        }
      ]
    }).run(),
    { code: "INVALID_AUTHORIZATION_STATE" }
  );
});

test("independent workflows preserve distinct generations", async () => {
  const result = await fixture({
    rows: [
      active,
      {
        ...active,
        workflow: "incoming_reply",
        authorityGeneration: otherGeneration
      }
    ]
  }).run();

  assert.equal(
    result.authorizations[0].authorization.authorityGeneration,
    generation
  );

  assert.equal(
    result.authorizations[1].authorization.authorityGeneration,
    otherGeneration
  );
});

test("authority eligibility does not enable execution flags", async () => {
  const result = await fixture({
    rows: [active]
  }).run();

  assert.equal(
    result.authorizations[0].authorityEligible,
    true
  );

  for (const value of Object.values(
    result.executionFlags
  )) {
    assert.equal(value, false);
  }
});

test("null authorization record fails closed", async () => {
  await assert.rejects(
    fixture({ rows: [null] }).run(),
    { code: "INVALID_AUTHORIZATION_STATE" }
  );
});


test("malformed executive identity evidence denies status", async () => {
  for (const value of [
    true, false, null, undefined,
    "01", " 1", "1 ", "1e0",
    "0x1", "1\n", [1],
    2147483648
  ]) {
    const f = fixture({
      admins: [{ id: value }],
      rows: [active]
    });

    await assert.rejects(
      f.run(),
      /EXECUTIVE_AUTHORITY_REQUIRED/
    );

    assert.equal(f.calls.length, 1);
  }
});

test("malformed authorization owner denies status disclosure", async () => {
  for (const value of [
    true, false, null, undefined,
    "01", " 1", "1e0", "0x1",
    "1\n", [1], 2147483648,
    "2147483648"
  ]) {
    const f = fixture({
      rows: [{
        ...active,
        authorizedBy: value
      }]
    });

    await assert.rejects(
      f.run(),
      /INVALID_AUTHORIZATION_STATE/
    );

    assert.equal(f.calls.length, 2);
  }
});

test("malformed authorization timestamps deny status disclosure", async () => {
  for (const field of [
    "authorizedAfter",
    "expiresAfter",
    "databaseNow",
    "suspendedAfter",
    "revokedAfter"
  ]) {
    for (const value of [
      true, false, undefined,
      "01", "1e3", " 123",
      "123\n", [123], 1.5,
      Number.MAX_SAFE_INTEGER + 1
    ]) {
      const f = fixture({
        rows: [{
          ...active,
          [field]: value
        }]
      });

      await assert.rejects(
        f.run(),
        /INVALID_AUTHORIZATION_STATE/
      );
    }
  }
});

test("canonical decimal evidence preserves eligible status", async () => {
  const f = fixture({
    admins: [{ id: "1" }],
    rows: [{
      ...active,
      authorizedBy: String(active.authorizedBy),
      authorizedAfter: String(active.authorizedAfter),
      expiresAfter: String(active.expiresAfter),
      databaseNow: String(active.databaseNow)
    }]
  });

  const result = await f.run();
  const item = result.authorizations[0];

  assert.equal(item.status, "active");
  assert.equal(item.authorityEligible, true);
  assert.equal(item.executiveOwnershipConfirmed, true);
  assert.equal(item.generationValidated, true);

  assert.equal(
    item.authorization.authorizedBy,
    active.authorizedBy
  );

  assert.equal(
    item.authorization.authorizedAfter,
    active.authorizedAfter
  );

  assert.equal(
    item.authorization.expiresAfter,
    active.expiresAfter
  );
});

test("canonical suspension timestamp remains ineligible", async () => {
  const f = fixture({
    rows: [{
      ...active,
      suspendedAfter: String(now - 60)
    }]
  });

  const result = await f.run();
  const item = result.authorizations[0];

  assert.equal(item.status, "suspended");
  assert.equal(item.authorityEligible, false);

  assert.equal(
    item.authorization.suspendedAfter,
    now - 60
  );
});
