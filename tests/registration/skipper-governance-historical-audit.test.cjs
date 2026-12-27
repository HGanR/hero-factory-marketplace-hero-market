const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(
  __dirname,
  "../../src/lib/executive-agent"
);

const allowed = new Set([
  "skipper-governance-historical-audit",
  "skipper-governance-reconciliation-evidence",
  "skipper-governance-fingerprint",
  "skipper-campaign-scope",
  "skipper-database-integer",
  "skipper-authority-generation"
]);

const cache = new Map();

function load(name) {
  assert.ok(allowed.has(name));

  if (cache.has(name)) {
    return cache.get(name).exports;
  }

  const filename = path.join(root, name + ".ts");
  const source = fs.readFileSync(filename, "utf8");

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    },
    reportDiagnostics: true
  });

  assert.equal(
    compiled.diagnostics.filter(
      d => d.category === ts.DiagnosticCategory.Error
    ).length,
    0
  );

  const module = { exports: {} };

  cache.set(name, module);

  vm.runInNewContext(
    compiled.outputText,
    {
      module,
      exports: module.exports,
      Buffer,
      require(dependency) {
        if (dependency === "server-only") return {};

        if (
          dependency === "node:crypto" ||
          dependency === "crypto"
        ) {
          return require(dependency);
        }

        if (dependency.startsWith("./")) {
          return load(dependency.slice(2));
        }

        throw new Error(
          "Unexpected dependency: " + dependency
        );
      }
    },
    { filename }
  );

  return module.exports;
}

const {
  validateGovernanceReconciliationEvidence: validate
} = load(
  "skipper-governance-reconciliation-evidence"
);

const {
  createGovernanceFingerprint
} = load("skipper-governance-fingerprint");

const requestId =
  "11111111-1111-4111-8111-111111111111";

const auditId =
  "22222222-2222-4222-8222-222222222222";

const resultingGeneration =
  "33333333-3333-4333-8333-333333333333";

const previousGeneration =
  "44444444-4444-4444-8444-444444444444";

const reviewed = Object.freeze({
  requestId,
  adminUserId: 1,
  workflow: "registration_outreach",
  action: "grant",
  rationale: "Executive reviewed authorization.",
  humanConfirmed: true,
  expectedAuthorityGeneration: null,
  durationHours: 24
});

function pending(input = reviewed) {
  return {
    requestId: input.requestId,
    adminUserId: input.adminUserId,
    workflow: input.workflow,
    action: input.action,
    requestFingerprint:
      createGovernanceFingerprint(input),
    expectedAuthorityGeneration:
      input.expectedAuthorityGeneration,
    status: "pending",
    auditId: null,
    resultingAuthorityGeneration: null,
    rejectionCode: null,
    resolvedAfter: null,
    createdAfter: 1700000000,
    databaseNow: 1700000010
  };
}

function committed(input = reviewed) {
  return {
    ...pending(input),
    status: "committed",
    auditId,
    resultingAuthorityGeneration: resultingGeneration,
    resolvedAfter: 1700000005
  };
}

function rejected(input = reviewed) {
  return {
    ...pending(input),
    status: "rejected",
    rejectionCode: "EXECUTIVE_CANCELLED",
    resolvedAfter: 1700000005
  };
}

function deny(rows, input = reviewed) {
  assert.throws(
    () => validate(input, rows),
    /INVALID_GOVERNANCE_RECONCILIATION_EVIDENCE/
  );
}



const {
  verifyHistoricalGovernanceAudit: verify
} = load("skipper-governance-historical-audit");

function authority(patch = {}) {
  return {
    authorizedBy: 1,
    authorizedAfter: 1700000001,
    expiresAfter: 1700086401,
    authorityGeneration: resultingGeneration,
    suspendedAfter: null,
    revokedAfter: null,
    ...patch
  };
}

function audit(input = reviewed, previous = null,
               current = authority()) {
  return {
    id: auditId,
    adminUserId: input.adminUserId,
    prompt: null,
    toolName: "skipper.autonomous.governance",
    actionType: "skipper_authority_" + input.action,
    targetType: "skipper_standing_authorization",
    targetId: input.workflow,
    approvalStatus: "executed",
    createdAfter: 1700000004,
    inputJson: JSON.stringify({
      requestId: input.requestId,
      requestFingerprint:
        createGovernanceFingerprint(input),
      workflow: input.workflow,
      action: input.action,
      rationale: input.rationale.trim(),
      humanConfirmed: true,
      expectedAuthorityGeneration:
        input.expectedAuthorityGeneration,
      durationHours: input.durationHours ?? null
    }),
    outputJson: JSON.stringify({
      previous,
      current
    })
  };
}

