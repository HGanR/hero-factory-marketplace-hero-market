const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");

const source = fs.readFileSync(
  "src/lib/executive-agent/skipper-conversation-dispatch.ts",
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS
  }
}).outputText;

const exportsObject = {};

vm.runInNewContext(compiled, {
  exports: exportsObject,
  require(name) {
    throw new Error("Unexpected dependency: " + name);
  }
});

const dispatch =
  exportsObject.dispatchSkipperConversationCommand;

const command = Object.freeze({
  kind: "grant",
  audience: "pending_accounts",
  durationHours: 72,
  replies: true,
  notify: true
});

const generation =
  "11111111-1111-4111-8111-111111111111";

const receipt = Object.freeze({
  requestId: "22222222-2222-4222-8222-222222222222",
  auditId: "33333333-3333-4333-8333-333333333333",
  expiresAfter: 1800259200
});

function fixture(options = {}) {
  const decisions = [];
  let statusReads = 0;

  const deps = {
    liveGovernance: true,
    campaignGovernanceConfigured: true,
    registrationDeliveryConfigured: false,

    async readStatus() {
      statusReads++;

      if (options.statusFailure) {
        throw new Error("Status unavailable");
      }

      return {
        authorizations: options.authorizations ?? [{
          workflow: "registration_outreach",
          status: "not_authorized",
          executiveOwnershipConfirmed: true,
          authorization: null
        }],
        executionFlags: {
          automaticCorrespondence: false,
          autonomousCorrespondence: false,
          emailVerification: false,
          scheduler: false,
          outreachSend: false
        }
      };
    },

    async readCounts() {
      if (options.countFailure) {
        throw new Error("Counts unavailable");
      }

      return {
        pending: 20,
        total: 35,
        today: 0,
        approved: 15,
        verifiedEligible: 12,
        queuedEligible: 0,
        contacted: 0,
        matchedResponses: 0
      };
    },

    async commit(decision) {
      decisions.push(decision);

      if (options.commitFailure) {
        throw Object.assign(
          new Error("Unconfirmed"),
          { requestId: receipt.requestId }
        );
      }

      return receipt;
    },

    ...options.deps
  };

  return {
    decisions,
    get statusReads() { return statusReads; },
    run(input = command, dryRun = false) {
      return dispatch(input, deps, dryRun);
    }
  };
}

test("complete 72-hour pending campaign scope reaches governance", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.status, "committed");
  assert.equal(f.decisions.length, 1);

  const decision = f.decisions[0];

  assert.equal(decision.workflow, "registration_outreach");
  assert.equal(decision.action, "grant");
  assert.equal(decision.expectedAuthorityGeneration, null);
  assert.equal(decision.durationHours, 72);

  assert.equal(decision.campaignScope.audience, "pending_accounts");
  assert.equal(decision.campaignScope.durationHours, 72);
  assert.equal(decision.campaignScope.replies, true);
  assert.equal(decision.campaignScope.notify, true);
  assert.equal(Object.isFrozen(decision.campaignScope), true);

  assert.equal(result.receipts[0], receipt);
  assert.match(result.answer, /Pending accounts: 20/);
  assert.match(result.answer, /Autonomous replies: authorized/);
  assert.match(result.answer, /Executive notifications: authorized/);
  assert.match(result.answer, /No email delivery/);
});

test("dry-run never registers campaign authority", async () => {
  const f = fixture();
  const result = await f.run(command, true);

  assert.equal(result.status, "preview");
  assert.equal(f.decisions.length, 0);
  assert.equal(f.statusReads, 0);
});

test("non-live environment cannot register campaign", async () => {
  const f = fixture({
    deps: { liveGovernance: false }
  });

  const result = await f.run();

  assert.equal(result.status, "preview");
  assert.equal(f.decisions.length, 0);
});

test("disabled campaign governance denies complete grant", async () => {
  const f = fixture({
    deps: { campaignGovernanceConfigured: false }
  });

  const result = await f.run();

  assert.equal(result.status, "blocked");
  assert.equal(f.decisions.length, 0);
});

test("missing campaign governance configuration denies grant", async () => {
  const f = fixture({
    deps: { campaignGovernanceConfigured: undefined }
  });

  const result = await f.run();

  assert.equal(result.status, "blocked");
  assert.equal(f.decisions.length, 0);
});

test("campaign permissions are not expanded", async () => {
  const f = fixture();

  const result = await f.run({
    ...command,
    replies: false,
    notify: false
  });

  assert.equal(result.status, "committed");
  assert.equal(f.decisions[0].campaignScope.replies, false);
  assert.equal(f.decisions[0].campaignScope.notify, false);
});

for (const durationHours of [0, 721, 1.5, "72", NaN]) {
  test(`invalid duration rejected: ${durationHours}`, async () => {
    const f = fixture();

    const result = await f.run({
      ...command,
      durationHours
    });

    assert.equal(result.status, "blocked");
    assert.equal(f.decisions.length, 0);
  });
}

for (const field of ["replies", "notify"]) {
  test(`invalid campaign permission rejected: ${field}`, async () => {
    const f = fixture();

    const result = await f.run({
      ...command,
      [field]: "true"
    });

    assert.equal(result.status, "blocked");
    assert.equal(f.decisions.length, 0);
  });
}

