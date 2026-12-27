const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const filename =
  "src/lib/executive-agent/skipper-legacy-campaign-origin-guard.ts";

function sql(strings, ...values) {
  let text = strings[0];
  const parameters = [];

  for (let index = 0; index < values.length; index++) {
    const value = values[index];

    if (
      value &&
      typeof value === "object" &&
      typeof value.text === "string" &&
      Array.isArray(value.values)
    ) {
      text += value.text;
      parameters.push(...value.values);
    } else {
      text += "?";
      parameters.push(value);
    }

    text += strings[index + 1];
  }

  return { text, values: parameters };
}

const originFilename =
  "src/lib/executive-agent/skipper-legacy-incoming-reply-origin.ts";

const originModule = { exports: {} };

const originCompiled = ts.transpileModule(
  fs.readFileSync(originFilename, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

vm.runInNewContext(originCompiled, {
  module: originModule,
  exports: originModule.exports,

  require(name) {
    if (name === "server-only") return {};
    if (name === "drizzle-orm") return { sql };

    throw new Error("Unexpected dependency: " + name);
  },
}, { filename: originFilename });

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
    if (name === "drizzle-orm") return { sql };

    if (
      name === "./skipper-legacy-incoming-reply-origin"
    ) {
      return originModule.exports;
    }


    throw new Error("Unexpected dependency: " + name);
  },
}, { filename });

const {
  inspectSkipperLegacyCampaignOrigin: inspect,
} = moduleObject.exports;

const THREAD = "ProviderThread123";

function harness(options = {}) {
  const controller = new AbortController();
  const queries = [];

  const transaction = {
    async execute(query) {
      queries.push(query);

      const number = queries.length;

      if (options.abortAt === number) {
        controller.abort();
      }

      if (options.errorAt === number) {
        throw new Error("DATABASE_UNAVAILABLE");
      }

      const key = number === 1
        ? "attempts"
        : "notifications";

      if (
        Object.prototype.hasOwnProperty.call(
          options, key
        )
      ) {
        return options[key];
      }

      return [[], []];
    },
  };

  return {
    controller,
    queries,

    run(thread = THREAD) {
      return inspect(
        transaction,
        thread,
        controller.signal
      );
    },
  };
}

test("empty historical lookups exclude known campaign origin",
  async () => {
    const h = harness();
    const result = await h.run();

    assert.equal(
      result.disposition,
      "no_campaign_origin_found"
    );

    assert.equal(result.providerThreadId, THREAD);
    assert.equal(result.checkedInTransaction, true);
    assert.equal(h.queries.length, 2);
  }
);

test("campaign attempt blocks legacy origin",
  async () => {
    const h = harness({
      attempts: [[{
        reservationId: "campaign-reservation",
      }], []],
    });

    const result = await h.run();

    assert.equal(
      result.disposition,
      "campaign_or_ambiguous"
    );

    assert.equal(h.queries.length, 1);
  }
);

test("campaign notification blocks legacy origin",
  async () => {
    const h = harness({
      notifications: [[{
        id: "campaign-notification",
      }], []],
    });

    const result = await h.run();

    assert.equal(
      result.disposition,
      "campaign_or_ambiguous"
    );

    assert.equal(h.queries.length, 2);
  }
);

test("ambiguous attempt row blocks legacy origin",
  async () => {
    const h = harness({
      attempts: [[null], []],
    });

    const result = await h.run();

    assert.equal(
      result.disposition,
      "campaign_or_ambiguous"
    );

    assert.equal(h.queries.length, 1);
  }
);

test("ambiguous notification row blocks legacy origin",
  async () => {
    const h = harness({
      notifications: [[{}], []],
    });

    const result = await h.run();

    assert.equal(
      result.disposition,
      "campaign_or_ambiguous"
    );

    assert.equal(h.queries.length, 2);
  }
);

test("origin evidence is immutable",
  async () => {
    const result = await harness().run();

    assert.ok(Object.isFrozen(result));
  }
);