function rejectAudit(
  auditRows,
  journalRows = [committed()],
  input = reviewed
) {
  assert.throws(
    () => verify(input, journalRows, auditRows),
    /INVALID_(HISTORICAL_GOVERNANCE_AUDIT|GOVERNANCE_RECONCILIATION_EVIDENCE)/
  );
}

test("historical initial grant is verified", () => {
  const result = verify(
    reviewed,
    [committed()],
    [audit()]
  );

  assert.equal(result.status, "committed");
  assert.equal(result.auditVerified, true);
  assert.equal(result.auditId, auditId);
  assert.equal(result.auditCreatedAfter, 1700000004);
  assert.equal(
    result.resultingAuthorityGeneration,
    resultingGeneration
  );
  assert.ok(Object.isFrozen(result));
});

test("historical verification does not grant execution", () => {
  const result = verify(
    reviewed,
    [committed()],
    [audit()]
  );

  for (const field of [
    "execute",
    "retry",
    "authorityEligible",
    "executionEnabled",
    "authorized"
  ]) {
    assert.equal(
      Object.hasOwn(result, field),
      false
    );
  }
});

for (const [name, rows] of [
  ["missing", []],
  ["duplicate", [audit(), audit()]],
  ["null", null],
  ["object", {}],
  ["null row", [null]],
  ["array row", [[]]]
]) {
  test("historical audit rejects " + name, () => {
    rejectAudit(rows);
  });
}

for (const [name, patch] of [
  ["audit ID", { id: requestId }],
  ["administrator", { adminUserId: 2 }],
  ["boolean administrator", { adminUserId: true }],
  ["noncanonical administrator", { adminUserId: "01" }],
  ["prompt", { prompt: "unexpected" }],
  ["tool", { toolName: "other.tool" }],
  ["action", { actionType: "skipper_authority_revoke" }],
  ["target type", { targetType: "other_target" }],
  ["workflow", { targetId: "incoming_reply" }],
  ["approval", { approvalStatus: "approved" }],
  ["zero timestamp", { createdAfter: 0 }],
  ["premature timestamp", { createdAfter: 1699999999 }],
  ["future timestamp", { createdAfter: 1700000006 }],
  ["fractional timestamp", { createdAfter: 1700000004.5 }],
  ["missing timestamp", { createdAfter: undefined }]
]) {
  test("historical audit rejects substituted " + name, () => {
    rejectAudit([{ ...audit(), ...patch }]);
  });
}

for (const field of ["inputJson", "outputJson"]) {
  for (const [name, value] of [
    ["null", null],
    ["object", {}],
    ["array", "[]"],
    ["primitive", "1"],
    ["malformed", "{"],
    ["oversized", JSON.stringify({
      data: "x".repeat(16384)
    })]
  ]) {
    test(field + " rejects " + name, () => {
      rejectAudit([{ ...audit(), [field]: value }]);
    });
  }
}

for (const [name, patch] of [
  ["request", { requestId: auditId }],
  ["fingerprint", { requestFingerprint: "a".repeat(64) }],
  ["workflow", { workflow: "incoming_reply" }],
  ["action", { action: "revoke" }],
  ["confirmation", { humanConfirmed: false }],
  ["rationale", { rationale: "Substituted decision." }],
  ["generation", {
    expectedAuthorityGeneration: previousGeneration
  }],
  ["duration", { durationHours: 48 }],
  ["string duration", { durationHours: "24" }]
]) {
  test("historical decision rejects " + name, () => {
    const row = audit();

    row.inputJson = JSON.stringify({
      ...JSON.parse(row.inputJson),
      ...patch
    });

    rejectAudit([row]);
  });
}

for (const [name, patch] of [
  ["owner", { authorizedBy: 2 }],
  ["invalid owner", { authorizedBy: true }],
  ["generation", {
    authorityGeneration: previousGeneration
  }],
  ["malformed generation", {
    authorityGeneration: "invalid"
  }],
  ["premature authorization", {
    authorizedAfter: 1699999999
  }],
  ["future authorization", {
    authorizedAfter: 1700000006
  }],
  ["invalid expiration", { expiresAfter: 0 }],
  ["incorrect duration", { expiresAfter: 1700086402 }],
  ["unexpected suspension", {
    suspendedAfter: 1700000002
  }],
  ["unexpected revocation", {
    revokedAfter: 1700000002
  }],
  ["missing suspension", {
    suspendedAfter: undefined
  }]
]) {
  test("historical grant rejects " + name, () => {
    rejectAudit([
      audit(reviewed, null, authority(patch))
    ]);
  });
}

