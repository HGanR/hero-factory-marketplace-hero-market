const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const DIR = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const FLAG =
  "SKIPPER_CAMPAIGN_REPLY_OWNERSHIP_ENABLED";

function harness(options = {}) {
  const env = {
    [FLAG]: "true",
    ...options.env,
  };

  const cache = new Map();
  const calls = [];
  const controller = new AbortController();

  function load(name) {
    if (cache.has(name)) {
      return cache.get(name).exports;
    }

    const allowed = [
      "skipper-campaign-reply-ownership",
      "skipper-incoming-message-ownership",
      "skipper-campaign-historical-ownership",
    ];

    if (!allowed.includes(name)) {
      throw new Error(
        "UNEXPECTED_MODULE: " + name
      );
    }

    const source = fs.readFileSync(
      path.join(DIR, name + ".ts"),
      "utf8"
    );

    const compiled = ts.transpileModule(
      source,
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
        },
      }
    ).outputText;

    const mod = { exports: {} };
    cache.set(name, mod);

    function restrictedRequire(id) {
      if (id === "server-only") return {};

      if (id === "node:crypto") {
        return require(id);
      }

      if (id === "drizzle-orm") {
        return {
          sql(strings, ...values) {
            return {
              text: strings.join("?"),
              values,
            };
          },
        };
      }

      if (id.startsWith("./")) {
        return load(id.slice(2));
      }

      throw new Error(
        "UNEXPECTED_DEPENDENCY: " + id
      );
    }

    new Function(
      "require",
      "module",
      "exports",
      "process",
      compiled
    )(
      restrictedRequire,
      mod,
      mod.exports,
      { env }
    );

    return mod.exports;
  }

  const shared = load(
    "skipper-incoming-message-ownership"
  );

  const mailboxKey = "a".repeat(64);
  const providerMessageId = "message-123";

  const ownership = Object.freeze({
    mailboxKey,
    agentId: "skipper",
    providerMessageId,
    providerThreadId: "thread-123",
    ownerKind: "campaign",
    ownerRecordId:
      shared.deriveSkipperCampaignIncomingId(
        mailboxKey,
        providerMessageId
      ),
    campaignRequestId:
      "22222222-2222-4222-8222-222222222222",
  });

  const row = {
    ...ownership,
    ownershipVersion: 1,
  };

  const transaction = {
    async execute(query) {
      const index = calls.length;
      calls.push(query);

      if (options.onQuery) {
        options.onQuery({
          index,
          env,
          controller,
        });
      }

      if (options.failAt === index) {
        throw new Error("DATABASE_FAILURE");
      }

      if (index === 0) {
        return options.firstResult
          ? options.firstResult(row)
          : [[row], []];
      }

      if (index === 1) {
        return options.historicalResult
          ? options.historicalResult()
          : [[], []];
      }

      throw new Error("UNEXPECTED_QUERY");
    },
  };

  const api = load(
    "skipper-campaign-reply-ownership"
  );

  return {
    ownership,
    calls,
    controller,

    run(input = ownership) {
      return api
        .inspectLockedSkipperCampaignReplyOwnership(
          transaction,
          input,
          controller.signal
        );
    },
  };
}

test("disabled feature performs no database query", async () => {
  for (const value of [
    undefined, "", "false", "TRUE", "1",
  ]) {
    const h = harness({
      env: { [FLAG]: value },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_OWNERSHIP_DISABLED/
    );

    assert.equal(h.calls.length, 0);
  }
});

test("invalid ownership input performs no query", async () => {
  const h = harness();

  for (const input of [
    null,
    {},
    { ...h.ownership, ownerKind: "legacy" },
    { ...h.ownership, ownerRecordId: "invalid" },
    { ...h.ownership, campaignRequestId: null },
    { ...h.ownership, providerMessageId: "invalid id" },
    { ...h.ownership, extra: true },
  ]) {
    await assert.rejects(
      h.run(input),
      /CAMPAIGN_REPLY_OWNERSHIP_INVALID/
    );
  }

  assert.equal(h.calls.length, 0);
});

test("valid legacy ownership cannot enter campaign replies", async () => {
  const h = harness();

  const legacy = {
    ...h.ownership,
    ownerKind: "legacy",
    campaignRequestId: null,
    ownerRecordId: require("node:crypto")
      .createHash("sha256")
      .update(JSON.stringify([
        h.ownership.agentId,
        h.ownership.providerMessageId,
      ]))
      .digest("hex"),
  };

  await assert.rejects(
    h.run(legacy),
    /CAMPAIGN_REPLY_OWNERSHIP_INVALID/
  );

  assert.equal(h.calls.length, 0);
});

test("missing duplicate or malformed ownership is denied", async () => {
  for (const firstResult of [
    () => [[], []],
    row => [[row, row], []],
    () => null,
    () => [null, []],
    () => [[null], []],
    () => [[[]], []],
  ]) {
    const h = harness({ firstResult });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_OWNERSHIP_UNCONFIRMED/
    );

    assert.equal(h.calls.length, 1);
  }
});

