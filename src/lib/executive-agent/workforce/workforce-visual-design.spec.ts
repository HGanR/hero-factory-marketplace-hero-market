import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
  prepareVisualWorkforceDesign,
} from "./workforce-visual-design";

import {
  parseWorkforceCreationCommand,
} from "./workforce-creation-command";

const input = {
  name: "TROO AI Studios Receptionist",
  role: "Receptionist",
  purpose: "Provide approved visitor information.",
  runtimeType: "receptionist",
  dutiesText: "Explain approved services.\nAssist visitors.",
};

test("valid visual design prepared", () => {
  const result = prepareVisualWorkforceDesign(input);
  assert.ok(result.ok);
  assert.equal(result.design.name, input.name);
  assert.equal(result.initialStatus, "draft");
  assert.equal(result.operationalAuthority, false);
});

test("visual command round-trips through existing parser", () => {
  const result = prepareVisualWorkforceDesign(input);
  assert.ok(result.ok);

  const parsed = parseWorkforceCreationCommand(
    result.command,
    "write_request"
  );

  assert.ok(parsed.recognized && parsed.ok);
  assert.deepEqual(parsed.payload.design, result.design);
});

test("blank lines and surrounding whitespace normalized", () => {
  const result = prepareVisualWorkforceDesign({
    ...input,
    dutiesText: "  Explain services. \r\n\r\n Assist visitors. ",
  });

  assert.ok(result.ok);
  assert.deepEqual(result.design.duties, [
    "Explain services.",
    "Assist visitors.",
  ]);
});

for (const change of [
  { name: "" },
  { name: "SKIPPER" },
  { name: "x".repeat(121) },
  { role: "" },
  { purpose: "" },
  { purpose: "x".repeat(256) },
  { runtimeType: "executive_admin" },
  { runtimeType: "unknown" },
  { dutiesText: "" },
  { dutiesText: " \n " },
  { dutiesText: "x".repeat(501) },
  {
    dutiesText: Array.from(
      { length: 21 },
      (_, i) => `Duty ${i + 1}`
    ).join("\n"),
  },
]) {
  test(`invalid visual design rejected: ${JSON.stringify(change).slice(0, 60)}`, () => {
    assert.equal(
      prepareVisualWorkforceDesign({
        ...input,
        ...change,
      }).ok,
      false
    );
  });
}

test("oversized serialized command rejected", () => {
  const result = prepareVisualWorkforceDesign({
    ...input,
    dutiesText: Array.from(
      { length: 20 },
      () => '"'.repeat(500)
    ).join("\n"),
  });

  assert.equal(result.ok, false);
});

test("studio mounted inside existing command center", () => {
  const source = readFileSync(
    "src/components/executive-admin/ExecutiveAgentCommandCenter.tsx",
    "utf8"
  );

  assert.ok(source.includes("<WorkforceCreationStudio />"));
  assert.ok(source.includes("AGENT &amp; BUILDING COMMAND CENTER"));
});

test("studio contains no network execution request", () => {
  const source = readFileSync(
    "src/components/executive-admin/WorkforceCreationStudio.tsx",
    "utf8"
  );

  assert.equal(source.includes("fetch("), false);
  assert.equal(source.includes("dangerouslySetInnerHTML"), false);
});

test("editing fields invalidates prepared design", () => {
  const source = readFileSync(
    "src/components/executive-admin/WorkforceCreationStudio.tsx",
    "utf8"
  );

  assert.equal(
    source.split("invalidateReview();").length - 1,
    5
  );
});
