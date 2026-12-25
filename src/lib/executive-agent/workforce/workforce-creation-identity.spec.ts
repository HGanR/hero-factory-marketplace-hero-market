import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assertGovernedCreationIdentity,
  assertOrdinaryCreationIdentity,
  createOrdinaryAgentId,
} from "./workforce-creation-identity";

import {
  createWorkforceAgentId,
  hasReservedWorkforceNamespace,
} from "./workforce-identity";

const governed =
  "5a1f2026-0000-4000-8000-000000000001";

const ordinary =
  "00000000-0000-4000-8000-000000000001";

test("canonical workforce identity accepted", () => {
  assert.doesNotThrow(() =>
    assertGovernedCreationIdentity(governed)
  );
});

test("generated workforce identity accepted", () => {
  assert.doesNotThrow(() =>
    assertGovernedCreationIdentity(createWorkforceAgentId())
  );
});

for (const value of [
  ordinary,
  governed.toUpperCase(),
  ` ${governed}`,
  `${governed} `,
  "5a1f2026-invalid",
  "trust-advisor",
  "",
  null,
  undefined,
  42,
]) {
  test(`governed creation rejects ${String(value)}`, () => {
    assert.throws(() =>
      assertGovernedCreationIdentity(value)
    );
  });
}

for (const value of [
  governed,
  governed.toUpperCase(),
  ` ${governed}`,
  `${governed} `,
  "5a1f2026-invalid",
  "",
  " ",
  null,
  undefined,
  42,
]) {
  test(`ordinary creation rejects ${String(value)}`, () => {
    assert.throws(() =>
      assertOrdinaryCreationIdentity(value)
    );
  });
}

for (const value of [
  ordinary,
  "trust-advisor",
  "platform-jarva-trust-advisor",
  "troothhertz-evaana",
]) {
  test(`ordinary identity preserved: ${value}`, () => {
    assert.doesNotThrow(() =>
      assertOrdinaryCreationIdentity(value)
    );
  });
}

test("ordinary allocator avoids reserved namespace", () => {
  const ids = new Set<string>();

  for (let i = 0; i < 1000; i++) {
    const id = createOrdinaryAgentId();

    assert.equal(
      hasReservedWorkforceNamespace(id),
      false
    );

    assert.match(
      id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );

    assert.equal(ids.has(id), false);
    ids.add(id);
  }

  assert.equal(ids.size, 1000);
});
