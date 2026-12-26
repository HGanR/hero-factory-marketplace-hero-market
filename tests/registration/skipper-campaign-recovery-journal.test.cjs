const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const ts = require("typescript");

const sourcePath = path.resolve(
  __dirname,
  "../../src/lib/executive-agent/" +
  "skipper-campaign-recovery-journal.ts"
);

const compiled = ts.transpileModule(
  fs.readFileSync(sourcePath, "utf8"),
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
  if (name === "node:crypto") {
    return require(name);
  }
  if (name === "drizzle-orm") {
    return require(name);
  }
  throw new Error(
    "Unexpected journal dependency: " + name
  );
}

vm.runInThisContext(
  "(function(require,module,exports){" +
  compiled +
  "\n})",
  { filename: sourcePath }
)(
  restrictedRequire,
  loaded,
  loaded.exports
);

const {
  insertSkipperCampaignRecoveryJournal: insert,
} = loaded.exports;

const UUIDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
];

function reservation(memberId) {
  return "skipper-" + createHash("sha256")
    .update(JSON.stringify([memberId, "initial"]))
    .digest("hex");
}

function entry(overrides = {}) {
  return {
    requestId: UUIDS[0],
    campaignRequestId: UUIDS[1],
    authorityGeneration: UUIDS[2],
    registrationClaimId: UUIDS[3],
    reservationId: reservation(42),
    memberId: 42,
    originalAdministratorId: 1,
    recoveryAdministratorId: 2,
    evidenceDigest: "a".repeat(64),
    ...overrides,
  };
}

function transaction(result = { affectedRows: 1 }) {
  const calls = [];

  return {
    calls,
    async execute(query) {
      calls.push(query);
      return [result];
    },
  };
}

async function rejected(value) {
  const tx = transaction();

  await assert.rejects(
    insert(tx, value),
    /Invalid SKIPPER campaign recovery journal entry/
  );

  assert.equal(tx.calls.length, 0);
}

test("valid journal inserts exactly once", async () => {
  const tx = transaction();

  await insert(tx, entry());

  assert.equal(tx.calls.length, 1);
});

test("same administrator may recover campaign", async () => {
  const tx = transaction();

  await insert(
    tx,
    entry({ recoveryAdministratorId: 1 })
  );

  assert.equal(tx.calls.length, 1);
});

test("maximum supported administrator ID", async () => {
  const tx = transaction();

  await insert(
    tx,
    entry({
      originalAdministratorId: 2147483647,
      recoveryAdministratorId: 2147483647,
    })
  );

  assert.equal(tx.calls.length, 1);
});

test("null prototype entry accepted", async () => {
  const tx = transaction();

  const value = Object.assign(
    Object.create(null),
    entry()
  );

  await insert(tx, value);

  assert.equal(tx.calls.length, 1);
});

test("frozen entry accepted", async () => {
  const tx = transaction();

  await insert(tx, Object.freeze(entry()));

  assert.equal(tx.calls.length, 1);
});

test("SQL contains fixed recovery semantics", async () => {
  const { MySqlDialect } =
    require("drizzle-orm/mysql-core");

  const tx = transaction();

  await insert(tx, entry());

  const query = new MySqlDialect()
    .sqlToQuery(tx.calls[0]);

  assert.match(
    query.sql,
    /INSERT INTO skipper_campaign_recovery_journal/
  );

  assert.match(query.sql, /'review'/);
  assert.match(query.sql, /'sent'/);

  assert.match(
    query.sql,
    /'campaign_registration_corrected'/
  );

  assert.match(
    query.sql,
    /'CONFIRMED_CAMPAIGN_QUEUE_CORRECTED'/
  );

  assert.match(query.sql, /UTC_TIMESTAMP\(\)/);

  assert.doesNotMatch(
    query.sql,
    /INSERT IGNORE|ON DUPLICATE KEY|REPLACE INTO/i
  );

  const value = entry();

  assert.deepEqual(query.params, [
    value.requestId,
    value.campaignRequestId,
    value.authorityGeneration,
    value.registrationClaimId,
    value.reservationId,
    value.memberId,
    value.originalAdministratorId,
    value.recoveryAdministratorId,
    value.evidenceDigest,
  ]);

  assert.ok(
    !query.sql.includes(value.evidenceDigest)
  );
});

for (const value of [
  null,
  undefined,
  [],
  "",
  42,
  true,
  new Date(),
]) {
  test(
    "invalid entry type: " + String(value),
    async () => rejected(value)
  );
}

for (const field of Object.keys(entry())) {
  test("missing field: " + field, async () => {
    const value = entry();
    delete value[field];
    await rejected(value);
  });

  test("accessor rejected: " + field, async () => {
    const value = entry();
    let accessed = false;

    Object.defineProperty(value, field, {
      enumerable: true,
      get() {
        accessed = true;
        return "unexpected";
      },
    });

    await rejected(value);
    assert.equal(accessed, false);
  });

  test(
    "non-enumerable field: " + field,
    async () => {
      const value = entry();

      Object.defineProperty(value, field, {
        enumerable: false,
      });

      await rejected(value);
    }
  );
}

