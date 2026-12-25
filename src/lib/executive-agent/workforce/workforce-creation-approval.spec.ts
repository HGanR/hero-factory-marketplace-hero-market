import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  validateWorkforceCreationApproval,
} from "./workforce-creation-approval";

const payload = {
  design: {
    name: "TROO AI Studios Receptionist",
    role: "Receptionist",
    purpose: "Provide approved visitor information.",
    duties: ["Explain approved AI Agency services."],
    runtimeType: "receptionist",
  },
};

const approval = {
  id: "00000000-0000-4000-8000-000000000001",
  adminUserId: 1,
  proposedAction: "createWorkforceAgent",
  targetType: "workforce_creation",
  targetId: null,
  payloadJson: JSON.stringify(payload),
};

test("valid approval envelope preserves exact design", () => {
  const result =
    validateWorkforceCreationApproval(1, approval);

  assert.ok(result.ok);
  assert.equal(result.approvalId, approval.id);
  assert.equal(result.adminUserId, 1);
  assert.deepEqual(result.payload, payload);
});

for (const owner of [
  2,
  0,
  -1,
  "1",
  null,
  undefined,
  1.5,
  2147483648,
]) {
  test(`invalid owner rejected: ${String(owner)}`, () => {
    assert.equal(
      validateWorkforceCreationApproval(
        owner,
        approval
      ).ok,
      false
    );
  });
}

for (const change of [
  { id: "" },
  { id: "invalid" },
  { adminUserId: 2 },
  { adminUserId: "1" },
  { proposedAction: "createSpecializedAgent" },
  { proposedAction: "activateWorkforceAgent" },
  { targetType: "platform" },
  { targetType: "workforce_agent" },
  { targetId: "" },
  { targetId: "external-agent" },
  { targetId: undefined },
  { payloadJson: "" },
  { payloadJson: "{" },
  { payloadJson: "null" },
  { payloadJson: "[]" },
  { payloadJson: "{}" },
  { payloadJson: "x".repeat(100001) },
  {
    payloadJson: JSON.stringify({
      ...payload,
      autonomous: true,
    }),
  },
  {
    payloadJson: JSON.stringify({
      ...payload,
      adminUserId: 2,
    }),
  },
  {
    payloadJson: JSON.stringify({
      design: {
        ...payload.design,
        status: "active",
      },
    }),
  },
  {
    payloadJson: JSON.stringify({
      design: {
        ...payload.design,
        runtimeType: "executive_admin",
      },
    }),
  },
]) {
  test(
    `invalid envelope rejected: ${
      JSON.stringify(change).slice(0, 100)
    }`,
    () => {
      assert.equal(
        validateWorkforceCreationApproval(
          1,
          { ...approval, ...change }
        ).ok,
        false
      );
    }
  );
}

test("absent approval rejected", () => {
  assert.equal(
    validateWorkforceCreationApproval(
      1,
      null
    ).ok,
    false
  );
});

const source = readFileSync(
  "src/lib/executive-agent/executive-action-executors.ts",
  "utf8"
);

const validation = source.indexOf(
  "const validated =\n      validateWorkforceCreationApproval("
);

const dispatch = source.indexOf(
  "const exec = EXECUTIVE_ACTION_EXECUTORS[action];"
);

test("approval validation precedes private dispatch", () => {
  assert.ok(validation >= 0);
  assert.ok(dispatch > validation);
});

test("invalid approval is audited and returned", () => {
  const boundary = source.slice(validation, dispatch);

  assert.ok(boundary.includes("if (!validated.ok)"));
  assert.ok(boundary.includes("await auditExecutor("));
  assert.ok(boundary.includes("return result;"));
});

test("validated payload replaces untrusted payload", () => {
  assert.ok(
    source.slice(validation, dispatch).includes(
      "payload = validated.payload;"
    )
  );
});

test("database execution containment preserved", () => {
  assert.ok(source.includes(
    "const isolatedDatabaseVerified = (): boolean => false;"
  ));
});

test("production creation prohibition preserved", () => {
  assert.ok(source.includes(
    'process.env.VERCEL_ENV === "production"'
  ));
});
