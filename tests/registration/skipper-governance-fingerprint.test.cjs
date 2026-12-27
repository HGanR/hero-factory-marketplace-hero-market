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

function load(filename, dependencies = {}) {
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

const {
  createGovernanceFingerprint: fingerprint,
  matchesGovernanceFingerprint: matches,
  isGovernanceFingerprint,
  isGovernanceRequestId
} = load(
  "skipper-governance-fingerprint.ts",
  {
    "./skipper-authority-generation": generation,
    "./skipper-campaign-scope": load("skipper-campaign-scope.ts")
  }
);

const requestId =
  "11111111-1111-4111-8111-111111111111";

const previous =
  "22222222-2222-4222-8222-222222222222";

const replacement =
  "33333333-3333-4333-8333-333333333333";

const input = Object.freeze({
  requestId,
  adminUserId: 1,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Executive approved standing authority.",
  humanConfirmed: true,
  expectedAuthorityGeneration: null,
  durationHours: 24
});

const baseline = fingerprint(input);

test("fingerprint is canonical SHA-256", () => {
  assert.match(baseline, /^[0-9a-f]{64}$/);
  assert.equal(baseline.length, 64);
  assert.equal(
    isGovernanceFingerprint(baseline),
    true
  );
});

test("identical decisions produce identical fingerprints", () => {
  assert.equal(
    fingerprint({ ...input }),
    baseline
  );
});

test("serialization matches independent SHA-256 calculation", () => {
  const canonical = JSON.stringify([
    "skipper-governance-request-v1",
    requestId,
    1,
    "registration_outreach",
    "grant",
    input.rationale,
    true,
    null,
    24
  ]);

  const expected = crypto
    .createHash("sha256")
    .update(canonical, "utf8")
    .digest("hex");

  assert.equal(baseline, expected);
});

test("object property order cannot alter fingerprint", () => {
  const reordered = Object.fromEntries(
    Object.entries(input).reverse()
  );

  assert.equal(
    fingerprint(reordered),
    baseline
  );
});

test("request identity is cryptographically bound", () => {
  assert.notEqual(
    fingerprint({
      ...input,
      requestId: replacement
    }),
    baseline
  );
});

test("administrator identity is cryptographically bound", () => {
  assert.notEqual(
    fingerprint({
      ...input,
      adminUserId: 2
    }),
    baseline
  );
});

test("workflow identity is cryptographically bound", () => {
  assert.notEqual(
    fingerprint({
      ...input,
      workflow: "incoming_reply"
    }),
    baseline
  );
});

test("each lifecycle action has distinct fingerprint", () => {
  const digests = [
    "grant",
    "suspend",
    "resume",
    "revoke"
  ].map(action => fingerprint({
    ...input,
    action,
    expectedAuthorityGeneration: previous,
    durationHours:
      action === "grant" ? 24 : undefined
  }));

  assert.equal(new Set(digests).size, 4);
});

test("reviewed authority generation is bound", () => {
  const first = fingerprint({
    ...input,
    expectedAuthorityGeneration: previous
  });

  const second = fingerprint({
    ...input,
    expectedAuthorityGeneration: replacement
  });

  assert.notEqual(first, second);
  assert.notEqual(first, baseline);
});

test("authorization duration is bound", () => {
  assert.notEqual(
    fingerprint({
      ...input,
      durationHours: 25
    }),
    baseline
  );
});

test("executive rationale is bound", () => {
  assert.notEqual(
    fingerprint({
      ...input,
      rationale: "Executive changed authorization."
    }),
    baseline
  );
});

test("rationale boundary whitespace is normalized", () => {
  assert.equal(
    fingerprint({
      ...input,
      rationale: "  " + input.rationale + "  "
    }),
    baseline
  );
});

test("human confirmation cannot be substituted", () => {
  for (const value of [
    false, null, undefined, 1, "true"
  ]) {
    assert.throws(
      () => fingerprint({
        ...input,
        humanConfirmed: value
      }),
      /HUMAN_CONFIRMATION_REQUIRED/
    );
  }
});

test("malformed request identities are rejected", () => {
  for (const value of [
    null,
    undefined,
    "",
    requestId + "\n",
    requestId + " ",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
    "11111111-1111-1111-8111-111111111111",
    {}
  ]) {
    assert.equal(
      isGovernanceRequestId(value),
      false
    );

    assert.throws(
      () => fingerprint({
        ...input,
        requestId: value
      }),
      /INVALID_REQUEST_ID/
    );
  }
});

test("malformed administrator identities are rejected", () => {
  for (const value of [
    0, -1, 1.5, true, "1",
    null, undefined, NaN, Infinity,
    2147483648
  ]) {
    assert.throws(
      () => fingerprint({
        ...input,
        adminUserId: value
      }),
      /INVALID_ADMINISTRATOR/
    );
  }
});

test("unsupported workflows and actions are rejected", () => {
  assert.throws(
    () => fingerprint({
      ...input,
      workflow: "registration_outreach\n"
    }),
    /INVALID_WORKFLOW/
  );

  assert.throws(
    () => fingerprint({
      ...input,
      action: "execute"
    }),
    /INVALID_ACTION/
  );
});

test("unsafe rationale is rejected", () => {
  for (const rationale of [
    "",
    "short",
    "x".repeat(1001),
    "Executive\napproved request.",
    "Executive\x00approved request.",
    "Executive\x7fapproved request.",
    null,
    {}
  ]) {
    assert.throws(
      () => fingerprint({
        ...input,
        rationale
      }),
      /INVALID_RATIONALE/
    );
  }
});

test("malformed reviewed generations are rejected", () => {
  for (const value of [
    undefined,
    "",
    previous + "\n",
    previous + " ",
    "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
    false,
    {}
  ]) {
    assert.throws(
      () => fingerprint({
        ...input,
        expectedAuthorityGeneration: value
      }),
      /INVALID_EXPECTED_GENERATION/
    );
  }
});

test("lifecycle decisions require reviewed generation", () => {
  for (const action of [
    "suspend", "resume", "revoke"
  ]) {
    assert.throws(
      () => fingerprint({
        ...input,
        action,
        durationHours: undefined
      }),
      /EXPECTED_GENERATION_REQUIRED/
    );
  }
});

test("grant duration must be bounded canonical integer", () => {
  for (const value of [
    0, -1, 721, 1.5, "24",
    true, null, undefined, NaN, Infinity
  ]) {
    assert.throws(
      () => fingerprint({
        ...input,
        durationHours: value
      }),
      /INVALID_DURATION/
    );
  }

  for (const value of [1, 720]) {
    assert.equal(
      isGovernanceFingerprint(
        fingerprint({
          ...input,
          durationHours: value
        })
      ),
      true
    );
  }
});

test("non-grant actions cannot extend duration", () => {
  for (const action of [
    "suspend", "resume", "revoke"
  ]) {
    assert.throws(
      () => fingerprint({
        ...input,
        action,
        expectedAuthorityGeneration: previous
      }),
      /UNEXPECTED_DURATION/
    );
  }
});

test("matching fingerprints are accepted", () => {
  assert.equal(matches(baseline, baseline), true);
});

test("different valid fingerprints are rejected", () => {
  const changed = fingerprint({
    ...input,
    adminUserId: 2
  });

  assert.equal(matches(baseline, changed), false);
  assert.equal(matches(changed, baseline), false);
});

test("malformed persisted fingerprints fail closed", () => {
  for (const value of [
    undefined,
    null,
    false,
    {},
    [],
    "",
    "a".repeat(63),
    "a".repeat(65),
    "A".repeat(64),
    "g".repeat(64),
    baseline + "\n",
    baseline + " "
  ]) {
    assert.equal(
      isGovernanceFingerprint(value),
      false
    );

    assert.equal(matches(baseline, value), false);
    assert.equal(matches(value, baseline), false);
  }
});

test("invalid request containers fail closed", () => {
  for (const value of [
    null, undefined, false, [], "request"
  ]) {
    assert.throws(
      () => fingerprint(value),
      /INVALID_GOVERNANCE_REQUEST/
    );
  }
});

const campaignScope = Object.freeze({
  audience: "pending_accounts",
  durationHours: 24,
  replies: true,
  notify: true
});

const campaignInput = Object.freeze({
  ...input,
  campaignScope
});

test("V2 campaign fingerprint differs from legacy V1", () => {
  assert.notEqual(fingerprint(campaignInput), baseline);
});

test("V2 fingerprint matches independent canonical hash", () => {
  const canonical = JSON.stringify([
    "skipper-governance-request-v2",
    requestId,
    1,
    "registration_outreach",
    "grant",
    input.rationale,
    true,
    null,
    24,
    "pending_accounts",
    true,
    true
  ]);

  const expected = crypto.createHash("sha256")
    .update(canonical, "utf8")
    .digest("hex");

  assert.equal(fingerprint(campaignInput), expected);
});

test("campaign audience cannot be substituted", () => {
  assert.notEqual(
    fingerprint(campaignInput),
    fingerprint({
      ...campaignInput,
      campaignScope: {
        ...campaignScope,
        audience: "future_enrollments"
      }
    })
  );
});

test("reply and notification permissions are bound", () => {
  for (const field of ["replies", "notify"]) {
    assert.notEqual(
      fingerprint(campaignInput),
      fingerprint({
        ...campaignInput,
        campaignScope: {
          ...campaignScope,
          [field]: false
        }
      })
    );
  }
});

test("campaign duration must match governance duration", () => {
  assert.throws(() => fingerprint({
    ...campaignInput,
    campaignScope: {
      ...campaignScope,
      durationHours: 72
    }
  }), /INVALID_CAMPAIGN_SCOPE/);
});

test("invalid campaign scopes fail closed", () => {
  for (const scope of [
    null,
    [],
    {},
    {...campaignScope, audience: "all"},
    {...campaignScope, replies: "true"},
    {...campaignScope, notify: undefined}
  ]) {
    assert.throws(() => fingerprint({
      ...input,
      campaignScope: scope
    }), /INVALID_CAMPAIGN_SCOPE/);
  }
});

test("campaign scope cannot be attached to unrelated workflow", () => {
  assert.throws(() => fingerprint({
    ...campaignInput,
    workflow: "incoming_reply"
  }), /INVALID_CAMPAIGN_SCOPE/);
});

test("lifecycle controls cannot introduce new campaign scope", () => {
  for (const action of ["suspend", "resume", "revoke"]) {
    assert.throws(() => fingerprint({
      ...campaignInput,
      action,
      durationHours: undefined,
      expectedAuthorityGeneration: previous
    }), /INVALID_CAMPAIGN_SCOPE/);
  }
});

test("campaign property order does not alter fingerprint", () => {
  assert.equal(
    fingerprint(campaignInput),
    fingerprint({
      ...campaignInput,
      campaignScope: Object.fromEntries(
        Object.entries(campaignScope).reverse()
      )
    })
  );
});

test("legacy fingerprint remains unchanged", () => {
  assert.equal(fingerprint({...input}), baseline);
  assert.equal(
    matches(fingerprint(campaignInput), baseline),
    false
  );
});
