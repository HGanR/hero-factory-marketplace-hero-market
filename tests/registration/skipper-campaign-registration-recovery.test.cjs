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

function setup(options = {}) {
  const calls = [];
  const inspections = [];
  const sequence = [];

  const transaction = {
    async execute(query) {
      sequence.push("update");
      calls.push(query);

      if (options.updateError) {
        throw options.updateError;
      }

      if (options.onUpdate) {
        options.onUpdate();
      }

      if (
        Object.prototype.hasOwnProperty.call(
          options,
          "response"
        )
      ) return options.response;

      return [{ affectedRows: 1 }];
    },
  };

  const {
    reconcileConfirmedCampaignRegistrationInTransaction:
      reconcile,
  } = loadModule(
    "skipper-campaign-registration-recovery",
    {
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

      "./skipper-campaign-registration-locked-evidence": {
        async inspectLockedSkipperCampaignDelivery(
          tx,
          supplied,
          id,
          signal
        ) {
          sequence.push("inspect");

          assert.equal(tx, transaction);

          inspections.push({
            authority: supplied,
            reservationId: id,
            signal,
          });

          if (options.inspectError) {
            throw options.inspectError;
          }

          if (options.onInspect) {
            options.onInspect();
          }

          return options.confirmed !== false;
        },
      },
    }
  );

  return {
    transaction,
    calls,
    inspections,
    sequence,

    run(
      input = authority(),
      id = reservation(),
      signal
    ) {
      return reconcile(
        transaction,
        input,
        id,
        signal
      );
    },
  };
}

test("confirmed delivery corrects exactly one record",
async () => {
  const f = setup();
  const result = await f.run();

  assert.equal(
    result.status,
    "updated_in_transaction"
  );

  assert.equal(
    result.reason,
    "CONFIRMED_CAMPAIGN_QUEUE_CORRECTED"
  );

  assert.equal(result.affectedRows, 1);
  assert.equal(result.commitConfirmed, false);
  assert.equal(result.auditRequired, true);
  assert.equal(result.messagesSent, 0);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.ownershipReleased, false);

  assert.deepEqual(
    f.sequence,
    ["inspect", "update"]
  );

  assert.equal(f.calls.length, 1);
});

test("unconfirmed evidence cannot mutate queue",
async () => {
  const f = setup({ confirmed: false });
  const result = await f.run();

  assert.equal(result.status, "held");

  assert.equal(
    result.reason,
    "CAMPAIGN_DELIVERY_EVIDENCE_NOT_CONFIRMED"
  );

  assert.equal(result.affectedRows, 0);
  assert.equal(result.messagesSent, 0);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.ownershipReleased, false);
  assert.equal(f.calls.length, 0);

  assert.deepEqual(f.sequence, ["inspect"]);
});

for (const value of [
  0, 2, -1, 1.5, "1", 1n,
  null, undefined, NaN, Infinity,
  true, false
]) {
  test(
    "invalid affected rows: " + String(value),
    async () => {
      const f = setup({
        response: [{ affectedRows: value }],
      });

      await assert.rejects(
        f.run(),
        /conditional update failed/
      );

      assert.equal(f.calls.length, 1);
    }
  );
}

for (const response of [
  [], [null], [undefined], [{}],
  [false], [42], ["invalid"]
]) {
  test(
    "malformed update result: " +
      JSON.stringify(response),
    async () => {
      const f = setup({ response });

      await assert.rejects(f.run());

      assert.equal(f.calls.length, 1);
    }
  );
}

async function rejectedAuthority(input) {
  const f = setup();

  await assert.rejects(
    f.run(input),
    /Invalid campaign recovery authority/
  );

  assert.equal(f.inspections.length, 0);
  assert.equal(f.calls.length, 0);
}

for (const input of [
  null, false, true, 42, "", [], {},
  new Date()
]) {
  test(
    "invalid authority: " + String(input),
    async () => rejectedAuthority(input)
  );
}

for (const key of Object.keys(authority())) {
  test("missing authority field: " + key,
  async () => {
    const input = authority();
    delete input[key];

    await rejectedAuthority(input);
  });

  test("authority accessor rejected: " + key,
  async () => {
    const input = authority();

    Object.defineProperty(input, key, {
      enumerable: true,
      get() {
        throw new Error("ACCESSOR_INVOKED");
      },
    });

    await rejectedAuthority(input);
  });

  test("non-enumerable authority field: " + key,
  async () => {
    const input = authority();

    Object.defineProperty(input, key, {
      enumerable: false,
    });

    await rejectedAuthority(input);
  });
}

for (const overrides of [
  { campaignRequestId: GENERATION },
  { authorityGeneration: CLAIM },
  { registrationClaimId: CAMPAIGN },
  { campaignRequestId: "invalid" },
  { adminUserId: 0 },
  { adminUserId: 2147483648 },
  { adminUserId: "1" },
  { memberId: 0 },
  { memberId: -1 },
  { memberId: 1.5 },
  { memberId: Number.MAX_SAFE_INTEGER + 1 },
  { approvalId: "invalid" },
  { recipientEmail: "MEMBER@example.com" },
  { recipientEmail: "invalid" },
  { recipientEmail: " member@example.com" },
  { unexpected: true },
]) {
  test(
    "invalid authority values: " +
      JSON.stringify(overrides),
    async () => rejectedAuthority(
      authority(overrides)
    )
  );
}

test("symbol property rejected", async () => {
  const input = authority();
  input[Symbol("unexpected")] = true;

  await rejectedAuthority(input);
});

