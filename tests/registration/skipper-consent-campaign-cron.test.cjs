const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../../src/lib/executive-agent/skipper-consent-campaign-cron.ts"), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;

function fixture(overrides = {}, mode = "campaign") {
  let calls = 0;
  const env = {
    VERCEL_ENV: "production",
    SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED: "true",
    SKIPPER_COMMERCIAL_SCHEDULER_ENABLED: "true",
    SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED: "true",
    SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED: "true",
    ...overrides
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "process", compiled)(
    id => {
      if (id === "server-only") return {};
      if (id === "./skipper-campaign-registration-stage") return { readSkipperCommercialExecutionMode: () => mode };
      if (id === "./skipper-commercial-execution") return {
        runSkipperCommercialExecution: async () => {
          calls++;
          return { status: "completed", registrationSentCount: 1, replySentCount: 0 };
        }
      };
      throw new Error("Unexpected dependency " + id);
    }, module, module.exports, { env }
  );
  return {
    run: (signal = new AbortController().signal) => module.exports.runSkipperConsentCampaignCron(signal),
    calls: () => calls
  };
}

test("authorized one-contact production cron delegates only to the commercial campaign", async () => {
  const f = fixture();
  assert.equal((await f.run()).status, "completed");
  assert.equal(f.calls(), 1);
});

for (const [key, value] of [
  ["VERCEL_ENV", "preview"],
  ["VERCEL_ENV", undefined],
  ["SKIPPER_REGISTRATION_CONSENT_ONLY_ENABLED", "false"],
  ["SKIPPER_COMMERCIAL_SCHEDULER_ENABLED", "false"],
  ["SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED", undefined],
  ["SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED", "false"],
]) {
  test("rejects unready cron: " + key + "=" + value, async () => {
    const f = fixture({ [key]: value });
    assert.equal((await f.run()).status, "one_contact_campaign_only");
    assert.equal(f.calls(), 0);
  });
}

for (const mode of ["pilot", "blocked"]) {
  test("never falls back to " + mode, async () => {
    const f = fixture({}, mode);
    assert.equal((await f.run()).status, "one_contact_campaign_only");
    assert.equal(f.calls(), 0);
  });
}

test("aborted cron cannot start a commercial cycle", async () => {
  const f = fixture();
  await assert.rejects(f.run(AbortSignal.abort()));
  assert.equal(f.calls(), 0);
});
