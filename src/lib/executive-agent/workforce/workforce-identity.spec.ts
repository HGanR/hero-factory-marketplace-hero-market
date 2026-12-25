import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";

import {
  createWorkforceAgentId,
  hasReservedWorkforceNamespace,
  isWorkforceAgentId,
  WORKFORCE_ID_PREFIX,
} from "./workforce-identity";

test("generates reserved workforce identities", () => {
  assert.ok(
    createWorkforceAgentId()
      .startsWith(WORKFORCE_ID_PREFIX)
  );
});

test("preserves existing UUID column width", () => {
  assert.equal(createWorkforceAgentId().length, 36);
});

test("generates valid UUID identities", () => {
  assert.ok(
    z.string().uuid()
      .safeParse(createWorkforceAgentId()).success
  );
});

test("recognizes generated workforce identities", () => {
  assert.equal(
    isWorkforceAgentId(createWorkforceAgentId()),
    true
  );
});

test("recognizes uppercase reserved identities", () => {
  assert.equal(
    isWorkforceAgentId(
      createWorkforceAgentId().toUpperCase()
    ),
    true
  );
});

test("generates distinct sample identities", () => {
  const ids = Array.from(
    { length: 1000 },
    () => createWorkforceAgentId()
  );

  assert.equal(new Set(ids).size, 1000);
});

test("does not classify ordinary UUID as workforce", () => {
  assert.equal(
    isWorkforceAgentId(
      "00000000-0000-4000-8000-000000000001"
    ),
    false
  );
});

test("preserves existing named agent identities", () => {
  assert.equal(
    hasReservedWorkforceNamespace(
      "platform-jarva-trust-advisor"
    ),
    false
  );
});

test("recognizes malformed reserved identities", () => {
  assert.equal(
    hasReservedWorkforceNamespace("5a1f2026-invalid"),
    true
  );

  assert.equal(
    isWorkforceAgentId("5a1f2026-invalid"),
    false
  );
});

test("recognizes padded reserved identities", () => {
  assert.equal(
    hasReservedWorkforceNamespace(
      "  5A1F2026-invalid "
    ),
    true
  );
});

for (const value of [
  null, undefined, "", 42, {}, [],
]) {
  test(`rejects invalid identity: ${String(value)}`, () => {
    assert.equal(isWorkforceAgentId(value), false);

    assert.equal(
      hasReservedWorkforceNamespace(value),
      false
    );
  });
}
