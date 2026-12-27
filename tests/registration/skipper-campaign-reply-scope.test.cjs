const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "../..");

const SOURCE = path.join(
  ROOT,
  "src/lib/executive-agent/skipper-campaign-reply-scope.ts"
);

const RUN = "11111111-1111-4111-8111-111111111111";
const REQUEST = "22222222-2222-4222-8222-222222222222";
const GENERATION = "33333333-3333-4333-8333-333333333333";

const FLAG = "SKIPPER_CAMPAIGN_REPLY_SCOPE_ENABLED";

const compiled = ts.transpileModule(
  fs.readFileSync(SOURCE, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }
).outputText;

function validScope(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);

  return Object.freeze({
    status: "selected",
    campaignRunId: RUN,
    stage: "incoming_replies",
    campaignRequestId: REQUEST,
    authorityGeneration: GENERATION,
    initialAuthorityGeneration: GENERATION,
    authorizedBy: 1,
    authorizedAfter: now - 60,
    expiresAt: now + 259140,
    durationHours: 72,
    repliesEnabled: true,
    notificationsEnabled: true,
    scopeVerified: true,
    schedulerLockedInTransaction: true,
    incomingReadAuthorized: false,
    replyAuthorized: false,
    notificationAuthorized: false,
    transmissionAuthorized: false,
    ownershipReleaseAllowed: false,
    commitConfirmed: false,
    ...overrides,
  });
}

function harness(scope = validScope(), options = {}) {
  const env = {
    [FLAG]: "true",
    ADMIN_USERNAME: "test-admin",
    ...options.env,
  };

  const calls = [];
  const transaction = Object.freeze({});
  const mod = { exports: {} };

  function restrictedRequire(name) {
    if (name === "server-only") return {};

    if (name === "./skipper-authority-generation") {
      return {
        isSkipperAuthorityGeneration(value) {
          return typeof value === "string" &&
            /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
        },
      };
    }

    if (name === "./skipper-campaign-incoming-scope") {
      return {
        async inspectLockedSkipperCampaignIncomingScope(
          tx, runId, stage, signal
        ) {
          calls.push({ tx, runId, stage, signal });

          if (options.onInspect) {
            options.onInspect(env);
          }

          return scope;
        },
      };
    }

    throw new Error("UNEXPECTED_DEPENDENCY: " + name);
  }

  new Function(
    "require", "module", "exports", "process",
    compiled
  )(
    restrictedRequire,
    mod,
    mod.exports,
    { env }
  );

  return {
    calls,
    transaction,
    run(runId = RUN, signal) {
      return mod.exports
        .inspectLockedSkipperCampaignReplyScope(
          transaction, runId, signal
        );
    },
  };
}

test("disabled flag denies without inspecting scope", async () => {
  const h = harness(validScope(), {
    env: { [FLAG]: "false" },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 0);
});

test("missing executive identity denies", async () => {
  const h = harness(validScope(), {
    env: { ADMIN_USERNAME: "" },
  });

  assert.equal(await h.run(), null);
  assert.equal(h.calls.length, 0);
});

test("invalid scheduler run denies", async () => {
  const h = harness();

  assert.equal(await h.run("invalid"), null);
  assert.equal(h.calls.length, 0);
});

test("disabled or absent campaign denies", async () => {
  for (const status of ["disabled", "none"]) {
    const h = harness(Object.freeze({ status }));
    assert.equal(await h.run(), null);
  }
});

test("explicit reply permission is required", async () => {
  const h = harness(validScope({
    repliesEnabled: false,
  }));

  assert.equal(await h.run(), null);
});

test("expired campaign fails closed", async () => {
  const h = harness(validScope({
    expiresAt: Math.floor(Date.now() / 1000) - 1,
  }));

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_SCOPE_UNVERIFIED/
  );
});

test("future authorization fails closed", async () => {
  const h = harness(validScope({
    authorizedAfter: Math.floor(Date.now() / 1000) + 60,
  }));

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_SCOPE_UNVERIFIED/
  );
});