test("historical grant accepts canonical decimal evidence", () => {
  const row = audit(reviewed, null, authority({
    authorizedBy: "1",
    authorizedAfter: "1700000001",
    expiresAfter: "1700086401"
  }));

  row.adminUserId = "1";
  row.createdAfter = "1700000004";

  assert.equal(
    verify(reviewed, [committed()], [row]).auditVerified,
    true
  );
});

test("historical grant cannot fabricate previous authority", () => {
  rejectAudit([
    audit(reviewed, authority({
      authorityGeneration: previousGeneration
    }))
  ]);
});

function lifecycle(action, previousPatch = {},
                   currentPatch = {}) {
  const input = {
    ...reviewed,
    action,
    durationHours: undefined,
    expectedAuthorityGeneration: previousGeneration
  };

  const previous = authority({
    authorizedAfter: 1699999900,
    expiresAfter: 1700086300,
    authorityGeneration: previousGeneration,
    ...(action === "resume"
      ? { suspendedAfter: 1699999950 }
      : {}),
    ...previousPatch
  });

  const current = {
    ...previous,
    authorityGeneration: resultingGeneration,
    ...(action === "suspend"
      ? { suspendedAfter: 1700000002 }
      : {}),
    ...(action === "resume"
      ? { suspendedAfter: null }
      : {}),
    ...(action === "revoke"
      ? { revokedAfter: 1700000002 }
      : {}),
    ...currentPatch
  };

  return {
    input,
    journal: committed(input),
    audit: audit(input, previous, current)
  };
}

for (const action of ["suspend", "resume", "revoke"]) {
  test("historical lifecycle verifies " + action, () => {
    const f = lifecycle(action);

    assert.equal(
      verify(f.input, [f.journal], [f.audit]).auditVerified,
      true
    );
  });

  for (const [name, patch] of [
    ["changed owner", { authorizedBy: 2 }],
    ["changed expiration", { expiresAfter: 1700086400 }],
    ["changed start", { authorizedAfter: 1699999901 }],
    ["unchanged generation", {
      authorityGeneration: previousGeneration
    }]
  ]) {
    test(action + " rejects " + name, () => {
      const f = lifecycle(action, {}, patch);

      rejectAudit([f.audit], [f.journal], f.input);
    });
  }
}

for (const [action, name, before, after] of [
  ["suspend", "already suspended",
    { suspendedAfter: 1699999950 }, {}],
  ["suspend", "missing suspension",
    {}, { suspendedAfter: null }],
  ["suspend", "premature suspension",
    {}, { suspendedAfter: 1699999999 }],
  ["resume", "previously active",
    { suspendedAfter: null }, {}],
  ["resume", "still suspended",
    {}, { suspendedAfter: 1700000002 }],
  ["revoke", "missing revocation",
    {}, { revokedAfter: null }],
  ["revoke", "changed suspension",
    {}, { suspendedAfter: 1700000002 }],
  ["revoke", "previously revoked",
    { revokedAfter: 1699999950 }, {}],
  ["suspend", "historical owner",
    { authorizedBy: 2 }, {}],
  ["resume", "historical owner",
    { authorizedBy: 2 }, {}]
]) {
  test(action + " rejects " + name, () => {
    const f = lifecycle(action, before, after);

    rejectAudit([f.audit], [f.journal], f.input);
  });
}

test("executive can verify revocation of historical owner", () => {
  const f = lifecycle("revoke", {
    authorizedBy: 2
  });

  assert.equal(
    verify(f.input, [f.journal], [f.audit]).auditVerified,
    true
  );
});

test("historical renewed grant verifies revoked generation", () => {
  const input = {
    ...reviewed,
    expectedAuthorityGeneration: previousGeneration
  };

  const previous = authority({
    authorityGeneration: previousGeneration,
    authorizedAfter: 1699999900,
    revokedAfter: 1699999950
  });

  assert.equal(
    verify(
      input,
      [committed(input)],
      [audit(input, previous)]
    ).auditVerified,
    true
  );
});

test("historical renewal rejects active previous authority", () => {
  const input = {
    ...reviewed,
    expectedAuthorityGeneration: previousGeneration
  };

  rejectAudit([
    audit(input, authority({
      authorityGeneration: previousGeneration,
      authorizedAfter: 1699999900
    }))
  ], [committed(input)], input);
});

test("historical audit cannot resolve pending journal", () => {
  rejectAudit([audit()], [pending()]);
});

test("historical audit cannot resolve missing journal", () => {
  rejectAudit([audit()], []);
});

test("historical audit cannot override rejected journal", () => {
  rejectAudit([audit()], [rejected()]);
});

