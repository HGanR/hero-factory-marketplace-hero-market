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

const {
  inspectLockedSkipperCampaignDelivery: inspect,
} = loadModule(
  "skipper-campaign-registration-locked-evidence",
  {
    "./skipper-campaign-recovery-projection":
      loadModule(
        "skipper-campaign-recovery-projection",
        {}
      ),

    "./skipper-campaign-transmission-authority": {
      isSkipperCampaignTransmissionAuthority:
        authorityModule.exports
          .isSkipperCampaignTransmissionAuthority,

      verifySkipperCampaignTransmissionAuthority() {
        throw new Error(
          "Current authority verification forbidden"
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

function reservation(memberId = 7) {
  return "skipper-" + createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

function evidence(overrides = {}) {
  return {
    memberId: 7,
    campaignRequestId: CAMPAIGN,
    authorityGeneration: GENERATION,
    claimId: CLAIM,
    reservationId: reservation(),
    queueStatus: "review",
    ...overrides,
  };
}

function transaction(rows = [evidence()]) {
  const calls = [];

  return {
    calls,
    async execute(query) {
      calls.push(query);
      return [rows];
    },
  };
}

async function rejectedAuthority(value) {
  const tx = transaction();

  assert.equal(
    await inspect(tx, value, reservation()),
    false
  );

  assert.equal(tx.calls.length, 0);
}

test("confirmed reviewed evidence accepted", async () => {
  const tx = transaction();

  assert.equal(
    await inspect(tx, authority(), reservation()),
    true
  );

  assert.equal(tx.calls.length, 1);
});

test("canonical numeric string accepted", async () => {
  const tx = transaction([
    evidence({ memberId: "7" }),
  ]);

  assert.equal(
    await inspect(tx, authority(), reservation()),
    true
  );
});

test("frozen authority accepted", async () => {
  const tx = transaction();

  assert.equal(
    await inspect(
      tx,
      Object.freeze(authority()),
      reservation()
    ),
    true
  );
});

test("null prototype authority accepted", async () => {
  const tx = transaction();

  const value = Object.assign(
    Object.create(null),
    authority()
  );

  assert.equal(
    await inspect(tx, value, reservation()),
    true
  );
});

for (const status of [
  "processing",
  "queued",
  "sent",
  "suppressed",
  "unknown",
  null,
  undefined,
]) {
  test(
    "non-reviewed state rejected: " + String(status),
    async () => {
      const tx = transaction([
        evidence({ queueStatus: status }),
      ]);

      assert.equal(
        await inspect(
          tx,
          authority(),
          reservation()
        ),
        false
      );
    }
  );
}

for (const rows of [
  [],
  null,
  undefined,
  {},
  false,
  42,
  "invalid",
  [null],
  [[]],
  [42],
  ["invalid"],
  [evidence(), evidence()],
]) {
  test(
    "ambiguous evidence rejected: " +
      JSON.stringify(rows),
    async () => {
      const tx = transaction();
      tx.execute = async () => [rows];

      assert.equal(
        await inspect(
          tx,
          authority(),
          reservation()
        ),
        false
      );
    }
  );
}

const substitutions = {
  memberId: [8, "07", "7.0", " 7", true, null],
  campaignRequestId: [GENERATION, null],
  authorityGeneration: [CAMPAIGN, null],
  claimId: [CAMPAIGN, null],
  reservationId: [reservation(8), null],
};

for (const [field, values] of
  Object.entries(substitutions)) {
  for (const value of values) {
    test(
      "persisted substitution rejected: " +
        field + "=" + String(value),
      async () => {
        const tx = transaction([
          evidence({ [field]: value }),
        ]);

        assert.equal(
          await inspect(
            tx,
            authority(),
            reservation()
          ),
          false
        );
      }
    );
  }
}

for (const field of Object.keys(evidence())) {
  test(
    "missing persisted field: " + field,
    async () => {
      const row = evidence();
      delete row[field];

      assert.equal(
        await inspect(
          transaction([row]),
          authority(),
          reservation()
        ),
        false
      );
    }
  );
}

for (const value of [
  null,
  undefined,
  false,
  true,
  42,
  "",
  [],
  {},
  new Date(),
]) {
  test(
    "invalid authority: " + String(value),
    async () => rejectedAuthority(value)
  );
}

for (const field of Object.keys(authority())) {
  test(
    "missing authority field: " + field,
    async () => {
      const value = authority();
      delete value[field];

      await rejectedAuthority(value);
    }
  );

  test(
    "authority accessor rejected: " + field,
    async () => {
      const value = authority();
      let accessed = false;

      Object.defineProperty(value, field, {
        enumerable: true,
        get() {
          accessed = true;
          return "unexpected";
        },
      });

      await rejectedAuthority(value);

      assert.equal(accessed, false);
    }
  );

  test(
    "non-enumerable authority field: " + field,
    async () => {
      const value = authority();

      Object.defineProperty(value, field, {
        enumerable: false,
      });

      await rejectedAuthority(value);
    }
  );
}

test("unexpected authority property rejected", async () => {
  await rejectedAuthority(
    authority({ unexpected: true })
  );
});

test("symbol authority property rejected", async () => {
  const value = authority();

  value[Symbol("unexpected")] = true;

  await rejectedAuthority(value);
});

test("inherited authority rejected", async () => {
  await rejectedAuthority(
    Object.create(authority())
  );
});

for (const value of [
  null,
  undefined,
  42,
  "",
  "invalid",
  reservation(8),
  reservation().toUpperCase(),
  reservation() + "\n",
]) {
  test(
    "invalid reservation: " + String(value),
    async () => {
      const tx = transaction();

      assert.equal(
        await inspect(tx, authority(), value),
        false
      );

      assert.equal(tx.calls.length, 0);
    }
  );
}

test("all seven evidence tables explicitly joined", async () => {
  const tx = transaction();

  await inspect(tx, authority(), reservation());

  const query = new MySqlDialect()
    .sqlToQuery(tx.calls[0]);

  const tables = [
    "skipper_registration_outreach_queue",
    "skipper_campaign_recipients",
    "skipper_campaign_scopes",
    "skipper_campaign_authority_bindings",
    "skipper_governance_requests",
    "skipper_campaign_recipient_snapshots",
    "email_notifications",
  ];

  for (const table of tables) {
    assert.match(
      query.sql,
      new RegExp(
        "(?:FROM|INNER JOIN)\\s+" +
        table + "\\b"
      )
    );
  }

  assert.match(
    query.sql,
    /LIMIT 2\s+FOR UPDATE\s*$/
  );

  assert.doesNotMatch(
    query.sql,
    /AND EXISTS\s*\(/
  );

  assert.match(
    query.sql,
    /q\.status = 'review'/
  );

  assert.doesNotMatch(
    query.sql,
    /q\.status = 'processing'/
  );
});

test("historical evidence predicates preserved", async () => {
  const tx = transaction();

  await inspect(tx, authority(), reservation());

  const { sql } = new MySqlDialect()
    .sqlToQuery(tx.calls[0]);

  const checks = [
    /q\.completedAt >= q\.claimedAt/,
    /q\.completedAt <= UTC_TIMESTAMP/,
    /s\.fingerprintVersion = 2/,
    /s\.audience = 'pending_accounts'/,
    /g\.workflow = 'registration_outreach'/,
    /g\.action = 'grant'/,
    /g\.status = 'committed'/,
    /g\.auditId IS NOT NULL/,
    /BINARY g\.requestFingerprint/,
    /r\.selectedAt <= snap\.completedAt/,
    /snap\.completedAt <= q\.claimedAt/,
    /b\.boundAt <= q\.claimedAt/,
    /e\.emailType = 'SKIPPER_OUTREACH'/,
    /e\.status = 'SENT'/,
    /e\.sentAt >= q\.claimedAt/,
    /e\.sentAt <= UTC_TIMESTAMP/,
    /JSON_VALID\(e\.metadata\)/,
    /campaign_registration/,
    /campaignMetadataVersion/,
    /initial_outreach/,
    /gmailMessageId/,
    /gmailThreadId/,
    /reconciliationRequired/,
    /ELSE FALSE/,
  ];

  for (const pattern of checks) {
    assert.match(sql, pattern);
  }
});

test("historical identities parameterized", async () => {
  const tx = transaction();

  await inspect(tx, authority(), reservation());

  const query = new MySqlDialect()
    .sqlToQuery(tx.calls[0]);

  for (const value of [
    CAMPAIGN,
    GENERATION,
    CLAIM,
    reservation(),
    "member@example.com",
    "standing-" + CLAIM,
  ]) {
    assert.ok(query.params.includes(value));

    assert.ok(!query.sql.includes(value));
  }

  assert.ok(query.params.includes(7));
  assert.ok(query.params.includes(1));
});

test("pre-aborted operation performs no SQL", async () => {
  const controller = new AbortController();
  const tx = transaction();

  controller.abort(new Error("Cancelled"));

  await assert.rejects(
    inspect(
      tx,
      authority(),
      reservation(),
      controller.signal
    ),
    /Cancelled/
  );

  assert.equal(tx.calls.length, 0);
});

test("cancellation during query rejects evidence", async () => {
  const controller = new AbortController();

  let calls = 0;

  const tx = {
    async execute() {
      calls++;

      controller.abort(
        new Error("Cancelled during query")
      );

      return [[evidence()]];
    },
  };

  await assert.rejects(
    inspect(
      tx,
      authority(),
      reservation(),
      controller.signal
    ),
    /Cancelled during query/
  );

  assert.equal(calls, 1);
});

test("database error propagates without retry", async () => {
  const error = new Error("Database unavailable");

  let calls = 0;

  const tx = {
    async execute() {
      calls++;
      throw error;
    },
  };

  await assert.rejects(
    inspect(tx, authority(), reservation()),
    failure => failure === error
  );

  assert.equal(calls, 1);
});

test("caller mutation cannot substitute authority", async () => {
  const supplied = authority();

  const tx = {
    async execute(query) {
      supplied.memberId = 99;
      supplied.campaignRequestId = GENERATION;
      supplied.recipientEmail = "other@example.com";

      const compiled = new MySqlDialect()
        .sqlToQuery(query);

      assert.ok(compiled.params.includes(7));
      assert.ok(compiled.params.includes(CAMPAIGN));

      assert.ok(
        compiled.params.includes("member@example.com")
      );

      assert.ok(
        !compiled.params.includes("other@example.com")
      );

      return [[evidence()]];
    },
  };

  assert.equal(
    await inspect(tx, supplied, reservation()),
    true
  );
});

test("locked reader cannot mutate or transmit", () => {
  const source = fs.readFileSync(
    path.join(
      dir,
      "skipper-campaign-registration-locked-evidence.ts"
    ),
    "utf8"
  );

  assert.doesNotMatch(
    source,
    /withSkipperCommercialDb|createConnection|\.commit\(|\.rollback\(|\.transaction\(|fetch\(|sendMail\(|sendEmail\(/
  );

  assert.doesNotMatch(
    source,
    /\b(?:INSERT INTO|DELETE FROM|UPDATE\s+skipper_|ALTER TABLE|DROP TABLE)\b/i
  );

  assert.doesNotMatch(
    source,
    /verifySkipperCampaignTransmissionAuthority/
  );

  assert.equal(
    (source.match(/transaction\.execute\(/g) || [])
      .length,
    1
  );
});
