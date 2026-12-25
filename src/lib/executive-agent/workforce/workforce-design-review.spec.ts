import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  parseWorkforceDesignReview,
} from "./workforce-design-review";

const design = {
  name: "TROO AI Studios Receptionist",
  role: "Receptionist",
  purpose: "Provide approved visitor information.",
  runtimeType: "receptionist",
  duties: Array.from(
    { length: 20 },
    (_, index) =>
      `Duty ${index + 1}: ` + "Approved service information. ".repeat(12).trimEnd()
  ),
};

const payload = JSON.stringify({ design });

test("complete long design preserved without truncation", () => {
  assert.ok(payload.length > 1200);

  const result = parseWorkforceDesignReview(payload);

  assert.ok(result);
  assert.deepEqual(result.design, design);
  assert.equal(result.design.duties.length, 20);
});

test("review does not grant operational authority", () => {
  const result = parseWorkforceDesignReview(payload);

  assert.ok(result);
  assert.equal(result.initialStatus, "draft");
  assert.equal(result.operationalAuthority, false);
  assert.equal(result.activationRequiresSeparateApproval, true);
  assert.equal(result.buildingAssignmentRequiresSeparateApproval, true);
});

for (const invalid of [
  null,
  undefined,
  "",
  "{",
  "null",
  "[]",
  "{}",
  "x".repeat(100001),
  JSON.stringify({
    design: { ...design, status: "active" },
  }),
  JSON.stringify({
    design: { ...design, runtimeType: "executive_admin" },
  }),
  JSON.stringify({
    design: { ...design, permissions: ["write:agents"] },
  }),
  JSON.stringify({
    design: { ...design, duties: [] },
  }),
]) {
  test(`invalid review rejected: ${String(invalid).slice(0, 60)}`, () => {
    assert.equal(parseWorkforceDesignReview(invalid), null);
  });
}

const root = "src/components/executive-admin/";

const sidebar = readFileSync(
  root + "ExecutiveOperationsSidebar.tsx",
  "utf8"
);

const dashboard = readFileSync(
  root + "ExecutiveAgentDashboard.tsx",
  "utf8"
);

const review = readFileSync(
  root + "WorkforceDesignReview.tsx",
  "utf8"
);

test("both approval panels use complete workforce review", () => {
  assert.equal(
    sidebar.split(
      "<WorkforceDesignReview payloadJson={a.payloadJson} />"
    ).length - 1,
    2
  );
});

test("existing service previews preserved", () => {
  assert.equal(
    sidebar.split(
      "{formatApprovalPayloadPreview(a.payloadJson)}"
    ).length - 1,
    2
  );
});

test("both workforce approval buttons disabled", () => {
  assert.equal(
    sidebar.split(
      'disabled={a.proposedAction === "createWorkforceAgent"}'
    ).length - 1,
    2
  );
});

test("dashboard generic approval path blocked", () => {
  const start = dashboard.indexOf(
    "async (row: ApprovalRow) => {"
  );

  const guard = dashboard.indexOf(
    'if (row.proposedAction === "createWorkforceAgent")',
    start
  );

  const request = dashboard.indexOf(
    "const r = await fetch(",
    start
  );

  assert.ok(start >= 0 && guard > start && request > guard);
  assert.ok(dashboard.slice(guard, request).includes("return;"));
});

test("every proposed duty is rendered", () => {
  assert.ok(review.includes("design.duties.map("));
  assert.ok(review.includes("{duty}"));
});

test("review component contains no payload truncation", () => {
  assert.equal(review.includes(".slice("), false);
  assert.equal(review.includes(".substring("), false);
  assert.equal(review.includes("line-clamp"), false);
});

test("review renders text without raw HTML injection", () => {
  assert.equal(
    review.includes("dangerouslySetInnerHTML"),
    false
  );
});

test("review contains no execution request", () => {
  assert.equal(review.includes("fetch("), false);
});


test("review preserves substantive duties after whitespace normalization", () => {
  const input = {
    ...design,
    duties: design.duties.map(duty => "  " + duty + "  "),
  };

  const result = parseWorkforceDesignReview(
    JSON.stringify({ design: input })
  );

  assert.ok(result);
  assert.deepEqual(result.design.duties, design.duties);
  assert.equal(result.design.duties.length, 20);
});