test("negative origin evidence grants no downstream authority",
  async () => {
    const result = await harness().run();

    for (const field of [
      "commitConfirmed",
      "ownershipAuthorized",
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

test("blocked origin evidence grants no downstream authority",
  async () => {
    const result = await harness({
      attempts: [[{}], []],
    }).run();

    for (const field of [
      "commitConfirmed",
      "ownershipAuthorized",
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

test("attempt lookup uses exact provider thread identity",
  async () => {
    const h = harness();

    await h.run();

    const query = h.queries[0];

    assert.match(
      query.text,
      /FROM skipper_campaign_transmission_attempts/
    );

    assert.match(
      query.text,
      /WHERE BINARY providerThreadId\s*=\s*BINARY \?/
    );

    assert.deepEqual(query.values, [THREAD]);
  }
);

test("notification lookup uses exact provider thread identity",
  async () => {
    const h = harness();

    await h.run();

    const query = h.queries[1];

    assert.match(
      query.text,
      /FROM email_notifications/
    );

    assert.match(
      query.text,
      /emailType = 'SKIPPER_OUTREACH'/
    );

    assert.ok(
      query.text.includes("'$.gmailThreadId'")
    );

    assert.match(
      query.text,
      /= BINARY \?/
    );

    assert.deepEqual(query.values, [THREAD]);
  }
);

test("both lookups request bounded transactional locking",
  async () => {
    const h = harness();

    await h.run();

    for (const query of h.queries) {
      assert.match(
        query.text,
        /LIMIT 1\s+FOR UPDATE/
      );
    }
  }
);

test("origin exclusion does not depend on campaign lifecycle",
  async () => {
    const h = harness();

    await h.run();

    for (const query of h.queries) {
      assert.doesNotMatch(
        query.text,
        /expiresAt|revokedAt|suspendedAt|authorizedAt/
      );
    }
  }
);

test("origin lookup performs no storage mutation",
  async () => {
    const h = harness();

    await h.run();

    for (const query of h.queries) {
      assert.doesNotMatch(
        query.text,
        /\b(INSERT|DELETE|ALTER|REPLACE|TRUNCATE)\b/i
      );

      assert.doesNotMatch(
        query.text,
        /\bUPDATE\s+skipper_/i
      );
    }
  }
);

test("notification predicate requires recognized legacy modes",
  async () => {
    const h = harness();

    await h.run();

    const query = h.queries[1].text;

    for (const mode of [
      "standing_registration",
      "individual_approval",
      "standing_incoming_reply",
    ]) {
      assert.ok(query.includes("'" + mode + "'"));
    }

    assert.match(query, /COALESCE\(/);
    assert.match(query, /AND NOT \(/);
  }
);

test("notification predicate excludes campaign metadata",
  async () => {
    const h = harness();

    await h.run();

    const query = h.queries[1].text;

    for (const field of [
      "campaignRequestId",
      "authorityGeneration",
      "campaignRunId",
      "campaignMetadataVersion",
      "transmissionAttemptId",
    ]) {
      assert.ok(query.includes("'$." + field + "'"));
    }

    assert.match(query, /JSON_CONTAINS_PATH\(/);
    assert.match(query, /\) = 0/);
    assert.match(query, /JSON_VALID\(metadata\)/);
  }
);

for (const [label, value] of [
  ["null", null],
  ["numeric", 123],
  ["object", {}],
  ["array", []],
  ["empty", ""],
  ["whitespace", " "],
  ["embedded whitespace", "thread id"],
  ["oversized", "a".repeat(192)],
  ["slash", "thread/id"],
  ["newline", "thread\nid"],
  ["null byte", "thread\x00id"],
]) {
  test(`reject ${label} thread before database access`,
    async () => {
      const h = harness();

      await assert.rejects(
        h.run(value),
        /INVALID_LEGACY_CAMPAIGN_ORIGIN/
      );

      assert.equal(h.queries.length, 0);
    }
  );
}

test("maximum permitted provider thread length is accepted",
  async () => {
    const h = harness();
    const thread = "a".repeat(191);

    const result = await h.run(thread);

    assert.equal(result.providerThreadId, thread);
    assert.deepEqual(h.queries[0].values, [thread]);
    assert.deepEqual(h.queries[1].values, [thread]);
  }
);

test("provider identity preserves case and permitted punctuation",
  async () => {
    const h = harness();
    const thread = "Provider_Thread-ABC123";

    const result = await h.run(thread);

    assert.equal(result.providerThreadId, thread);
    assert.deepEqual(h.queries[0].values, [thread]);
  }
);

const malformedResults = [
  ["undefined", undefined],
  ["null", null],
  ["scalar", 1],
  ["object", {}],
  ["missing rows", []],
  ["null rows", [null, []]],
  ["object rows", [{}, []]],
  ["mutation result", [{ affectedRows: 0 }, []]],
  ["multiple rows", [[{}, {}], []]],
];

for (const [label, value] of malformedResults) {
  test(`reject malformed attempt outcome: ${label}`,
    async () => {
      const h = harness({
        attempts: value,
      });

      await assert.rejects(
        h.run(),
        /LEGACY_CAMPAIGN_ORIGIN_UNCONFIRMED/
      );

      assert.equal(h.queries.length, 1);
    }
  );

  test(`reject malformed notification outcome: ${label}`,
    async () => {
      const h = harness({
        notifications: value,
      });

      await assert.rejects(
        h.run(),
        /LEGACY_CAMPAIGN_ORIGIN_UNCONFIRMED/
      );

      assert.equal(h.queries.length, 2);
    }
  );
}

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

test("cancellation during attempt lookup prevents second lookup",
  async () => {
    const h = harness({ abortAt: 1 });

    await assert.rejects(
      h.run(),
      { name: "AbortError" }
    );

    assert.equal(h.queries.length, 1);
  }
);

test("cancellation during notification lookup prevents evidence",
  async () => {
    const h = harness({ abortAt: 2 });

    await assert.rejects(
      h.run(),
      { name: "AbortError" }
    );

    assert.equal(h.queries.length, 2);
  }
);

test("attempt lookup failure propagates without retry",
  async () => {
    const h = harness({ errorAt: 1 });

    await assert.rejects(
      h.run(),
      /DATABASE_UNAVAILABLE/
    );

    assert.equal(h.queries.length, 1);
  }
);

test("notification lookup failure propagates without retry",
  async () => {
    const h = harness({ errorAt: 2 });

    await assert.rejects(
      h.run(),
      /DATABASE_UNAVAILABLE/
    );

    assert.equal(h.queries.length, 2);
  }
);
