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

async function invokeRegistrationCallback(
  callback, argument, mode, swallow, events
) {
  if (!mode) return callback(argument);

  const expectedError =
    "UNCONFIRMED_REGISTRATION_OUTCOME";

  if (mode === "concurrent") {
    const results = await Promise.allSettled([
      callback(argument),
      callback(argument)
    ]);

    assert.equal(results[1].status, "rejected");
    assert.equal(
      results[1].reason.message,
      expectedError
    );

    events.push("duplicate-denied");

    if (results[0].status === "rejected") {
      assert.equal(
        results[0].reason.message,
        expectedError
      );

      throw results[0].reason;
    }

    if (!swallow) throw results[1].reason;

    return results[0].value;
  }

  assert.equal(mode, "sequential");

  const result = await callback(argument);

  try {
    await callback(argument);
  } catch (error) {
    assert.equal(error.message, expectedError);
    events.push("duplicate-denied");

    if (!swallow) throw error;

    return result;
  }

  assert.fail("Duplicate callback was accepted");
}

function fixture(options = {}) {
  const events = [];
  const queries = [];
  const persisted = new Map();

  const registration = load(
    "skipper-governance-request-registration.ts",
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
          : "executive"
    }
  );

  const adapter = {
    async withSkipperCommercialDb(run, signal) {
      events.push("connect");
      signal?.throwIfAborted();

      if (options.connectionFailure) {
        throw new Error("CONNECTION_FAILURE");
      }

      if (options.skipTransaction) {
        return options.fabricatedEvidence;
      }

      const db = {
        async transaction(callback) {
          events.push("begin");

          const staged = new Map(persisted);
          let committed = false;

          try {
            if (options.skipTransactionCallback) {
              return options.fabricatedEvidence;
            }

            const tx = {
              async execute(query) {
                queries.push(query);

                if (/SELECT\s+id/i.test(query.text)) {
                  events.push("verify");
                  options.afterSelect?.();

                  return Object.hasOwn(options, "admin")
                    ? options.admin
                    : [[{ id: 1 }], []];
                }

                if (
                  /INSERT INTO skipper_governance_requests/i
                    .test(query.text)
                ) {
                  events.push("insert");

                  if (options.insertionFailure) {
                    throw new Error("INSERT_FAILURE");
                  }

                  const id = query.values[0];

                  if (staged.has(id)) {
                    throw new Error("ER_DUP_ENTRY");
                  }

                  staged.set(id, query.values);
                  options.afterInsert?.();

                  return Object.hasOwn(options, "insertion")
                    ? options.insertion
                    : [{ affectedRows: 1 }, []];
                }

                throw new Error("UNEXPECTED_SQL");
              }
            };

            const result =
              await invokeRegistrationCallback(
                callback,
                tx,
                options.duplicateTransaction,
                options.swallowDuplicate,
                events
              );

            events.push("commit-attempt");

            if (options.commitFailure) {
              throw new Error("COMMIT_UNCONFIRMED");
            }

            for (const [key, value] of staged) {
              persisted.set(key, value);
            }

            committed = true;
            events.push("committed");
            options.afterCommit?.();

            if (options.lostResponse) {
              throw new Error("COMMIT_RESPONSE_LOST");
            }

            return options.alterTransactionEvidence
              ? options.alterTransactionEvidence(result)
              : result;

          } catch (error) {
            if (!committed) {
              events.push("rollback");
            }

            throw error;
          }
        }
      };

      const result =
        await invokeRegistrationCallback(
          run,
          db,
          options.duplicateAdapter,
          options.swallowDuplicate,
          events
        );

      return options.alterAdapterEvidence
        ? options.alterAdapterEvidence(result)
        : result;
    }
  };

  const owner = load(
    "skipper-governance-registration-owner.ts",
    {
      "./skipper-commercial-db": adapter,
      "./skipper-governance-fingerprint": fingerprint,
      "./skipper-governance-request-registration": {
        async insertGovernanceRequest(tx, request, signal) {
          const evidence =
            await registration.insertGovernanceRequest(
              tx, request, signal
            );

          return options.alterEvidence
            ? options.alterEvidence(evidence)
            : evidence;
        }
      }
    }
  );

  return {
    events,
    queries,
    persisted,
    run(request = input, signal) {
      return owner.registerGovernanceRequest(
        request, signal
      );
    }
  };
}

test("confirmed commit returns immutable evidence", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.registrationCommitted, true);
  assert.equal(result.status, "pending");
  assert.equal(result.requestId, input.requestId);
  assert.equal(result.adminUserId, 1);
  assert.equal(Object.isFrozen(result), true);

  assert.equal(
    result.requestFingerprint,
    fingerprint.createGovernanceFingerprint(input)
  );

  assert.deepEqual(f.events, [
    "connect", "begin", "verify", "insert",
    "commit-attempt", "committed"
  ]);

  assert.equal(f.persisted.size, 1);
});

