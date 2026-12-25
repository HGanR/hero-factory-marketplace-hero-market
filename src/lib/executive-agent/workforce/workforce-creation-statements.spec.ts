import test from "node:test";
import assert from "node:assert/strict";

import {
  prepareWorkforceCreationStatements,
  WORKFORCE_AGENT_INSERT_SQL,
  WORKFORCE_GOVERNANCE_INSERT_SQL,
} from "./workforce-creation-statements";

const context = {
  agentId: "5a1f2026-0000-4000-8000-000000000001",
  adminUserId: 1,
  approvalId: "5a2f0000-0000-4000-8000-000000000001",
};

const design = {
  name: "Workforce Validation Agent",
  role: "Receptionist",
  purpose: "Assist visitors with service information.",
  duties: [
    "Provide approved service information.",
    "Refer unresolved questions to SKIPPER.",
  ],
  runtimeType: "receptionist",
};

const payload = { design };

function prepare() {
  return prepareWorkforceCreationStatements(
    context,
    payload
  );
}

test("prepares exactly two ordered persistence statements", () => {
  const result = prepare();

  assert.equal(result.statements.length, 2);
  assert.equal(result.statements[0].operation, "insert-agent");
  assert.equal(result.statements[1].operation, "insert-governance");
});

test("uses fixed fully qualified validation tables", () => {
  const result = prepare();

  assert.equal(
    result.statements[0].sql,
    WORKFORCE_AGENT_INSERT_SQL
  );

  assert.equal(
    result.statements[1].sql,
    WORKFORCE_GOVERNANCE_INSERT_SQL
  );

  assert.match(
    result.statements[0].sql,
    /^INSERT INTO skipper_validation\.ai_agents/
  );

  assert.match(
    result.statements[1].sql,
    /^INSERT INTO skipper_validation\.skipper_workforce_governance/
  );
});

test("every SQL placeholder has one corresponding parameter", () => {
  for (const statement of prepare().statements) {
    assert.equal(
      statement.sql.match(/\?/g)?.length,
      statement.parameters.length
    );
  }
});

test("agent and governance records share the exact identity", () => {
  const result = prepare();

  assert.equal(result.statements[0].parameters[0], context.agentId);
  assert.equal(result.statements[1].parameters[0], context.agentId);
  assert.equal(result.statements[0].parameters[1], context.adminUserId);
  assert.equal(result.statements[1].parameters[1], context.adminUserId);
  assert.equal(result.statements[1].parameters[2], context.approvalId);
});

test("draft lifecycle is fixed in SQL rather than caller input", () => {
  const result = prepare();

  assert.match(result.statements[0].sql, /'draft'/);
  assert.match(result.statements[1].sql, /'draft', 1, NULL/);
  assert.equal(result.lifecycleStatus, "draft");
  assert.equal(result.revision, 1);
});

test("creation grants no operational or mutation authority", () => {
  const result = prepare();

  assert.equal(result.mutationAuthorized, false);
  assert.equal(result.operationalAuthority, false);
  assert.equal(result.transactionRequired, true);
  assert.equal(result.activationRequiresSeparateApproval, true);
});

test("each statement requires exactly one affected row", () => {
  for (const statement of prepare().statements) {
    assert.equal(statement.expectedAffectedRows, 1);
  }
});

test("all prepared statements and parameter arrays are immutable", () => {
  const result = prepare();

  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.statements));

  for (const statement of result.statements) {
    assert.ok(Object.isFrozen(statement));
    assert.ok(Object.isFrozen(statement.parameters));
  }
});

test("SQL-like text remains a bound parameter", () => {
  const marker = "Visitor's information; SELECT 1 --";

  const result = prepareWorkforceCreationStatements(
    context,
    {
      design: {
        ...design,
        name: marker,
      },
    }
  );

  assert.equal(result.statements[0].parameters[2], marker);

  for (const statement of result.statements) {
    assert.equal(statement.sql.includes(marker), false);
  }
});

test("caller cannot supply SQL or additional context fields", () => {
  assert.throws(() =>
    prepareWorkforceCreationStatements(
      {
        ...context,
        sql: "SELECT 1",
      },
      payload
    )
  );
});

test("caller cannot override lifecycle status", () => {
  assert.throws(() =>
    prepareWorkforceCreationStatements(
      context,
      {
        design: {
          ...design,
          status: "active",
        },
      }
    )
  );
});

test("caller cannot assign permissions during creation", () => {
  assert.throws(() =>
    prepareWorkforceCreationStatements(
      context,
      {
        design: {
          ...design,
          permissions: ["write:agents"],
        },
      }
    )
  );
});

test("prepared agent has empty permissions and knowledge sources", () => {
  const result = prepare();

  const tools = JSON.parse(
    result.statements[0].parameters[6]
  );

  assert.deepEqual(tools.permissions, []);
  assert.deepEqual(tools.knowledgeSources, []);
  assert.equal(
    tools.workforceGovernance.operationalAuthority,
    false
  );
});

test("ordinary agent identity cannot enter governed creation", () => {
  assert.throws(() =>
    prepareWorkforceCreationStatements(
      {
        ...context,
        agentId: "6a1f2026-0000-4000-8000-000000000001",
      },
      payload
    )
  );
});

test("approval identity cannot equal agent identity", () => {
  assert.throws(() =>
    prepareWorkforceCreationStatements(
      {
        ...context,
        approvalId: context.agentId,
      },
      payload
    )
  );
});

test("invalid account identifiers are rejected", () => {
  for (const adminUserId of [
    0,
    -1,
    1.5,
    2147483648,
    "1",
    null,
    NaN,
  ]) {
    assert.throws(() =>
      prepareWorkforceCreationStatements(
        {
          ...context,
          adminUserId,
        },
        payload
      )
    );
  }
});

test("invalid approval identifiers are rejected", () => {
  for (const approvalId of [
    "",
    null,
    "not-a-uuid",
    "SELECT 1",
  ]) {
    assert.throws(() =>
      prepareWorkforceCreationStatements(
        {
          ...context,
          approvalId,
        },
        payload
      )
    );
  }
});

test("reserved SKIPPER identity cannot be created", () => {
  assert.throws(() =>
    prepareWorkforceCreationStatements(
      context,
      {
        design: {
          ...design,
          name: "SKIPPER",
        },
      }
    )
  );
});

test("privileged executive runtime cannot be requested", () => {
  assert.throws(() =>
    prepareWorkforceCreationStatements(
      context,
      {
        design: {
          ...design,
          runtimeType: "executive_admin",
        },
      }
    )
  );
});

test("invalid requests return sanitized preparation errors", () => {
  assert.throws(
    () => prepareWorkforceCreationStatements(
      null,
      null
    ),
    {
      message:
        "Workforce creation persistence preparation denied.",
    }
  );
});