test("historical audit respects cancellation", () => {
  const controller = new AbortController();

  controller.abort();

  assert.throws(() => verify(
    reviewed,
    [committed()],
    [audit()],
    controller.signal
  ));
});

test("historical evidence cannot be mutated", () => {
  const result = verify(
    reviewed,
    [committed()],
    [audit()]
  );

  assert.equal(
    Reflect.set(result, "auditVerified", false),
    false
  );

  assert.equal(result.auditVerified, true);
});


function campaignAuditFixture(consultation) {
  const input = {
    ...reviewed,
    durationHours: 72,
    campaignScope: {
      audience: "pending_accounts",
      durationHours: 72,
      replies: true,
      notify: true,
      ...(consultation === undefined ? {} : { specialistConsultation: consultation })
    }
  };

  const row = audit(
    input,
    null,
    authority({
      expiresAfter: 1700000001 + 72 * 3600
    })
  );

  const decision = JSON.parse(row.inputJson);

  decision.campaignScope = {
    ...input.campaignScope
  };

  decision.authorityKind = "campaign";
  decision.campaignRequestId = input.requestId;

  row.inputJson = JSON.stringify(decision);

  return {
    input,
    row,
    journal: committed(input)
  };
}

test("exact campaign grant audit is verified", () => {
  const f = campaignAuditFixture();

  const result = verify(
    f.input,
    [f.journal],
    [f.row]
  );

  assert.equal(result.status, "committed");
  assert.equal(result.auditVerified, true);
  assert.equal(result.requestId, f.input.requestId);
  assert.ok(Object.isFrozen(result));
});

for (const [field, value] of [
  ["audience", "future_enrollments"],
  ["durationHours", 73],
  ["replies", false],
  ["notify", false],
  ["replies", 1],
  ["notify", null],
  ["unexpectedPermission", true]
]) {
  test(
    "campaign audit rejects substituted scope: " +
      field + "=" + String(value),
    () => {
      const f = campaignAuditFixture();
      const decision = JSON.parse(f.row.inputJson);

      decision.campaignScope[field] = value;
      f.row.inputJson = JSON.stringify(decision);

      rejectAudit([f.row], [f.journal], f.input);
    }
  );
}

for (const field of [
  "audience",
  "durationHours",
  "replies",
  "notify"
]) {
  test("campaign audit rejects missing " + field, () => {
    const f = campaignAuditFixture();
    const decision = JSON.parse(f.row.inputJson);

    delete decision.campaignScope[field];

    f.row.inputJson = JSON.stringify(decision);

    rejectAudit([f.row], [f.journal], f.input);
  });
}

test("campaign audit rejects missing scope", () => {
  const f = campaignAuditFixture();
  const decision = JSON.parse(f.row.inputJson);

  delete decision.campaignScope;
  f.row.inputJson = JSON.stringify(decision);

  rejectAudit([f.row], [f.journal], f.input);
});

test("campaign audit rejects legacy classification", () => {
  const f = campaignAuditFixture();
  const decision = JSON.parse(f.row.inputJson);

  decision.authorityKind = "legacy";
  f.row.inputJson = JSON.stringify(decision);

  rejectAudit([f.row], [f.journal], f.input);
});

test("campaign audit rejects substituted identity", () => {
  const f = campaignAuditFixture();
  const decision = JSON.parse(f.row.inputJson);

  decision.campaignRequestId = previousGeneration;
  f.row.inputJson = JSON.stringify(decision);

  rejectAudit([f.row], [f.journal], f.input);
});

test("campaign audit rejects missing identity", () => {
  const f = campaignAuditFixture();
  const decision = JSON.parse(f.row.inputJson);

  delete decision.campaignRequestId;
  f.row.inputJson = JSON.stringify(decision);

  rejectAudit([f.row], [f.journal], f.input);
});

test("campaign audit rejects extended expiration", () => {
  const f = campaignAuditFixture();
  const outcome = JSON.parse(f.row.outputJson);

  outcome.current.expiresAfter += 3600;
  f.row.outputJson = JSON.stringify(outcome);

  rejectAudit([f.row], [f.journal], f.input);
});

test("legacy grant cannot claim campaign identity", () => {
  const row = audit();
  const decision = JSON.parse(row.inputJson);

  decision.authorityKind = "campaign";
  decision.campaignRequestId = reviewed.requestId;
  row.inputJson = JSON.stringify(decision);

  rejectAudit([row]);
});

test("campaign scope cannot be removed during recovery", () => {
  const f = campaignAuditFixture();

  const stripped = { ...f.input };
  delete stripped.campaignScope;

  rejectAudit([f.row], [f.journal], stripped);
});


