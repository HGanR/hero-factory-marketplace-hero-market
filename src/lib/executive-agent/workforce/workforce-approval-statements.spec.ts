import test from "node:test";
import assert from "node:assert/strict";

import {
  prepareWorkforceApprovalStatements,
  WORKFORCE_APPROVAL_CLAIM_SQL,
  WORKFORCE_APPROVAL_COMPLETE_SQL,
  WORKFORCE_CREATION_AUDIT_SQL,
} from "./workforce-approval-statements";

const context = {
  adminUserId: 1,
  agentId: "5a1f2026-0000-4000-8000-000000000001",
  auditId: "5a2f0000-0000-4000-8000-000000000002",
};

const design = {
  name: "Validation Agent",
  role: "Receptionist",
  purpose: "Assist visitors.",
  duties: ["Provide approved information."],
  runtimeType: "receptionist",
};

const approval = {
  id: "5a2f0000-0000-4000-8000-000000000001",
  adminUserId: 1,
  proposedAction: "createWorkforceAgent",
  targetType: "workforce_creation",
  targetId: null,
  payloadJson: JSON.stringify({ design }),
  status: "pending",
  executedAt: null,
};

function prepare() {
  return prepareWorkforceApprovalStatements(
    context,
    approval
  );
}

test("approval and creation statements use exact order", () => {
  assert.deepEqual(
    prepare().statements.map(s => s.operation),
    [
      "claim-approval",
      "insert-agent",
      "insert-governance",
      "complete-approval",
      "insert-audit",
    ]
  );
});

test("claim requires exact pending unexecuted approval", () => {
  const claim = prepare().statements[0];

  assert.equal(claim.sql, WORKFORCE_APPROVAL_CLAIM_SQL);

  assert.match(claim.sql, /status = 'pending'/);
  assert.match(claim.sql, /executedAt IS NULL/);
  assert.match(claim.sql, /targetId IS NULL/);
  assert.match(claim.sql, /BINARY payloadJson = BINARY \?/);

  assert.deepEqual(claim.parameters, [
    approval.id,
    context.adminUserId,
    approval.payloadJson,
  ]);
});

test("completion requires the exact claimed approval", () => {
  const plan = prepare();
  const complete = plan.statements[3];

  assert.equal(
    complete.sql,
    WORKFORCE_APPROVAL_COMPLETE_SQL
  );

  assert.match(complete.sql, /status = 'approved'/);
  assert.match(complete.sql, /status = 'executed'/);
  assert.match(complete.sql, /executedAt IS NULL/);

  assert.deepEqual(
    complete.parameters,
    plan.statements[0].parameters
  );
});

test("all mutations require exactly one affected row", () => {
  for (const statement of prepare().statements) {
    assert.equal(statement.expectedAffectedRows, 1);
  }
});

test("all SQL targets the isolated validation schema", () => {
  for (const statement of prepare().statements) {
    assert.match(statement.sql, /skipper_validation\./);
  }
});

test("creation is derived from the reviewed payload", () => {
  const plan = prepare();

  assert.equal(
    plan.statements[1].parameters[2],
    design.name
  );

  assert.equal(
    plan.statements[2].parameters[2],
    approval.id
  );
});

test("foreign administrator approval is rejected", () => {
  assert.throws(() =>
    prepareWorkforceApprovalStatements(
      context,
      { ...approval, adminUserId: 2 }
    )
  );
});

test("nonpending approvals are rejected", () => {
  for (const status of [
    "approved",
    "executed",
    "rejected",
    "failed",
  ]) {
    assert.throws(() =>
      prepareWorkforceApprovalStatements(
        context,
        { ...approval, status }
      )
    );
  }
});

test("executed approval timestamps are rejected", () => {
  assert.throws(() =>
    prepareWorkforceApprovalStatements(
      context,
      { ...approval, executedAt: new Date() }
    )
  );
});

test("wrong action and target are rejected", () => {
  for (const change of [
    { proposedAction: "createSpecializedAgent" },
    { targetType: "agent" },
    { targetId: context.agentId },
  ]) {
    assert.throws(() =>
      prepareWorkforceApprovalStatements(
        context,
        { ...approval, ...change }
      )
    );
  }
});

