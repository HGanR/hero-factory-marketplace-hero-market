const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const crypto = require("node:crypto");

const DIR = "src/lib/executive-agent";

function sql(strings, ...values) {
  return {
    text: strings.join("?"),
    values,
  };
}

function load(name, dependencies = {}) {
  const filename = `${DIR}/${name}.ts`;

  const compiled = ts.transpileModule(
    fs.readFileSync(filename, "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }
  ).outputText;

  const moduleObject = { exports: {} };

  vm.runInNewContext(compiled, {
    module: moduleObject,
    exports: moduleObject.exports,

    require(name) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return crypto;
      if (name === "drizzle-orm") return { sql };

      if (
        Object.prototype.hasOwnProperty.call(
          dependencies, name
        )
      ) {
        return dependencies[name];
      }

      throw new Error("Unexpected dependency: " + name);
    },
  }, { filename });

  return moduleObject.exports;
}

const ownershipModule = load(
  "skipper-incoming-message-ownership"
);

const {
  assertSkipperCampaignHistoricalOwnership: inspect,
} = load(
  "skipper-campaign-historical-ownership",
  {
    "./skipper-incoming-message-ownership":
      ownershipModule,
  }
);

const MAILBOX = "a".repeat(64);
const MESSAGE = "ProviderMessage123";
const THREAD = "ProviderThread456";

const REQUEST =
  "11111111-2222-4333-8444-555555555555";

const RECORD = crypto.createHash("sha256")
  .update(JSON.stringify([
    "skipper-campaign-incoming-v1",
    MAILBOX,
    MESSAGE,
  ]))
  .digest("hex");

function owner(overrides = {}) {
  return {
    mailboxKey: MAILBOX,
    agentId: "skipper-agent",
    providerMessageId: MESSAGE,
    providerThreadId: THREAD,
    ownerKind: "campaign",
    ownerRecordId: RECORD,
    campaignRequestId: REQUEST,
    ...overrides,
  };
}

function harness(options = {}) {
  const controller = new AbortController();
  const queries = [];

  const transaction = {
    async execute(query) {
      queries.push(query);

      if (options.abortDuringQuery) {
        controller.abort();
      }

      if (options.error) {
        throw options.error;
      }

      if (
        Object.prototype.hasOwnProperty.call(
          options, "result"
        )
      ) {
        return options.result;
      }

      return [[], []];
    },
  };

  return {
    controller,
    queries,

    run(input = owner()) {
      return inspect(
        transaction,
        input,
        controller.signal
      );
    },
  };
}

test("empty historical lookup confirms conflict exclusion",
  async () => {
    const h = harness();
    const result = await h.run();

    assert.ok(result);
    assert.equal(
      result.historicalLegacyConflictExcluded,
      true
    );

    assert.equal(result.checkedInTransaction, true);
    assert.equal(h.queries.length, 1);
  }
);

test("historical evidence and ownership are frozen",
  async () => {
    const result = await harness().run();

    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.ownership));

    assert.equal(
      result.ownership.ownerRecordId,
      RECORD
    );
  }
);

test("historical evidence grants no downstream authority",
  async () => {
    const result = await harness().run();

    for (const field of [
      "commitConfirmed",
      "persistenceAuthorized",
      "replyAuthorized",
      "notificationAuthorized",
      "transmissionAuthorized",
      "ownershipReleaseAllowed",
    ]) {
      assert.equal(result[field], false, field);
    }
  }
);

test("lookup uses exact provider identity across all agents",
  async () => {
    const h = harness();

    await h.run();

    const query = h.queries[0];

    assert.match(
      query.text,
      /FROM skipper_incoming_correspondence/
    );

    assert.match(
      query.text,
      /WHERE BINARY gmailMessageId\s*=\s*BINARY \?/
    );

    assert.deepEqual(query.values, [MESSAGE]);

    assert.doesNotMatch(
      query.text,
      /agentId\s*=/
    );

    assert.doesNotMatch(
      query.text,
      /mailboxKey\s*=/
    );
  }
);

test("lookup requests bounded transactional row locking",
  async () => {
    const h = harness();

    await h.run();

    assert.match(
      h.queries[0].text,
      /LIMIT 2\s+FOR UPDATE/
    );
  }
);

test("historical guard performs no storage mutation",
  async () => {
    const h = harness();

    await h.run();

    assert.equal(h.queries.length, 1);

    assert.doesNotMatch(
      h.queries[0].text,
      /\b(INSERT|DELETE|ALTER|REPLACE|TRUNCATE)\b/i
    );

    assert.doesNotMatch(
      h.queries[0].text,
      /\bUPDATE\s+skipper_/i
    );
  }
);

