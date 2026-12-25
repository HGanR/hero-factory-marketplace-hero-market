import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  isWriteAction,
  scopeForWriteAction,
  writeActionRequiresApproval,
} from "../executive-agent-policy";

import {
  validateExecutionPolicy,
} from "../execution-policy-enforcement";

const action = "createWorkforceAgent";

const source = readFileSync(
  "src/lib/executive-agent/executive-action-executors.ts",
  "utf8"
);

const start = source.indexOf(
  "async function runCreateWorkforceAgent("
);

const end = source.indexOf(
  "const EXECUTIVE_ACTION_EXECUTORS:",
  start
);

assert.ok(start >= 0 && end > start);

const executor = source.slice(start, end);

function precedes(first: string, second: string) {
  const a = executor.indexOf(first);
  const b = executor.indexOf(second);

  assert.ok(a >= 0, `Missing: ${first}`);
  assert.ok(b >= 0, `Missing: ${second}`);
  assert.ok(a < b);
}

test("workforce creation is a registered write action", () => {
  assert.equal(isWriteAction(action), true);
});

test("workforce creation requires agent write scope", () => {
  assert.equal(scopeForWriteAction(action), "write:agents");
});

test("workforce creation always requires approval", () => {
  assert.equal(writeActionRequiresApproval(action), true);
});

test("existing specialized-agent scope preserved", () => {
  assert.equal(
    scopeForWriteAction("createSpecializedAgent"),
    "write:agents"
  );
});

for (const payload of [
  {},
  { autonomous: true },
  { autonomous: false },
  {
    design: {
      name: "Receptionist",
      role: "Receptionist",
      purpose: "Provide approved visitor information.",
      duties: ["Answer approved questions."],
      runtimeType: "receptionist",
    },
  },
]) {
  test(`automation denied: ${JSON.stringify(payload)}`, () => {
    const result = validateExecutionPolicy({
      proposedAction: action,
      payloadJson: JSON.stringify(payload),
    });

    assert.equal(result.allowed, false);

    assert.ok(result.violations.some(
      value => value.includes(
        "direct administrator approval"
      )
    ));
  });
}

test("executor is private", () => {
  assert.equal(
    source.includes(
      "export async function runCreateWorkforceAgent("
    ),
    false
  );
});

test("executor registered in private dispatch table", () => {
  assert.ok(source.includes(
    "createWorkforceAgent: runCreateWorkforceAgent,"
  ));
});

test("legacy executor remains registered", () => {
  assert.ok(source.includes(
    "createSpecializedAgent: runCreateSpecializedAgent,"
  ));
});

test("strict payload validation precedes persistence", () => {
  precedes(
    "WorkforceAgentCreationPayloadSchema.safeParse(payload)",
    "await persistWorkforceDraftAtomically("
  );
});

test("production restriction precedes persistence", () => {
  precedes(
    'process.env.VERCEL_ENV === "production"',
    "await persistWorkforceDraftAtomically("
  );
});

test("explicit enablement required before persistence", () => {
  precedes(
    'process.env.SKIPPER_WORKFORCE_CREATION_ENABLED !== "true"',
    "await persistWorkforceDraftAtomically("
  );
});

test("unverified database remains blocked", () => {
  precedes(
    "const isolatedDatabaseVerified = (): boolean => false;",
    "await persistWorkforceDraftAtomically("
  );

  precedes(
    "if (!isolatedDatabaseVerified())",
    "await persistWorkforceDraftAtomically("
  );
});

test("cancelled execution precedes persistence", () => {
  precedes(
    "if (ctx.signal?.aborted)",
    "await persistWorkforceDraftAtomically("
  );
});

test("reserved identity allocated internally", () => {
  precedes(
    "const agentId = createWorkforceAgentId();",
    "await persistWorkforceDraftAtomically("
  );
});

test("existing database transaction adapter used", () => {
  assert.ok(executor.includes(
    "createWorkforceDrizzleCreationStore(ctx.db)"
  ));
});

test("administrator and approval context preserved", () => {
  assert.ok(executor.includes(
    "adminUserId: ctx.adminUserId"
  ));

  assert.ok(executor.includes(
    "approvalId: ctx.approvalId"
  ));
});

test("building assignment remains separately governed", () => {
  assert.ok(executor.includes(
    "buildingAssignmentRequiresSeparateApproval: true"
  ));
});

test("database failure response does not expose raw errors", () => {
  assert.ok(executor.includes("} catch {"));

  assert.equal(executor.includes("e.message"), false);
  assert.equal(executor.includes("String(e)"), false);
});
