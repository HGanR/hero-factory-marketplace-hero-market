import assert from "node:assert/strict";
import { test } from "node:test";

import {
  validateWorkforceCreationProposal,
} from "./workforce-creation-proposal";

import {
  buildRollbackStrategy,
} from "../reversible-operational-actions";

const valid = {
  prompt:
    "Create workforce agent: Building Receptionist",
  mode: "write_request",
  proposedActionCount: 1,
  payload: {
    design: {
      name: "Building Receptionist",
      role: "Receptionist",
      purpose: "Provide approved visitor information.",
      duties: ["Answer approved visitor questions."],
      runtimeType: "receptionist",
    },
  },
};

test("explicit creation proposal accepted", () => {
  const result =
    validateWorkforceCreationProposal(valid);

  if (!result.ok) {
    throw new Error(result.message);
  }

  assert.equal(result.ok, true);

  assert.equal(
    result.proposedAction,
    "createWorkforceAgent"
  );

  assert.equal(
    result.targetType,
    "workforce_creation"
  );

  assert.equal(result.targetId, null);
  assert.equal(result.requiresApproval, true);
  assert.equal(result.operationalAuthority, false);

  assert.equal(
    result.title,
    "Create governed draft: Building Receptionist"
  );

  assert.deepEqual(result.payload, valid.payload);
});

for (const mode of [
  "read",
  "plan",
  "",
  null,
  undefined,
]) {
  test(`creation denied in mode ${String(mode)}`, () => {
    assert.equal(
      validateWorkforceCreationProposal({
        ...valid,
        mode,
      }).ok,
      false
    );
  });
}

for (const prompt of [
  "List my workforce agents",
  "Can you create an agent?",
  "Do not create workforce agent: Receptionist",
  "Explain Create workforce agent: Receptionist",
  "Create workforce agent:",
  "Create workforce agent:   ",
  "",
  null,
  undefined,
  42,
  "Create workforce agent: " + "x".repeat(16000),
]) {
  test(`invalid command rejected: ${String(prompt).slice(0, 60)}`, () => {
    assert.equal(
      validateWorkforceCreationProposal({
        ...valid,
        prompt,
      }).ok,
      false
    );
  });
}

for (const proposedActionCount of [
  0,
  2,
  3,
  -1,
  "1",
  null,
]) {
  test(`invalid action count rejected: ${String(proposedActionCount)}`, () => {
    assert.equal(
      validateWorkforceCreationProposal({
        ...valid,
        proposedActionCount,
      }).ok,
      false
    );
  });
}

for (const payload of [
  {},
  null,
  [],
  { design: {} },
  {
    ...valid.payload,
    autonomous: true,
  },
  {
    ...valid.payload,
    agentId: "external-agent",
  },
  {
    ...valid.payload,
    adminUserId: 999,
  },
  {
    design: {
      ...valid.payload.design,
      status: "active",
    },
  },
  {
    design: {
      ...valid.payload.design,
      runtimeType: "executive_admin",
    },
  },
  {
    design: {
      ...valid.payload.design,
      permissions: ["write:agents"],
    },
  },
  {
    design: {
      ...valid.payload.design,
      duties: [],
    },
  },
]) {
  test(`invalid payload rejected: ${JSON.stringify(payload)}`, () => {
    assert.equal(
      validateWorkforceCreationProposal({
        ...valid,
        payload,
      }).ok,
      false
    );
  });
}

test("workforce creation is not automatically reversible", () => {
  const result =
    buildRollbackStrategy("createWorkforceAgent");

  assert.equal(result.reversible, false);
  assert.equal(result.kind, "not_reversible");
});