test("inherited authority rejected", async () => {
  await rejectedAuthority(
    Object.create(authority())
  );
});

for (const id of [
  null, 42, "", "invalid",
  reservation(8),
  reservation().toUpperCase(),
  reservation() + "\n"
]) {
  test(
    "invalid reservation: " + String(id),
    async () => {
      const f = setup();

      await assert.rejects(
        f.run(authority(), id),
        /Invalid campaign recovery authority/
      );

      assert.equal(f.inspections.length, 0);
      assert.equal(f.calls.length, 0);
    }
  );
}

test("frozen authority accepted", async () => {
  const f = setup();

  const result = await f.run(
    Object.freeze(authority())
  );

  assert.equal(result.affectedRows, 1);
});

test("null prototype authority accepted",
async () => {
  const f = setup();

  const input = Object.assign(
    Object.create(null),
    authority()
  );

  assert.equal(
    (await f.run(input)).affectedRows,
    1
  );
});

test("inspection error prevents mutation",
async () => {
  const error = new Error("INSPECTION_FAILURE");
  const f = setup({ inspectError: error });

  await assert.rejects(
    f.run(),
    value => value === error
  );

  assert.equal(f.calls.length, 0);
});

test("update failure propagates without retry",
async () => {
  const error = new Error("UPDATE_FAILURE");
  const f = setup({ updateError: error });

  await assert.rejects(
    f.run(),
    value => value === error
  );

  assert.equal(f.calls.length, 1);
});

test("pre-aborted operation performs no SQL",
async () => {
  const controller = new AbortController();
  controller.abort();

  const f = setup();

  await assert.rejects(
    f.run(
      authority(),
      reservation(),
      controller.signal
    )
  );

  assert.equal(f.inspections.length, 0);
  assert.equal(f.calls.length, 0);
});

test("cancellation during inspection prevents mutation",
async () => {
  const controller = new AbortController();

  const f = setup({
    onInspect() {
      controller.abort();
    },
  });

  await assert.rejects(
    f.run(
      authority(),
      reservation(),
      controller.signal
    )
  );

  assert.equal(f.inspections.length, 1);
  assert.equal(f.calls.length, 0);
});

test("cancellation during update fails closed",
async () => {
  const controller = new AbortController();

  const f = setup({
    onUpdate() {
      controller.abort();
    },
  });

  await assert.rejects(
    f.run(
      authority(),
      reservation(),
      controller.signal
    )
  );

  assert.equal(f.calls.length, 1);
});

test("caller mutation cannot substitute authority",
async () => {
  const input = authority();

  const f = setup({
    onInspect() {
      input.memberId = 999;
      input.recipientEmail = "other@example.com";
      input.adminUserId = 999;
    },
  });

  await f.run(input);

  const query = new MySqlDialect()
    .sqlToQuery(f.calls[0]);

  assert.ok(query.params.includes(7));

  assert.ok(
    query.params.includes("member@example.com")
  );

  assert.ok(!query.params.includes(999));

  assert.ok(
    !query.params.includes("other@example.com")
  );

  assert.equal(
    Object.isFrozen(
      f.inspections[0].authority
    ),
    true
  );
});

test("conditional update preserves all evidence predicates",
async () => {
  const f = setup();

  await f.run();

  const compiled = new MySqlDialect()
    .sqlToQuery(f.calls[0]);

  const sql = compiled.sql
    .replace(/\s+/g, " ")
    .trim();

  assert.match(
    sql,
    /^UPDATE skipper_registration_outreach_queue q/
  );

  assert.equal(
    (sql.match(/INNER JOIN/g) || []).length,
    6
  );

  const lockedSource = fs.readFileSync(
    path.join(
      dir,
      "skipper-campaign-registration-locked-evidence.ts"
    ),
    "utf8"
  );

  const correctionSource = fs.readFileSync(
    path.join(
      dir,
      "skipper-campaign-registration-recovery.ts"
    ),
    "utf8"
  );

  const expected = lockedSource
    .split("      WHERE q.memberId")[1]
    .split("      LIMIT 2")[0]
    .trim();

  const actual = correctionSource
    .split("      WHERE q.memberId")[1]
    .split("`);")[0]
    .trim();

  assert.equal(actual, expected);

  assert.match(
    sql,
    /SET q.status = 'sent', q.completedAt = UTC_TIMESTAMP\(\)/
  );

  assert.match(
    sql,
    /AND q.status = 'review'/
  );

  assert.match(
    sql,
    /AND e.status = 'SENT'/
  );

  assert.ok(compiled.params.includes(CAMPAIGN));
  assert.ok(compiled.params.includes(GENERATION));
  assert.ok(compiled.params.includes(CLAIM));

  assert.ok(
    compiled.params.includes(reservation())
  );

  assert.ok(
    compiled.params.includes("standing-" + CLAIM)
  );

  assert.ok(!sql.includes(CAMPAIGN));
  assert.ok(!sql.includes(CLAIM));
});

test("primitive has no independent execution capability",
() => {
  const source = fs.readFileSync(
    path.join(
      dir,
      "skipper-campaign-registration-recovery.ts"
    ),
    "utf8"
  );

  for (const prohibited of [
    "withSkipperCommercialDb(",
    "createConnection(",
    ".transaction(",
    ".commit(",
    ".rollback(",
    "sendEmail(",
    "sendMail(",
    "fetch(",
    "verifySkipperCampaignTransmissionAuthority(",
  ]) {
    assert.ok(
      !source.includes(prohibited),
      prohibited
    );
  }

  assert.equal(
    (source.match(/transaction\.execute\(/g) || [])
      .length,
    1
  );
});