test("malformed and oversized payloads are rejected", () => {
  for (const payloadJson of [
    "",
    "{",
    "{}",
    "x".repeat(100001),
  ]) {
    assert.throws(() =>
      prepareWorkforceApprovalStatements(
        context,
        { ...approval, payloadJson }
      )
    );
  }
});

test("privileged runtime and active status are rejected", () => {
  for (const change of [
    { runtimeType: "executive_admin" },
    { status: "active" },
  ]) {
    assert.throws(() =>
      prepareWorkforceApprovalStatements(
        context,
        {
          ...approval,
          payloadJson: JSON.stringify({
            design: { ...design, ...change },
          }),
        }
      )
    );
  }
});

test("agent approval and audit identities must be distinct", () => {
  for (const change of [
    { auditId: approval.id },
    { auditId: context.agentId },
    { agentId: approval.id },
  ]) {
    assert.throws(() =>
      prepareWorkforceApprovalStatements(
        { ...context, ...change },
        approval
      )
    );
  }
});

test("invalid administrator identifiers are rejected", () => {
  for (const adminUserId of [
    0, -1, 1.5, "1", 2147483648,
  ]) {
    assert.throws(() =>
      prepareWorkforceApprovalStatements(
        { ...context, adminUserId },
        approval
      )
    );
  }
});

test("unexpected context authority fields are rejected", () => {
  assert.throws(() =>
    prepareWorkforceApprovalStatements(
      { ...context, mutationAuthorized: true },
      approval
    )
  );
});

test("unexpected approval authority fields are rejected", () => {
  assert.throws(() =>
    prepareWorkforceApprovalStatements(
      context,
      { ...approval, authorized: true }
    )
  );
});

test("reviewed payload bytes are preserved exactly", () => {
  const payloadJson = JSON.stringify({ design }, null, 2);

  const plan = prepareWorkforceApprovalStatements(
    context,
    { ...approval, payloadJson }
  );

  assert.equal(
    plan.statements[0].parameters[2],
    payloadJson
  );

  assert.equal(
    plan.statements[3].parameters[2],
    payloadJson
  );
});

test("audit records contain bounded governance evidence", () => {
  const audit = prepare().statements[4];

  assert.equal(audit.sql, WORKFORCE_CREATION_AUDIT_SQL);

  assert.equal(audit.parameters[0], context.auditId);
  assert.equal(audit.parameters[1], context.adminUserId);
  assert.equal(audit.parameters[2], context.agentId);

  const input = JSON.parse(audit.parameters[3]);
  const output = JSON.parse(audit.parameters[4]);

  assert.equal(input.approvalId, approval.id);
  assert.equal(output.lifecycleStatus, "draft");
  assert.equal(output.operationalAuthority, false);
  assert.equal(output.activationRequiresSeparateApproval, true);
  assert.equal(audit.parameters[3].includes(design.purpose), false);
});

test("SQL parameters cannot become executable SQL", () => {
  const name = "Agent'; DROP TABLE ai_agents; --";

  const plan = prepareWorkforceApprovalStatements(
    context,
    {
      ...approval,
      payloadJson: JSON.stringify({
        design: { ...design, name },
      }),
    }
  );

  assert.equal(plan.statements[1].parameters[2], name);

  for (const statement of plan.statements) {
    assert.equal(statement.sql.includes(name), false);
  }
});

test("prepared statements and parameters are immutable", () => {
  const plan = prepare();

  assert.ok(Object.isFrozen(plan));
  assert.ok(Object.isFrozen(plan.statements));

  for (const statement of plan.statements) {
    assert.ok(Object.isFrozen(statement));
    assert.ok(Object.isFrozen(statement.parameters));
  }
});

test("prepared plan grants no operational authority", () => {
  const plan = prepare();

  assert.equal(plan.transactionRequired, true);
  assert.equal(plan.principalRevalidationRequired, true);
  assert.equal(plan.mutationAuthorized, false);
  assert.equal(plan.operationalAuthority, false);
  assert.equal(plan.credentialIssuanceAuthorized, false);
  assert.equal(plan.activationRequiresSeparateApproval, true);
  assert.equal(plan.automaticRetryAllowed, false);
});

test("invalid preparation returns sanitized errors", () => {
  assert.throws(
    () => prepareWorkforceApprovalStatements(
      context,
      { ...approval, payloadJson: "sensitive-invalid-value" }
    ),
    {
      message:
        "Workforce approval persistence preparation denied.",
    }
  );
});
