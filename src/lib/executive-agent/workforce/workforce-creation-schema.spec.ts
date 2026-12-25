import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
  WorkforceAgentCreationPayloadSchema as sharedSchema,
} from "./workforce-creation-schema";

import {
  WorkforceAgentCreationPayloadSchema as persistenceSchema,
} from "./workforce-agent-persistence";

const payload = {
  design: {
    name: "TROO AI Studios Receptionist",
    role: "Receptionist",
    purpose: "Provide approved visitor information.",
    runtimeType: "receptionist",
    duties: ["Explain approved services."],
  },
};

test("persistence and browser use the identical schema", () => {
  assert.equal(sharedSchema, persistenceSchema);
});

test("shared schema accepts complete governed design", () => {
  assert.deepEqual(sharedSchema.parse(payload), payload);
});

test("shared schema rejects executive identity", () => {
  assert.equal(
    sharedSchema.safeParse({
      design: {
        ...payload.design,
        name: "SKIPPER",
      },
    }).success,
    false
  );
});

test("shared schema rejects unauthorized runtime", () => {
  assert.equal(
    sharedSchema.safeParse({
      design: {
        ...payload.design,
        runtimeType: "executive_admin",
      },
    }).success,
    false
  );
});

test("shared schema rejects additional permissions", () => {
  assert.equal(
    sharedSchema.safeParse({
      design: {
        ...payload.design,
        permissions: ["admin"],
      },
    }).success,
    false
  );
});

test("shared schema rejects additional envelope fields", () => {
  assert.equal(
    sharedSchema.safeParse({
      ...payload,
      operationalAuthority: true,
    }).success,
    false
  );
});

const root = "src/lib/executive-agent/workforce/";

for (const file of [
  "workforce-creation-proposal.ts",
  "workforce-design-review.ts",
  "workforce-visual-design.ts",
]) {
  test(`${file} uses shared schema`, () => {
    const source = readFileSync(root + file, "utf8");

    assert.ok(source.includes(
      'from "./workforce-creation-schema"'
    ));

    assert.equal(source.includes(
      'from "./workforce-agent-persistence"'
    ), false);
  });
}

test("persistence retains governed identity enforcement", () => {
  const source = readFileSync(
    root + "workforce-agent-persistence.ts",
    "utf8"
  );

  assert.ok(source.includes(
    "assertGovernedCreationIdentity(value)"
  ));
});