test("invalid scheduler ownership fails closed", async () => {
  for (const overrides of [
    { campaignRunId: REQUEST },
    { stage: "incoming_sync" },
    { schedulerLockedInTransaction: false },
    { scopeVerified: false },
  ]) {
    await assert.rejects(
      harness(validScope(overrides)).run(),
      /CAMPAIGN_REPLY_SCOPE_UNVERIFIED/
    );
  }
});

test("invalid or conflicting authority identity fails closed", async () => {
  for (const overrides of [
    { authorityGeneration: "invalid" },
    { authorityGeneration: REQUEST },
    { authorityGeneration: RUN },
    { campaignRequestId: RUN },
    { authorizedBy: 0 },
    { authorizedBy: 2147483648 },
  ]) {
    await assert.rejects(
      harness(validScope(overrides)).run(),
      /CAMPAIGN_REPLY_SCOPE_UNVERIFIED/
    );
  }
});

test("unexpected upstream permissions fail closed", async () => {
  for (const field of [
    "incomingReadAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
    "commitConfirmed",
  ]) {
    await assert.rejects(
      harness(validScope({
        [field]: true,
      })).run(),
      /CAMPAIGN_REPLY_SCOPE_UNVERIFIED/
    );
  }
});

test("nonboolean permissions fail closed", async () => {
  for (const overrides of [
    { repliesEnabled: "true" },
    { notificationsEnabled: 1 },
  ]) {
    await assert.rejects(
      harness(validScope(overrides)).run(),
      /CAMPAIGN_REPLY_SCOPE_UNVERIFIED/
    );
  }
});

test("mutable scope evidence is rejected", async () => {
  await assert.rejects(
    harness({ ...validScope() }).run(),
    /CAMPAIGN_REPLY_SCOPE_UNVERIFIED/
  );
});

test("feature flag revocation during inspection fails closed", async () => {
  const h = harness(validScope(), {
    onInspect(env) {
      env[FLAG] = "false";
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_SCOPE_DISABLED/
  );
});

test("executive identity change fails closed", async () => {
  const h = harness(validScope(), {
    onInspect(env) {
      env.ADMIN_USERNAME = "different-admin";
    },
  });

  await assert.rejects(
    h.run(),
    /CAMPAIGN_REPLY_SCOPE_DISABLED/
  );
});

test("pre-cancelled execution aborts", async () => {
  const controller = new AbortController();
  controller.abort();

  const h = harness();

  await assert.rejects(
    h.run(RUN, controller.signal),
    { name: "AbortError" }
  );

  assert.equal(h.calls.length, 0);
});

test("cancellation during inspection aborts", async () => {
  const controller = new AbortController();

  const h = harness(validScope(), {
    onInspect() {
      controller.abort();
    },
  });

  await assert.rejects(
    h.run(RUN, controller.signal),
    { name: "AbortError" }
  );
});

test("valid reply scope preserves restricted authority", async () => {
  const scope = validScope();
  const h = harness(scope);
  const controller = new AbortController();

  const result = await h.run(RUN, controller.signal);

  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].tx, h.transaction);
  assert.equal(h.calls[0].runId, RUN);
  assert.equal(h.calls[0].stage, "incoming_replies");
  assert.equal(h.calls[0].signal, controller.signal);

  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.scope, scope);
  assert.equal(result.campaignRunId, RUN);
  assert.equal(result.campaignRequestId, REQUEST);
  assert.equal(result.authorityGeneration, GENERATION);
  assert.equal(result.authorizedBy, 1);
  assert.equal(result.expiresAt, scope.expiresAt);
  assert.equal(result.replyPermissionVerified, true);
  assert.equal(result.schedulerLockedInTransaction, true);

  for (const field of [
    "recipientVerified",
    "messageOwnershipVerified",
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
});

test("notification permission remains independent", async () => {
  for (const permission of [true, false]) {
    const result = await harness(validScope({
      notificationsEnabled: permission,
    })).run();

    assert.equal(result.replyPermissionVerified, true);
    assert.equal(result.notificationsEnabled, permission);
    assert.equal(result.notificationAuthorized, false);
  }
});
