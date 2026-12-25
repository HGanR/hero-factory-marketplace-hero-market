import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assertWorkforceExecutionNotContained as guard,
} from "./workforce-execution-containment";

import {
  createWorkforceAgentId,
} from "./workforce-identity";

const reserved = createWorkforceAgentId();

for (const [name, id] of [
  ["generated", reserved],
  ["uppercase", reserved.toUpperCase()],
  ["padded", ` ${reserved} `],
  ["malformed", "5a1f2026-invalid"],
]) {
  test(`blocks ${name} workforce identity`, () => {
    assert.throws(
      () => guard(id),
      /activation is unavailable/
    );
  });
}

for (const id of [
  "platform-jarva-trust-advisor",
  "skipper",
  "platform-skipper",
  "00000000-0000-4000-8000-000000000001",
]) {
  test(`preserves existing identity: ${id}`, () => {
    assert.doesNotThrow(() => guard(id));
  });
}

for (const id of [
  null, undefined, "", " ", 42, {}, [],
]) {
  test(`rejects invalid identity: ${String(id)}`, () => {
    assert.throws(
      () => guard(id),
      /Invalid agent identity/
    );
  });
}
