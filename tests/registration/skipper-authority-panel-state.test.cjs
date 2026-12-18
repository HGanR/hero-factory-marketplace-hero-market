const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../src/lib/executive-agent/" +
    "skipper-authority-panel-state.ts"
  ),
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

const mod = { exports: {} };

vm.runInNewContext(compiled, {
  module: mod,
  exports: mod.exports
});

const {
  parseAuthoritySnapshot,
  availableAuthorityActions,
  buildAuthorityMutation,
  parseAuthorityReceipt
} = mod.exports;

const generation =
  "11111111-1111-4111-8111-111111111111";

const auditId =
  "22222222-2222-4222-8222-222222222222";

function missing(workflow = "registration_outreach") {
  return {
    workflow,
    status: "not_authorized",
    authorityEligible: false,
    executiveOwnershipConfirmed: false,
    generationValidated: false,
    authorization: null
  };
}

function active() {
  return {
    workflow: "registration_outreach",
    status: "active",
    authorityEligible: true,
    executiveOwnershipConfirmed: true,
    generationValidated: true,
    authorization: {
      authorizedBy: 1,
      authorityGeneration: generation,
      authorizedAfter: 1800000000,
      expiresAfter: 1800086400,
      suspendedAfter: null,
      revokedAfter: null
    }
  };
}

function snapshot(entry = active()) {
  return {
    ok: true,
    authorizations: [
      entry,
      missing("incoming_reply")
    ],
    executionFlags: {
      automaticCorrespondence: false,
      autonomousCorrespondence: false,
      emailVerification: false,
      scheduler: false,
      outreachSend: false
    }
  };
}

const reason = "Executive authorization decision.";

test("valid persisted snapshot is accepted", () => {
  assert.ok(parseAuthoritySnapshot(snapshot()));
});

test("missing authorization is accepted", () => {
  assert.ok(parseAuthoritySnapshot(
    snapshot(missing())
  ));
});

test("missing workflow fails closed", () => {
  const s = snapshot();
  s.authorizations.pop();
  assert.equal(parseAuthoritySnapshot(s), null);
});

test("duplicate workflow fails closed", () => {
  const s = snapshot();
  s.authorizations[1] = missing();
  assert.equal(parseAuthoritySnapshot(s), null);
});

test("duplicate generation fails closed", () => {
  const s = snapshot();
  s.authorizations[1] = {
    ...active(),
    workflow: "incoming_reply"
  };
  assert.equal(parseAuthoritySnapshot(s), null);
});

test("nonboolean execution flags are rejected", () => {
  const s = snapshot();
  s.executionFlags.scheduler = "true";
  assert.equal(parseAuthoritySnapshot(s), null);
});

test("inconsistent eligibility is rejected", () => {
  const a = active();
  a.executiveOwnershipConfirmed = false;
  assert.equal(
    parseAuthoritySnapshot(snapshot(a)),
    null
  );
});

test("malformed generation is rejected", () => {
  const a = active();
  a.authorization.authorityGeneration += "\n";
  assert.equal(
    parseAuthoritySnapshot(snapshot(a)),
    null
  );
});

test("active suspended contradiction is rejected", () => {
  const a = active();
  a.authorization.suspendedAfter = 1800000010;
  assert.equal(
    parseAuthoritySnapshot(snapshot(a)),
    null
  );
});

test("invalid expiry is rejected", () => {
  const a = active();
  a.authorization.expiresAfter =
    a.authorization.authorizedAfter;

  assert.equal(
    parseAuthoritySnapshot(snapshot(a)),
    null
  );
});

test("active authority permits suspension or revocation", () => {
  assert.deepEqual(
    Array.from(availableAuthorityActions(active())),
    ["suspend", "revoke"]
  );
});

test("historical owner cannot resume authority", () => {
  const a = active();
  a.status = "suspended";
  a.authorityEligible = false;
  a.executiveOwnershipConfirmed = false;
  a.authorization.suspendedAfter = 1800000010;

  assert.deepEqual(
    Array.from(availableAuthorityActions(a)),
    ["revoke"]
  );
});

test("explicit confirmation is mandatory", () => {
  assert.equal(buildAuthorityMutation(
    missing(), "grant", reason, false, "24"
  ), null);
});

test("short or unsafe rationale is rejected", () => {
  for (const rationale of [
    "short",
    "Invalid\nexecutive rationale",
    "a".repeat(1001)
  ]) {
    assert.equal(buildAuthorityMutation(
      missing(), "grant", rationale, true, "24"
    ), null);
  }
});

test("grant duration must be canonical and bounded", () => {
  for (const duration of [
    "", "0", "721", "1.5", "01", "1e2", "24\n"
  ]) {
    assert.equal(buildAuthorityMutation(
      missing(), "grant", reason, true, duration
    ), null);
  }
});

test("valid grant includes duration and confirmation", () => {
  const result = buildAuthorityMutation(
    missing(), "grant", reason, true, "720"
  );

  assert.equal(
    result.expectedAuthorityGeneration,
    null
  );
  assert.equal(result.durationHours, 720);
  assert.equal(result.humanConfirmed, true);
});