test("unexpected field rejected", async () => {
  await rejected(entry({ unexpected: true }));
});

test("symbol field rejected", async () => {
  const value = entry();
  value[Symbol("unexpected")] = true;
  await rejected(value);
});

test("inherited entry rejected", async () => {
  await rejected(Object.create(entry()));
});

const identityFields = [
  "requestId",
  "campaignRequestId",
  "authorityGeneration",
  "registrationClaimId",
];

for (const field of identityFields) {
  for (const value of [
    "",
    null,
    1,
    UUIDS[0] + "\n",
    "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      .toUpperCase(),
    "11111111-1111-1111-8111-111111111111",
    "11111111-1111-4111-7111-111111111111",
  ]) {
    test(
      "invalid " + field + ": " +
      JSON.stringify(value),
      async () => rejected(entry({ [field]: value }))
    );
  }
}

for (let i = 0; i < identityFields.length; i++) {
  for (let j = i + 1; j < identityFields.length; j++) {
    test(
      "duplicate identities: " +
      identityFields[i] + "/" + identityFields[j],
      async () => {
        await rejected(
          entry({ [identityFields[j]]: UUIDS[i] })
        );
      }
    );
  }
}

for (const value of [
  0,
  -1,
  1.5,
  NaN,
  Infinity,
  Number.MAX_SAFE_INTEGER + 1,
  "42",
  null,
]) {
  test(
    "invalid member: " + String(value),
    async () => rejected(entry({ memberId: value }))
  );
}

for (const field of [
  "originalAdministratorId",
  "recoveryAdministratorId",
]) {
  for (const value of [
    0,
    -1,
    1.5,
    2147483648,
    NaN,
    Infinity,
    "1",
    null,
  ]) {
    test(
      "invalid " + field + ": " + String(value),
      async () => rejected(entry({ [field]: value }))
    );
  }
}

for (const value of [
  "",
  null,
  1,
  reservation(43),
  reservation(42).toUpperCase(),
  reservation(42) + "\n",
]) {
  test(
    "invalid reservation: " + String(value),
    async () => rejected(
      entry({ reservationId: value })
    )
  );
}

for (const value of [
  "",
  null,
  1,
  "a".repeat(63),
  "a".repeat(65),
  "A".repeat(64),
  "g".repeat(64),
  "a".repeat(64) + "\n",
]) {
  test(
    "invalid digest: " + String(value),
    async () => rejected(
      entry({ evidenceDigest: value })
    )
  );
}

for (const value of [
  0,
  2,
  -1,
  1.5,
  "1",
  1n,
  null,
  undefined,
  NaN,
]) {
  test(
    "invalid affected rows: " + String(value),
    async () => {
      const tx = transaction({
        affectedRows: value,
      });

      await assert.rejects(
        insert(tx, entry()),
        /journal insertion failed/
      );

      assert.equal(tx.calls.length, 1);
    }
  );
}

test("missing database result rejected", async () => {
  const tx = transaction(null);

  await assert.rejects(
    insert(tx, entry()),
    /journal insertion failed/
  );
});

test("duplicate reservation conflict propagates", async () => {
  const error = Object.assign(
    new Error("Duplicate reservation"),
    { code: "ER_DUP_ENTRY" }
  );

  let calls = 0;

  const tx = {
    async execute() {
      calls++;
      throw error;
    },
  };

  await assert.rejects(
    insert(tx, entry()),
    failure => failure === error
  );

  assert.equal(calls, 1);
});

test("database failure propagates without retry", async () => {
  const error = new Error("Database unavailable");
  let calls = 0;

  const tx = {
    async execute() {
      calls++;
      throw error;
    },
  };

  await assert.rejects(
    insert(tx, entry()),
    failure => failure === error
  );

  assert.equal(calls, 1);
});

test("pre-aborted operation performs no SQL", async () => {
  const controller = new AbortController();
  const tx = transaction();

  controller.abort(new Error("Cancelled"));

  await assert.rejects(
    insert(tx, entry(), controller.signal),
    /Cancelled/
  );

  assert.equal(tx.calls.length, 0);
});

test("cancellation during insertion fails closed", async () => {
  const controller = new AbortController();

  let calls = 0;

  const tx = {
    async execute() {
      calls++;

      controller.abort(
        new Error("Cancelled during insertion")
      );

      return [{ affectedRows: 1 }];
    },
  };

  await assert.rejects(
    insert(tx, entry(), controller.signal),
    /Cancelled during insertion/
  );

  assert.equal(calls, 1);
});

test("caller mutation cannot change SQL parameters", async () => {
  const { MySqlDialect } =
    require("drizzle-orm/mysql-core");

  const supplied = entry();

  let query;

  const tx = {
    async execute(statement) {
      supplied.memberId = 99;
      supplied.evidenceDigest = "b".repeat(64);

      query = new MySqlDialect()
        .sqlToQuery(statement);

      return [{ affectedRows: 1 }];
    },
  };

  await insert(tx, supplied);

  assert.equal(query.params[5], 42);
  assert.equal(query.params[8], "a".repeat(64));
});