const originalCampaignRequestId =
  "55555555-5555-4555-8555-555555555555";

function campaignLifecycleFixture(action) {
  const f = lifecycle(action);
  const decision = JSON.parse(f.audit.inputJson);

  decision.authorityKind = "campaign";
  decision.campaignRequestId = originalCampaignRequestId;

  f.audit.inputJson = JSON.stringify(decision);

  return f;
}

for (const action of ["suspend", "resume", "revoke"]) {
  test("campaign lifecycle verifies " + action, () => {
    const f = campaignLifecycleFixture(action);

    const result = verify(
      f.input,
      [f.journal],
      [f.audit]
    );

    assert.equal(result.status, "committed");
    assert.equal(result.auditVerified, true);
    assert.ok(Object.isFrozen(result));

    for (const field of [
      "execute",
      "retry",
      "executionEnabled",
      "authorized"
    ]) {
      assert.equal(Object.hasOwn(result, field), false);
    }
  });

  for (const [label, value] of [
    ["missing", undefined],
    ["null", null],
    ["boolean", true],
    ["malformed", "invalid-campaign"],
    ["lifecycle request", requestId],
    ["previous generation", previousGeneration],
    ["resulting generation", resultingGeneration]
  ]) {
    test(
      action + " rejects " + label + " campaign identity",
      () => {
        const f = campaignLifecycleFixture(action);
        const decision = JSON.parse(f.audit.inputJson);

        decision.campaignRequestId = value;
        f.audit.inputJson = JSON.stringify(decision);

        rejectAudit([f.audit], [f.journal], f.input);
      }
    );
  }

  test(action + " rejects campaign scope injection", () => {
    const f = campaignLifecycleFixture(action);
    const decision = JSON.parse(f.audit.inputJson);

    decision.campaignScope = {
      audience: "pending_accounts",
      durationHours: 720,
      replies: true,
      notify: true
    };

    f.audit.inputJson = JSON.stringify(decision);

    rejectAudit([f.audit], [f.journal], f.input);
  });

  test(action + " rejects legacy classification with campaign identity", () => {
    const f = campaignLifecycleFixture(action);
    const decision = JSON.parse(f.audit.inputJson);

    decision.authorityKind = "legacy";
    f.audit.inputJson = JSON.stringify(decision);

    rejectAudit([f.audit], [f.journal], f.input);
  });

  test(action + " rejects unknown authority classification", () => {
    const f = campaignLifecycleFixture(action);
    const decision = JSON.parse(f.audit.inputJson);

    decision.authorityKind = "unrestricted";
    f.audit.inputJson = JSON.stringify(decision);

    rejectAudit([f.audit], [f.journal], f.input);
  });

  test(action + " rejects extended campaign expiration", () => {
    const f = campaignLifecycleFixture(action);
    const outcome = JSON.parse(f.audit.outputJson);

    outcome.current.expiresAfter += 3600;
    f.audit.outputJson = JSON.stringify(outcome);

    rejectAudit([f.audit], [f.journal], f.input);
  });

  test(action + " preserves explicit legacy compatibility", () => {
    const f = lifecycle(action);
    const decision = JSON.parse(f.audit.inputJson);

    decision.authorityKind = "legacy";
    f.audit.inputJson = JSON.stringify(decision);

    assert.equal(
      verify(f.input, [f.journal], [f.audit]).auditVerified,
      true
    );
  });
}

for (const consultation of [true, false]) {
  test("V3 audit verifies explicit specialist consultation: " + consultation, () => {
    const f = campaignAuditFixture(consultation);
    assert.equal(verify(f.input, [f.journal], [f.row]).auditVerified, true);
    const decision = JSON.parse(f.row.inputJson);
    decision.campaignScope.specialistConsultation = !consultation;
    f.row.inputJson = JSON.stringify(decision);
    rejectAudit([f.row], [f.journal], f.input);
  });
}

test("V3 audit cannot drop specialist consultation field", () => {
  const f = campaignAuditFixture(true);
  const decision = JSON.parse(f.row.inputJson);
  delete decision.campaignScope.specialistConsultation;
  f.row.inputJson = JSON.stringify(decision);
  rejectAudit([f.row], [f.journal], f.input);
});

test("V2 audit cannot acquire V3 specialist permission", () => {
  const f = campaignAuditFixture();
  const decision = JSON.parse(f.row.inputJson);
  decision.campaignScope.specialistConsultation = true;
  f.row.inputJson = JSON.stringify(decision);
  rejectAudit([f.row], [f.journal], f.input);
});