test("SQL binds exact executive and decision", async () => {
  const f = fixture();
  await f.run();

  assert.equal(f.queries.length, 2);
  assert.match(f.queries[0].text, /FOR UPDATE/i);
  assert.match(f.queries[0].text, /isActive\s*=\s*1/);
  assert.match(f.queries[0].text, /isApproved\s*=\s*1/);

  assert.deepEqual(
    Array.from(f.queries[0].values),
    [1, "executive"]
  );

  assert.deepEqual(
    Array.from(f.queries[1].values),
    [
      input.requestId,
      1,
      input.workflow,
      input.action,
      fingerprint.createGovernanceFingerprint(input),
      null
    ]
  );

  assert.doesNotMatch(
    f.queries[1].text,
    /INSERT IGNORE|ON DUPLICATE KEY/i
  );
});

for (const [name, change, error] of [
  ["invalid request ID",
    { requestId: "invalid" },
    /INVALID_REQUEST_ID/],
  ["missing human confirmation",
    { humanConfirmed: false },
    /HUMAN_CONFIRMATION_REQUIRED/]
]) {
  test(name + " fails before connection", async () => {
    const f = fixture();

    await assert.rejects(
      f.run({ ...input, ...change }), error
    );

    assert.equal(f.events.length, 0);
  });
}

for (const [name, options, error] of [
  ["missing executive configuration",
    { username: " " },
    /EXECUTIVE_IDENTITY_UNAVAILABLE/],
  ["missing executive record",
    { admin: [[], []] },
    /EXECUTIVE_AUTHORITY_REQUIRED/],
  ["wrong executive identity",
    { admin: [[{ id: 2 }], []] },
    /EXECUTIVE_AUTHORITY_REQUIRED/],
  ["ambiguous executive identity",
    { admin: [[{ id: 1 }, { id: 1 }], []] },
    /EXECUTIVE_AUTHORITY_REQUIRED/],
  ["malformed executive readback",
    { admin: null },
    /INVALID_JOURNAL_READBACK/],
  ["noncanonical executive identity",
    { admin: [[{ id: "01" }], []] },
    /EXECUTIVE_AUTHORITY_REQUIRED/],
  ["unconfirmed insertion",
    { insertion: [{ affectedRows: 0 }, []] },
    /UNCONFIRMED_REQUEST_REGISTRATION/],
  ["multiple affected rows",
    { insertion: [{ affectedRows: 2 }, []] },
    /UNCONFIRMED_REQUEST_REGISTRATION/],
  ["insertion failure",
    { insertionFailure: true },
    /INSERT_FAILURE/],
  ["altered evidence",
    { alterEvidence: e => ({ ...e, adminUserId: 2 }) },
    /INVALID_REGISTRATION_EVIDENCE/],
  ["unconfirmed commit",
    { commitFailure: true },
    /COMMIT_UNCONFIRMED/]
]) {
  test(name + " fails closed", async () => {
    const f = fixture(options);

    await assert.rejects(f.run(), error);

    assert.equal(f.persisted.size, 0);
    assert.equal(f.events.includes("rollback"), true);
    assert.equal(f.events.includes("committed"), false);

    assert.equal(
      f.events.filter(e => e === "begin").length,
      1
    );
  });
}

test("canonical decimal executive identity accepted", async () => {
  const f = fixture({
    admin: [[{ id: "1" }], []]
  });

  assert.equal(
    (await f.run()).registrationCommitted,
    true
  );
});

test("duplicate request cannot register twice", async () => {
  const f = fixture();
  await f.run();

  await assert.rejects(f.run(), /ER_DUP_ENTRY/);

  assert.equal(f.persisted.size, 1);
});

test("duplicate request cannot replace decision", async () => {
  const f = fixture();
  await f.run();

  const original =
    f.persisted.get(input.requestId)[4];

  await assert.rejects(
    f.run({ ...input, durationHours: 48 }),
    /ER_DUP_ENTRY/
  );

  assert.equal(
    f.persisted.get(input.requestId)[4],
    original
  );
});

test("pre-aborted registration never connects", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(
    f.run(input, controller.signal)
  );

  assert.equal(f.events.length, 0);
});

for (const stage of ["afterSelect", "afterInsert"]) {
  test("cancellation at " + stage + " rolls back", async () => {
    const controller = new AbortController();

    const f = fixture({
      [stage]() {
        controller.abort();
      }
    });

    await assert.rejects(
      f.run(input, controller.signal)
    );

    assert.equal(f.persisted.size, 0);
    assert.equal(f.events.includes("rollback"), true);
    assert.equal(f.events.includes("commit-attempt"), false);
  });
}

test("connection failure does not begin transaction", async () => {
  const f = fixture({ connectionFailure: true });

  await assert.rejects(
    f.run(), /CONNECTION_FAILURE/
  );

  assert.equal(f.events.includes("begin"), false);
});

test("lost commit response preserves pending record", async () => {
  const f = fixture({ lostResponse: true });

  await assert.rejects(
    f.run(), /COMMIT_RESPONSE_LOST/
  );

  assert.equal(f.persisted.size, 1);
  assert.equal(f.events.includes("committed"), true);
  assert.equal(f.events.includes("rollback"), false);
});

