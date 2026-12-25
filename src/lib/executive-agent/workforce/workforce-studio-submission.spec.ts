import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
  prepareWorkforceStudioSubmission,
} from "./workforce-studio-submission";

import {
  prepareVisualWorkforceDesign,
} from "./workforce-visual-design";

import {
  ExecutiveChatBodySchema,
} from "../executive-agent-chat-request";

const design = prepareVisualWorkforceDesign({
  name: "TROO AI Studios Receptionist",
  role: "Receptionist",
  purpose: "Provide approved visitor information.",
  runtimeType: "receptionist",
  dutiesText: "Explain approved services.",
});

assert.ok(design.ok);

test("visual design becomes explicit dry-run request", () => {
  const body = prepareWorkforceStudioSubmission(
    design.command
  );

  assert.deepEqual(body, {
    prompt: design.command,
    mode: "write_request",
    dryRun: true,
  });
});

test("submission satisfies existing chat request schema", () => {
  const body = prepareWorkforceStudioSubmission(
    design.command
  );

  const parsed = ExecutiveChatBodySchema.safeParse(body);

  assert.ok(parsed.success);
  assert.equal(parsed.data.dryRun, true);
  assert.equal(parsed.data.mode, "write_request");
});

for (const invalid of [
  null,
  undefined,
  {},
  [],
  "",
  "Explain my workforce.",
  "Create a new agent",
  "Create workforce agent:",
  "Create workforce agent: {}",
  "Create workforce agent: {",
  "x".repeat(16001),
  'Create workforce agent: {"name":"SKIPPER"}',
]) {
  test(`invalid submission rejected: ${String(invalid).slice(0, 50)}`, () => {
    assert.equal(
      prepareWorkforceStudioSubmission(invalid),
      null
    );
  });
}

const root = "src/components/executive-admin/";

const dashboard = readFileSync(
  root + "ExecutiveAgentDashboard.tsx",
  "utf8"
);

const center = readFileSync(
  root + "ExecutiveAgentCommandCenter.tsx",
  "utf8"
);

const studio = readFileSync(
  root + "WorkforceCreationStudio.tsx",
  "utf8"
);

test("studio callback connected through command center", () => {
  assert.ok(dashboard.includes(
    "onSubmitWorkforceDesign={submitWorkforceDesign}"
  ));

  assert.ok(center.includes(
    "onSubmitDesign={onSubmitWorkforceDesign}"
  ));
});

test("studio submits only prepared command", () => {
  assert.ok(studio.includes(
    "await onSubmitDesign(review.command)"
  ));
});

test("studio blocks concurrent submissions", () => {
  assert.ok(studio.includes("submissionLock.current"));
  assert.ok(studio.includes(
    "submissionLock.current = true"
  ));
  assert.ok(studio.includes(
    "submissionLock.current = false"
  ));
});

test("edited design cannot display stale validation", () => {
  assert.ok(studio.includes(
    "designRevision.current === revision"
  ));
});

test("studio retains existing clipboard option", () => {
  assert.ok(studio.includes(
    "navigator.clipboard.writeText(review.command)"
  ));
});

test("studio submission has a request deadline", () => {
  const start = dashboard.indexOf(
    "const submitWorkforceDesign = useCallback("
  );

  const end = dashboard.indexOf(
    "const sendChat = useCallback(",
    start
  );

  assert.ok(start >= 0 && end > start);

  const block = dashboard.slice(start, end);

  assert.ok(block.includes("30000"));
  assert.ok(block.includes("controller.abort()"));
  assert.ok(block.includes("signal: controller.signal"));
  assert.ok(block.includes("window.clearTimeout(timeout)"));
});

test("ordinary conversation retains read mode and trust intake", () => {
  const start = dashboard.indexOf(
    "const sendChat = useCallback("
  );

  const end = dashboard.indexOf(
    "const loadVoiceRail = useCallback(",
    start
  );

  assert.ok(start >= 0 && end > start);

  const block = dashboard.slice(start, end);

  assert.ok(block.includes('mode: "read"'));
  assert.ok(block.includes("handleTrustConversation(p)"));
});

test("studio does not call an approval execution endpoint", () => {
  assert.equal(studio.includes("fetch("), false);
  assert.equal(studio.includes("/approve"), false);
});
