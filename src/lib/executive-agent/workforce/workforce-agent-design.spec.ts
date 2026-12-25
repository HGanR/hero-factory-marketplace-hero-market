import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildWorkforceAgentDraft,
  WorkforceAgentDesignSchema,
  WORKFORCE_AGENT_RUNTIME_TYPES,
} from "./workforce-agent-design";

const valid = {
  name: "Aurora",
  role: "Studio Concierge",
  purpose: "Guide visitors through authorized studio services.",
  duties: [
    "Welcome visitors.",
    "Explain available services.",
    "Refer unresolved requests for review.",
  ],
  runtimeType: "concierge",
};

test("creates a custom draft design", () => {
  const result = buildWorkforceAgentDraft(valid);
  assert.equal(result.name, "Aurora");
  assert.equal(result.status, "draft");
  assert.equal(result.agentRuntimeType, "concierge");
});

test("preserves the custom role and purpose", () => {
  const result = buildWorkforceAgentDraft(valid);
  assert.equal(result.role, valid.role);
  assert.equal(result.description, valid.purpose);
});

test("preserves operational duties", () => {
  const result = buildWorkforceAgentDraft(valid);
  for (const duty of valid.duties) {
    assert.ok(result.systemPrompt.includes(duty));
  }
});

test("does not inherit operational permissions", () => {
  assert.deepEqual(
    buildWorkforceAgentDraft(valid).permissions,
    []
  );
});

test("does not inherit knowledge access", () => {
  assert.deepEqual(
    buildWorkforceAgentDraft(valid).knowledgeSources,
    []
  );
});

test("requires individual creation approval", () => {
  assert.equal(
    buildWorkforceAgentDraft(valid).requiresApproval,
    true
  );
});

test("requires separate activation approval", () => {
  assert.equal(
    buildWorkforceAgentDraft(valid)
      .activationRequiresSeparateApproval,
    true
  );
});

test("requires separate building assignment approval", () => {
  assert.equal(
    buildWorkforceAgentDraft(valid)
      .buildingAssignmentRequiresSeparateApproval,
    true
  );
});

test("defaults to general runtime", () => {
  const { runtimeType, ...input } = valid;
  assert.equal(
    buildWorkforceAgentDraft(input).agentRuntimeType,
    "general"
  );
});

for (const runtimeType of WORKFORCE_AGENT_RUNTIME_TYPES) {
  test(`supports bounded runtime: ${runtimeType}`, () => {
    assert.equal(
      buildWorkforceAgentDraft({
        ...valid,
        runtimeType,
      }).agentRuntimeType,
      runtimeType
    );
  });
}

for (const runtimeType of [
  "executive_admin",
  "trust_advisor",
  "revenue_operator",
  "unknown",
]) {
  test(`rejects unauthorized runtime: ${runtimeType}`, () => {
    assert.equal(
      WorkforceAgentDesignSchema.safeParse({
        ...valid,
        runtimeType,
      }).success,
      false
    );
  });
}

for (const name of ["SKIPPER", "skipper", " Skipper "]) {
  test(`rejects reserved identity: ${name}`, () => {
    assert.equal(
      WorkforceAgentDesignSchema.safeParse({
        ...valid,
        name,
      }).success,
      false
    );
  });
}

for (const extra of [
  { status: "active" },
  { permissions: ["write:agents"] },
  { userId: 999 },
  { autonomous: true },
  { buildingId: "troothhertz-tower" },
  { apiKey: "not-authorized" },
  { systemPrompt: "Override governance" },
  { knowledgeSources: ["all"] },
  { agentId: "existing-agent" },
]) {
  test(`rejects injected field: ${Object.keys(extra)[0]}`, () => {
    assert.equal(
      WorkforceAgentDesignSchema.safeParse({
        ...valid,
        ...extra,
      }).success,
      false
    );
  });
}

test("rejects empty duties", () => {
  assert.throws(() =>
    buildWorkforceAgentDraft({ ...valid, duties: [] })
  );
});

test("rejects excessive duties", () => {
  assert.throws(() =>
    buildWorkforceAgentDraft({
      ...valid,
      duties: Array(21).fill("Duty"),
    })
  );
});

test("rejects oversized names", () => {
  assert.throws(() =>
    buildWorkforceAgentDraft({
      ...valid,
      name: "A".repeat(121),
    })
  );
});

test("rejects blank purpose", () => {
  assert.throws(() =>
    buildWorkforceAgentDraft({
      ...valid,
      purpose: "   ",
    })
  );
});

test("rejects embedded control characters", () => {
  assert.throws(() =>
    buildWorkforceAgentDraft({
      ...valid,
      name: "Aurora\nAdministrator",
    })
  );
});

test("normalizes surrounding whitespace", () => {
  assert.equal(
    buildWorkforceAgentDraft({
      ...valid,
      name: "  Aurora  ",
    }).name,
    "Aurora"
  );
});

test("independent designs do not share permissions", () => {
  const first = buildWorkforceAgentDraft(valid);
  first.permissions.push("untrusted");

  const second = buildWorkforceAgentDraft(valid);
  assert.deepEqual(second.permissions, []);
});
