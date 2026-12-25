import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildWorkforceAgentInsert,
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-agent-persistence";

const identity = {
  agentId: "00000000-0000-4000-8000-000000000001",
  adminUserId: 42,
};

const payload = {
  design: {
    name: "Studio Receptionist",
    role: "Receptionist",
    purpose: "Assist studio visitors.",
    duties: [
      "Welcome visitors",
      "Explain available services",
    ],
    runtimeType: "receptionist",
  },
};

const build = () =>
  buildWorkforceAgentInsert(identity, payload);

test("preserves persistent identity", () => {
  assert.equal(build().id, identity.agentId);
});

test("uses authenticated administrator ownership", () => {
  assert.equal(build().userId, 42);
});

test("preserves custom agent name", () => {
  assert.equal(build().name, payload.design.name);
});

test("preserves purpose", () => {
  assert.equal(build().description, payload.design.purpose);
});

test("preserves bounded runtime classification", () => {
  assert.equal(build().agentRuntimeType, "receptionist");
});

test("creates draft status exclusively", () => {
  assert.equal(build().status, "draft");
});

test("preserves operational duties", () => {
  assert.match(build().systemPrompt, /Welcome visitors/);
  assert.match(build().systemPrompt, /Explain available services/);
});

test("does not grant permissions", () => {
  assert.deepEqual(
    JSON.parse(build().toolsJson).permissions,
    []
  );
});

test("does not grant knowledge access", () => {
  assert.deepEqual(
    JSON.parse(build().toolsJson).knowledgeSources,
    []
  );
});

test("does not grant operational authority", () => {
  assert.equal(
    JSON.parse(build().toolsJson)
      .workforceGovernance.operationalAuthority,
    false
  );
});

test("requires separate activation approval", () => {
  assert.equal(
    JSON.parse(build().toolsJson)
      .workforceGovernance.activationRequiresSeparateApproval,
    true
  );
});

test("requires separate building approval", () => {
  assert.equal(
    JSON.parse(build().toolsJson)
      .workforceGovernance.buildingAssignmentRequiresSeparateApproval,
    true
  );
});

for (const field of [
  "userId",
  "agentId",
  "status",
  "permissions",
  "toolsJson",
  "buildingId",
  "workspaceId",
  "llmEndpoint",
  "llmApiKeyEnc",
  "autonomous",
]) {
  test(`rejects injected creation field: ${field}`, () => {
    assert.equal(
      WorkforceAgentCreationPayloadSchema.safeParse({
        ...payload,
        [field]: "unauthorized",
      }).success,
      false
    );
  });
}

for (const owner of [
  0, -1, 1.5, NaN, Infinity, "42",
]) {
  test(`rejects invalid owner: ${String(owner)}`, () => {
    assert.throws(() =>
      buildWorkforceAgentInsert(
        { ...identity, adminUserId: owner },
        payload
      )
    );
  });
}

test("rejects invalid agent identity", () => {
  assert.throws(() =>
    buildWorkforceAgentInsert(
      { ...identity, agentId: "invalid" },
      payload
    )
  );
});

test("rejects executive runtime escalation", () => {
  assert.throws(() =>
    buildWorkforceAgentInsert(identity, {
      design: {
        ...payload.design,
        runtimeType: "executive_admin",
      },
    })
  );
});

test("does not persist credentials or assignments", () => {
  const row = build();

  for (const key of [
    "llmEndpoint",
    "llmApiKeyEnc",
    "buildingId",
    "workspaceId",
    "consultantId",
    "avatarImageUrl",
  ]) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(row, key),
      false
    );
  }
});

test("returns independent draft records", () => {
  const first = build();
  const second = build();

  assert.notEqual(first, second);
  assert.deepEqual(first, second);
});