for (const [label, rows] of [
  ["same-agent historical record", [
    { id: "legacy-record", agentId: "skipper-agent" },
  ]],
  ["different-agent historical record", [
    { id: "legacy-record", agentId: "other-agent" },
  ]],
  ["multiple historical records", [
    { id: "legacy-one" },
    { id: "legacy-two" },
  ]],
  ["malformed historical row", [null]],
  ["empty historical row", [{}]],
  ["unexpected scalar row", ["legacy-record"]],
]) {
  test(`reject ${label}`, async () => {
    const h = harness({
      result: [rows, []],
    });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_HISTORICAL_LEGACY_CONFLICT/
    );

    assert.equal(h.queries.length, 1);
  });
}

for (const [label, result] of [
  ["undefined outcome", undefined],
  ["null outcome", null],
  ["scalar outcome", 1],
  ["object outcome", {}],
  ["missing rows", []],
  ["null rows", [null, []]],
  ["object rows", [{}, []]],
  ["affected rows instead of selection", [
    { affectedRows: 0 }, [],
  ]],
]) {
  test(`reject ${label}`, async () => {
    const h = harness({ result });

    await assert.rejects(
      h.run(),
      /CAMPAIGN_HISTORICAL_OWNERSHIP_UNCONFIRMED/
    );

    assert.equal(h.queries.length, 1);
  });
}

for (const [label, overrides] of [
  ["invalid mailbox", {
    mailboxKey: "invalid",
  }],
  ["invalid agent", {
    agentId: "invalid agent",
  }],
  ["invalid message identity", {
    providerMessageId: "message with spaces",
  }],
  ["invalid thread identity", {
    providerThreadId: "",
  }],
  ["substituted record identity", {
    ownerRecordId: "b".repeat(64),
  }],
  ["missing campaign request", {
    campaignRequestId: null,
  }],
  ["invalid campaign request", {
    campaignRequestId: "invalid",
  }],
  ["unknown owner kind", {
    ownerKind: "unknown",
  }],
  ["unexpected property", {
    persistenceAuthorized: true,
  }],
]) {
  test(`reject ${label} before database access`,
    async () => {
      const h = harness();

      await assert.rejects(
        h.run(owner(overrides)),
        /INVALID_CAMPAIGN_HISTORICAL_OWNERSHIP/
      );

      assert.equal(h.queries.length, 0);
    }
  );
}

test("valid legacy ownership cannot enter campaign guard",
  async () => {
    const h = harness();

    const legacyId = crypto.createHash("sha256")
      .update(JSON.stringify([
        "skipper-agent",
        MESSAGE,
      ]))
      .digest("hex");

    await assert.rejects(
      h.run(owner({
        ownerKind: "legacy",
        ownerRecordId: legacyId,
        campaignRequestId: null,
      })),
      /INVALID_CAMPAIGN_HISTORICAL_OWNERSHIP/
    );

    assert.equal(h.queries.length, 0);
  }
);

test("ownership accessor is rejected without evaluation",
  async () => {
    const h = harness();
    const input = owner();

    let invoked = false;

    Object.defineProperty(input, "providerMessageId", {
      enumerable: true,

      get() {
        invoked = true;
        return MESSAGE;
      },
    });

    await assert.rejects(
      h.run(input),
      /INVALID_CAMPAIGN_HISTORICAL_OWNERSHIP/
    );

    assert.equal(invoked, false);
    assert.equal(h.queries.length, 0);
  }
);

test("preexisting cancellation prevents database access",
  async () => {
    const h = harness();

    h.controller.abort();

    await assert.rejects(
      h.run(),
      { name: "AbortError" }
    );

    assert.equal(h.queries.length, 0);
  }
);

test("cancellation during lookup prevents evidence return",
  async () => {
    const h = harness({
      abortDuringQuery: true,
    });

    await assert.rejects(
      h.run(),
      { name: "AbortError" }
    );

    assert.equal(h.queries.length, 1);
  }
);

test("database failure propagates without retry",
  async () => {
    const h = harness({
      error: new Error("DATABASE_UNAVAILABLE"),
    });

    await assert.rejects(
      h.run(),
      /DATABASE_UNAVAILABLE/
    );

    assert.equal(h.queries.length, 1);
  }
);

test("input mutation cannot change normalized ownership",
  async () => {
    const h = harness();
    const input = owner();

    const pending = h.run(input);

    input.providerMessageId = "SubstitutedMessage";
    input.campaignRequestId = null;

    const result = await pending;

    assert.equal(
      result.ownership.providerMessageId,
      MESSAGE
    );

    assert.equal(
      result.ownership.campaignRequestId,
      REQUEST
    );

    assert.deepEqual(
      h.queries[0].values,
      [MESSAGE]
    );
  }
);