test("non-grant mutation omits duration", () => {
  const result = buildAuthorityMutation(
    active(), "suspend", reason, true, "24"
  );

  assert.ok(result);
  assert.equal("durationHours" in result, false);
  assert.equal(
    result.expectedAuthorityGeneration,
    generation
  );
});

test("ineligible mutation is rejected", () => {
  assert.equal(buildAuthorityMutation(
    active(), "grant", reason, true, "24"
  ), null);
});

test("matching audit receipt is accepted", () => {
  const receipt = parseAuthorityReceipt({
    ok: true,
    auditId,
    workflow: "registration_outreach",
    action: "grant",
    authorization: {
      authorityGeneration: generation
    }
  }, "registration_outreach", "grant");

  assert.equal(receipt.auditId, auditId);
  assert.equal(receipt.authorityGeneration, generation);
});

test("mismatched or incomplete receipts are rejected", () => {
  const valid = {
    ok: true,
    auditId,
    workflow: "registration_outreach",
    action: "grant",
    authorization: {
      authorityGeneration: generation
    }
  };

  for (const receipt of [
    { ...valid, auditId: null },
    { ...valid, action: "revoke" },
    { ...valid, workflow: "incoming_reply" },
    { ...valid, authorization: {} },
    { ...valid, ok: false }
  ]) {
    assert.equal(parseAuthorityReceipt(
      receipt, "registration_outreach", "grant"
    ), null);
  }
});

test("renewal binds the previously revoked generation", () => {
  const entry = active();

  entry.status = "revoked";
  entry.authorityEligible = false;
  entry.authorization.revokedAfter = 1800000010;

  const result = buildAuthorityMutation(
    entry, "grant", reason, true, "24"
  );

  assert.ok(result);
  assert.equal(
    result.expectedAuthorityGeneration,
    generation
  );
});

test("malformed reviewed generation prevents client mutation", () => {
  const entry = active();

  entry.authorization.authorityGeneration += "\n";

  assert.equal(
    buildAuthorityMutation(
      entry, "revoke", reason, true, "24"
    ),
    null
  );
});

test("unvalidated generation prevents client mutation", () => {
  const entry = active();

  entry.generationValidated = false;

  assert.equal(
    buildAuthorityMutation(
      entry, "suspend", reason, true, "24"
    ),
    null
  );
});

const { parseBoundAuthorityReceipt } = mod.exports;

const nextGeneration =
  "33333333-3333-4333-8333-333333333333";

function boundReceipt(action, returnedGeneration) {
  return {
    ok: true,
    auditId,
    workflow: "registration_outreach",
    action,
    authorization: {
      authorityGeneration: returnedGeneration
    }
  };
}

test("initial grant accepts a valid new generation receipt", () => {
  const mutation = buildAuthorityMutation(
    missing(), "grant", reason, true, "24"
  );

  assert.ok(parseBoundAuthorityReceipt(
    boundReceipt("grant", nextGeneration),
    mutation
  ));
});

for (const action of [
  "grant", "suspend", "resume", "revoke"
]) {
  test("bound receipt rejects unchanged generation for " + action, () => {
    const entry = active();

    if (action === "grant") {
      entry.status = "revoked";
      entry.authorityEligible = false;
      entry.authorization.revokedAfter = 1800000010;
    }

    if (action === "resume") {
      entry.status = "suspended";
      entry.authorityEligible = false;
      entry.authorization.suspendedAfter = 1800000010;
    }

    const mutation = buildAuthorityMutation(
      entry, action, reason, true, "24"
    );

    assert.ok(mutation);

    assert.equal(parseBoundAuthorityReceipt(
      boundReceipt(action, generation),
      mutation
    ), null);

    assert.ok(parseBoundAuthorityReceipt(
      boundReceipt(action, nextGeneration),
      mutation
    ));
  });
}

test("bound receipt rejects malformed reviewed generation", () => {
  const mutation = buildAuthorityMutation(
    active(), "revoke", reason, true, "24"
  );

  assert.equal(parseBoundAuthorityReceipt(
    boundReceipt("revoke", nextGeneration),
    {
      ...mutation,
      expectedAuthorityGeneration: generation + "\n"
    }
  ), null);
});

test("bound receipt rejects missing lifecycle generation", () => {
  const mutation = buildAuthorityMutation(
    active(), "suspend", reason, true, "24"
  );

  assert.equal(parseBoundAuthorityReceipt(
    boundReceipt("suspend", nextGeneration),
    {
      ...mutation,
      expectedAuthorityGeneration: null
    }
  ), null);
});

test("bound receipt rejects mismatched workflow and action", () => {
  const mutation = buildAuthorityMutation(
    active(), "revoke", reason, true, "24"
  );

  const receipt = boundReceipt(
    "revoke", nextGeneration
  );

  assert.equal(parseBoundAuthorityReceipt(
    { ...receipt, workflow: "incoming_reply" },
    mutation
  ), null);

  assert.equal(parseBoundAuthorityReceipt(
    { ...receipt, action: "suspend" },
    mutation
  ), null);
});