for (const status of ["active", "suspended"]) {
  test(`conflicting ${status} authority prevents grant`, async () => {
    const f = fixture({
      authorizations: [{
        workflow: "registration_outreach",
        status,
        executiveOwnershipConfirmed: true,
        authorization: {
          authorityGeneration: generation,
          expiresAfter: 1800000000
        }
      }]
    });

    const result = await f.run();

    assert.equal(result.status, "blocked");
    assert.equal(f.decisions.length, 0);
  });
}

test("expired campaign preserves reviewed generation", async () => {
  const f = fixture({
    authorizations: [{
      workflow: "registration_outreach",
      status: "expired",
      executiveOwnershipConfirmed: true,
      authorization: {
        authorityGeneration: generation,
        expiresAfter: 1700000000
      }
    }]
  });

  const result = await f.run();

  assert.equal(result.status, "committed");
  assert.equal(
    f.decisions[0].expectedAuthorityGeneration,
    generation
  );
});

test("unverified executive ownership prevents grant", async () => {
  const f = fixture({
    authorizations: [{
      workflow: "registration_outreach",
      status: "expired",
      executiveOwnershipConfirmed: false,
      authorization: {
        authorityGeneration: generation,
        expiresAfter: 1700000000
      }
    }]
  });

  const result = await f.run();

  assert.equal(result.status, "blocked");
  assert.equal(f.decisions.length, 0);
});

test("unavailable standing authority prevents grant", async () => {
  const f = fixture({ statusFailure: true });
  const result = await f.run();

  assert.equal(result.status, "blocked");
  assert.equal(f.decisions.length, 0);
});

test("uncertain campaign commit preserves request identity without retry", async () => {
  const f = fixture({ commitFailure: true });
  const result = await f.run();

  assert.equal(result.status, "unconfirmed");
  assert.equal(f.decisions.length, 1);
  assert.ok(result.answer.includes(receipt.requestId));
  assert.match(result.answer, /Do not repeat/);
});

test("unavailable counts do not misreport confirmed governance", async () => {
  const f = fixture({ countFailure: true });
  const result = await f.run();

  assert.equal(result.status, "committed");
  assert.equal(f.decisions.length, 1);
  assert.match(result.answer, /counts could not be verified/);
});

test("future enrollment with replies cannot silently downgrade", async () => {
  const f = fixture();

  const result = await f.run({
    ...command,
    audience: "future_enrollments"
  });

  assert.equal(result.status, "blocked");
  assert.equal(f.decisions.length, 0);
});

test("legacy grant still requires delivery configuration", async () => {
  const f = fixture();

  const result = await f.run({
    ...command,
    audience: "future_enrollments",
    replies: false,
    notify: false
  });

  assert.equal(result.status, "blocked");
  assert.equal(f.decisions.length, 0);
});

test("status reporting never creates campaign authority", async () => {
  const f = fixture();
  const result = await f.run({ kind: "status" });

  assert.equal(result.status, "reported");
  assert.equal(f.decisions.length, 0);
  assert.match(result.answer, /Pending accounts: 20/);
});

// EXECUTIVE NATURAL LANGUAGE REGRESSION

const path = require("node:path");
const languageRoot = path.resolve("src/lib/executive-agent");
const languageCache = new Map();

function loadLanguageModule(file) {
  file = path.resolve(file);

  if (!file.startsWith(languageRoot + path.sep)) {
    throw new Error("Unexpected module boundary");
  }

  if (languageCache.has(file)) {
    return languageCache.get(file).exports;
  }

  const compiled = ts.transpileModule(
    fs.readFileSync(file, "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS
      }
    }
  ).outputText;

  const module = { exports: {} };
  languageCache.set(file, module);

  function localRequire(name) {
    if (name === "server-only") return {};

    if (!name.startsWith(".")) {
      throw new Error("Unexpected dependency: " + name);
    }

    const target = path.resolve(path.dirname(file), name);

    return loadLanguageModule(
      target.endsWith(".ts") ? target : target + ".ts"
    );
  }

  new Function(
    "require",
    "module",
    "exports",
    compiled
  )(localRequire, module, module.exports);

  return module.exports;
}

const { interpretSkipperCorrespondence } =
  loadLanguageModule(
    path.join(languageRoot, "skipper-conversation-language.ts")
  );

for (const authorization of [
  "I'm authorizing you",
  "I authorize you"
]) {
  test(`direct executive campaign instruction: ${authorization}`, async () => {
    const prompt =
      `Skipper, ${authorization} to conduct email outreach ` +
      "to all pending registered accounts for the next 72 hours. " +
      "Respond to their questions based on their individual needs " +
      "and notify me when responses are received.";

    const interpreted =
      interpretSkipperCorrespondence(prompt, null);

    assert.ok(interpreted);
    assert.equal(interpreted.direct, true);
    assert.equal(interpreted.command.kind, "grant");
    assert.equal(interpreted.command.audience, "pending_accounts");
    assert.equal(interpreted.command.durationHours, 72);
    assert.equal(interpreted.command.replies, true);
    assert.equal(interpreted.command.notify, true);

    const f = fixture();
    const result = await f.run(interpreted.command);

    assert.equal(result.status, "committed");
    assert.equal(f.decisions.length, 1);
    assert.equal(f.decisions[0].campaignScope.audience, "pending_accounts");
    assert.equal(f.decisions[0].campaignScope.durationHours, 72);
    assert.equal(f.decisions[0].campaignScope.replies, true);
    assert.equal(f.decisions[0].campaignScope.notify, true);
  });
}
