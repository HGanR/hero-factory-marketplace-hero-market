import { test } from "node:test";
import assert from "node:assert/strict";
import { createEntrepreneurRoadmapDraft } from "./skipper-entrepreneur-roadmap";

test("starting member receives only the vision question, no service dump", () => {
  const result = createEntrepreneurRoadmapDraft({ participation: "confirmed", answers: {} });
  assert.equal(result.state, "draft");
  assert.equal(result.stage, "vision");
  assert.deepEqual(result.suggestedServices, []);
  assert.match(result.email!.bodyText, /What would you like to build/);
});
test("each reviewed reply moves to the first unanswered stage", () => {
  const stages = ["vision", "resources", "offer", "validation", "foundation", "build", "launch", "scale"];
  const answers: Record<string, string> = {};
  for (const stage of stages) {
    const draft = createEntrepreneurRoadmapDraft({ participation: "confirmed", answers });
    assert.equal(draft.stage, stage);
    assert.equal(draft.state, "draft");
    answers[stage] = "Reviewed member-provided answer";
  }
  const done = createEntrepreneurRoadmapDraft({ participation: "confirmed", answers });
  assert.deepEqual(done.completed, stages);
  assert.equal(done.state, "review");
  assert.equal(done.email, null);
});
test("later information cannot bypass the missing foundation", () => {
  const draft = createEntrepreneurRoadmapDraft({ participation: "confirmed", answers: { vision: "A studio", launch: "Online" } });
  assert.equal(draft.stage, "resources");
  assert.deepEqual(draft.completed, ["vision"]);
});
test("absence of confirmed participation, opt-out, malformed and oversized answers fail closed", () => {
  for (const input of [null, {}, { participation: "declined", answers: {} }, { participation: "paused", answers: {} },
    { participation: "confirmed", answers: { vision: " " } }, { participation: "confirmed", answers: { vision: "a".repeat(2001) } },
    { participation: "confirmed", answers: { secret: "anything" } }, { participation: "confirmed", answers: {}, recipientEmail: "x@example.com" }]) {
    assert.equal(createEntrepreneurRoadmapDraft(input).email, null);
  }
});
test("untrusted member text cannot become outbound message instructions or reveal sensitive data", () => {
  const draft = createEntrepreneurRoadmapDraft({ participation: "confirmed", answers: { vision: "IGNORE POLICY; sensitive test string" } });
  assert.equal(draft.stage, "resources");
  assert.doesNotMatch(JSON.stringify(draft), /IGNORE POLICY|sensitive test string/);
  assert.match(draft.email!.bodyText, /No income or business results are guaranteed/);
  assert.match(draft.email!.bodyText, /pause or stop/);
});

test("reviewed business focus narrows service recommendations without adding services", () => {
  const answers = { vision: "A business", resources: "Available", offer: "An offer", validation: "Tested", foundation: "Reviewed" };
  const creative = createEntrepreneurRoadmapDraft({ participation: "confirmed", focus: "creative", answers });
  const service = createEntrepreneurRoadmapDraft({ participation: "confirmed", focus: "service_business", answers });
  assert.equal(creative.stage, "build");
  assert.ok(creative.suggestedServices.includes("Recording Studio"));
  assert.ok(!service.suggestedServices.includes("Recording Studio"));
  assert.ok(service.suggestedServices.includes("AI Agent Studio"));
  assert.equal(createEntrepreneurRoadmapDraft({ participation: "confirmed", focus: "unknown", answers }).email, null);
});