test("cancellation after commit returns no evidence", async () => {
  const controller = new AbortController();

  const f = fixture({
    afterCommit() {
      controller.abort();
    }
  });

  await assert.rejects(
    f.run(input, controller.signal)
  );

  assert.equal(f.persisted.size, 1);
  assert.equal(f.events.includes("committed"), true);
});

test("caller mutation cannot alter captured decision", async () => {
  const request = { ...input };

  const f = fixture({
    afterSelect() {
      request.durationHours = 720;
      request.rationale = "Changed after initial review.";
    }
  });

  const result = await f.run(request);

  assert.equal(
    result.requestFingerprint,
    fingerprint.createGovernanceFingerprint(input)
  );
});


// Registration adversarial ownership tests.

const unconfirmedRegistration = {
  message: "UNCONFIRMED_REGISTRATION_OUTCOME"
};

for (const boundary of ["Transaction", "Adapter"]) {
  for (const mode of ["sequential", "concurrent"]) {
    for (const swallow of [false, true]) {
      test(
        `registration invocation: ${boundary} ${mode} swallowed=${swallow}`,
        async () => {
          const f = fixture({
            ["duplicate" + boundary]: mode,
            swallowDuplicate: swallow
          });

          await assert.rejects(
            f.run(),
            unconfirmedRegistration
          );

          for (const event of [
            "connect",
            "begin",
            "verify",
            "insert",
            "duplicate-denied"
          ]) {
            assert.equal(
              f.events.filter(e => e === event).length,
              1,
              event
            );
          }

          assert.equal(f.queries.length, 2);

          const rolledBack =
            mode === "concurrent" ||
            (boundary === "Transaction" && !swallow);

          assert.equal(
            f.events.includes("rollback"),
            rolledBack
          );

          assert.equal(
            f.events.includes("committed"),
            !rolledBack
          );

          assert.equal(
            f.persisted.size,
            rolledBack ? 0 : 1
          );
        }
      );
    }
  }
}

for (const boundary of [
  "alterTransactionEvidence",
  "alterAdapterEvidence"
]) {
  for (const [name, alter] of [
    ["null", () => null],
    ["undefined", () => undefined],
    ["empty", () => ({})],
    ["clone", e => ({ ...e })],
    ["frozen clone", e => Object.freeze({ ...e })],
    ["request", e => ({
      ...e, requestId: "substituted"
    })],
    ["administrator", e => ({
      ...e, adminUserId: 2
    })],
    ["fingerprint", e => ({
      ...e, requestFingerprint: "0".repeat(64)
    })],
    ["status", e => ({
      ...e, status: "committed"
    })],
    ["execution permission", e => ({
      ...e, executionEnabled: true
    })],
    ["fabricated commit marker", e => ({
      ...e, registrationCommitted: true
    })]
  ]) {
    test(
      `registration provenance: ${boundary} ${name}`,
      async () => {
        const f = fixture({
          [boundary]: alter
        });

        await assert.rejects(
          f.run(),
          unconfirmedRegistration
        );

        assert.equal(f.queries.length, 2);
        assert.equal(f.persisted.size, 1);
        assert.equal(
          f.events.includes("committed"), true
        );
        assert.equal(
          f.events.includes("rollback"), false
        );
      }
    );
  }
}

for (const boundary of [
  "skipTransaction",
  "skipTransactionCallback"
]) {
  test(
    `registration provenance: fabricated ${boundary}`,
    async () => {
      const previous = await fixture().run();

      const f = fixture({
        [boundary]: true,
        fabricatedEvidence: previous
      });

      await assert.rejects(
        f.run(),
        unconfirmedRegistration
      );

      assert.equal(f.queries.length, 0);
      assert.equal(f.persisted.size, 0);
      assert.equal(
        f.events.includes("committed"), false
      );
    }
  );
}

test(
  "registration provenance: previous invocation receipt",
  async () => {
    const previous = await fixture().run();

    const f = fixture({
      alterAdapterEvidence: () => previous
    });

    await assert.rejects(
      f.run(),
      unconfirmedRegistration
    );

    assert.equal(f.queries.length, 2);
    assert.equal(f.persisted.size, 1);
  }
);

test(
  "registration provenance: exact immutable evidence",
  async () => {
    let captured;

    const f = fixture({
      alterTransactionEvidence(evidence) {
        captured = evidence;
        assert.ok(Object.isFrozen(evidence));
        return evidence;
      },

      alterAdapterEvidence(evidence) {
        assert.equal(evidence, captured);

        assert.equal(
          Reflect.set(
            evidence, "executionEnabled", true
          ),
          false
        );

        assert.equal(
          Reflect.set(
            evidence, "registrationCommitted", true
          ),
          false
        );

        return evidence;
      }
    });

    const result = await f.run();

    assert.equal(result.registrationCommitted, true);
    assert.equal(result.status, "pending");
    assert.ok(Object.isFrozen(result));
    assert.equal(f.persisted.size, 1);

    for (const field of [
      "executionEnabled",
      "governanceCommitted",
      "authorized",
      "auditVerified",
      "resultingAuthorityGeneration"
    ]) {
      assert.equal(
        Object.hasOwn(result, field), false
      );
    }
  }
);