for (const [field, value] of [
  ["mailboxKey", "b".repeat(64)],
  ["agentId", "another-agent"],
  ["providerMessageId", "another-message"],
  ["providerThreadId", "another-thread"],
  ["ownerKind", "legacy"],
  ["ownerRecordId", "c".repeat(64)],
  ["campaignRequestId",
    "33333333-3333-4333-8333-333333333333"],
  ["ownershipVersion", 2],
  ["ownershipVersion", true],
  ["ownershipVersion", "01"],
]) {
  test("conflicting ownership: " + field + "/" + value, async () => {
    const h = harness({
      firstResult(row) {
        return [[{
          ...row,
          [field]: value,
        }], []];
      },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_OWNERSHIP_CONFLICT/
    );

    assert.equal(h.calls.length, 1);
  });
}

test("inherited ownership fields are rejected", async () => {
  const h = harness({
    firstResult(row) {
      return [[Object.create(row)], []];
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_OWNERSHIP_CONFLICT/
  );
});

test("ownership accessor is rejected without invocation", async () => {
  let invoked = false;

  const h = harness({
    firstResult(row) {
      Object.defineProperty(row, "agentId", {
        get() {
          invoked = true;
          return "skipper";
        },
      });

      return [[row], []];
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_OWNERSHIP_CONFLICT/
  );

  assert.equal(invoked, false);
});

test("historical legacy conflict blocks reply ownership", async () => {
  const h = harness({
    historicalResult() {
      return [[{ id: "legacy-record" }], []];
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_HISTORICAL_LEGACY_CONFLICT/
  );

  assert.equal(h.calls.length, 2);
});

test("malformed historical evidence fails closed", async () => {
  const h = harness({
    historicalResult() {
      return null;
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_HISTORICAL_OWNERSHIP_UNCONFIRMED/
  );
});

for (const index of [0, 1]) {
  test("database failure is never retried: " + index, async () => {
    const h = harness({ failAt: index });

    await assert.rejects(
      h.run(),
      /DATABASE_FAILURE/
    );

    assert.equal(h.calls.length, index + 1);
  });

  test("feature revocation after query: " + index, async () => {
    const h = harness({
      onQuery(context) {
        if (context.index === index) {
          context.env[FLAG] = "false";
        }
      },
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_REPLY_OWNERSHIP_DISABLED/
    );

    assert.equal(h.calls.length, index + 1);
  });

  test("cancellation after query: " + index, async () => {
    const h = harness({
      onQuery(context) {
        if (context.index === index) {
          context.controller.abort();
        }
      },
    });

    await assert.rejects(
      h.run(),
      { name: "AbortError" }
    );

    assert.equal(h.calls.length, index + 1);
  });
}

test("pre-cancelled execution performs no query", async () => {
  const h = harness();
  h.controller.abort();

  await assert.rejects(
    h.run(),
    { name: "AbortError" }
  );

  assert.equal(h.calls.length, 0);
});

for (const version of [1, "1"]) {
  test("verified ownership remains restricted: " + typeof version, async () => {
    const h = harness({
      firstResult(row) {
        return [[{
          ...row,
          ownershipVersion: version,
        }], []];
      },
    });

    const result = await h.run();

    assert.equal(Object.isFrozen(result), true);
    assert.equal(
      Object.isFrozen(result.ownership),
      true
    );

    assert.deepEqual(
      result.ownership,
      h.ownership
    );

    assert.equal(
      result.existingOwnershipVerified,
      true
    );

    assert.equal(
      result.historicalLegacyConflictExcluded,
      true
    );

    assert.equal(
      result.checkedInTransaction,
      true
    );

    for (const field of [
      "recipientVerified",
      "queueClaimAuthorized",
      "decryptionAuthorized",
      "draftAuthorized",
      "replyAuthorized",
      "notificationAuthorized",
      "transmissionAuthorized",
      "ownershipReleaseAllowed",
      "automaticRetryAllowed",
      "commitConfirmed",
    ]) {
      assert.equal(result[field], false, field);
    }

    assert.equal(h.calls.length, 2);

    assert.match(
      h.calls[0].text,
      /FROM skipper_incoming_message_ownership/
    );

    assert.match(
      h.calls[1].text,
      /FROM skipper_incoming_correspondence/
    );

    assert.deepEqual(
      h.calls[0].values,
      [
        h.ownership.mailboxKey,
        h.ownership.providerMessageId,
        h.ownership.agentId,
        h.ownership.providerMessageId,
        h.ownership.ownerKind,
        h.ownership.ownerRecordId,
      ]
    );

    assert.deepEqual(
      h.calls[1].values,
      [h.ownership.providerMessageId]
    );

    for (const query of h.calls) {
      assert.match(query.text, /^\s*SELECT\b/i);
      assert.match(query.text, /LIMIT 2/);
      assert.match(query.text, /FOR UPDATE/);
      assert.doesNotMatch(
        query.text,
        /\b(INSERT|DELETE|REPLACE)\b/i
      );
    }
  });
}
