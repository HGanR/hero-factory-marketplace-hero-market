import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAutomaticRegistrationOutreach, type AutomaticOutreachEvidence } from "./skipper-automatic-outreach-policy";

const config = { enabled: true, pilotRecipient: "pilot@example.com" };
const evidence: AutomaticOutreachEvidence = {
  memberId: 1, recipientEmail: "pilot@example.com", registeredEmail: "pilot@example.com",
  memberExists: true, consentRecorded: true, suppressed: false, existingInitialOutreach: false,
  dueAt: new Date("2026-12-15T00:05:00Z"), now: new Date("2026-12-15T00:06:00Z"),
};
test("eligible pilot requires further authorization review", () => {
  assert.deepEqual(evaluateAutomaticRegistrationOutreach(evidence, config), { eligible: true, reason: "eligible_for_authorization_review" });
});
test("disabled or unconfigured pilot denies", () => {
  assert.equal(evaluateAutomaticRegistrationOutreach(evidence, { ...config, enabled: false }).eligible, false);
  assert.equal(evaluateAutomaticRegistrationOutreach(evidence, { ...config, pilotRecipient: "" }).eligible, false);
});
const cases: [string, Partial<AutomaticOutreachEvidence>][] = [
  ["outside pilot", { recipientEmail: "other@example.com" }],
  ["missing member", { memberExists: false }],
  ["invalid member", { memberId: 0 }],
  ["changed registered email", { registeredEmail: "other@example.com" }],
  ["missing consent", { consentRecorded: false }],
  ["suppressed", { suppressed: true }],
  ["duplicate", { existingInitialOutreach: true }],
  ["not due", { dueAt: new Date("2026-12-15T00:07:00Z") }],
  ["invalid date", { dueAt: new Date(NaN) }],
];
for (const [name, patch] of cases) {
  test("denies " + name, () => assert.equal(evaluateAutomaticRegistrationOutreach({ ...evidence, ...patch }, config).eligible, false));
}
