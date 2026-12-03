import { test } from "node:test";
import assert from "node:assert/strict";
import { realityBriefingTaskId } from "./reality-briefing-task-key";
import { welcomeDossierInput } from "./reality-welcome-dossier";

test("same briefing produces one stable primary key", () => {
  const id = realityBriefingTaskId(1, "contact-a", "Website");
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(Array.from({length: 100}, () => realityBriefingTaskId(1, "contact-a", " Website "))).size, 1);
  assert.notEqual(id, realityBriefingTaskId(2, "contact-a", "Website"));
  assert.notEqual(id, realityBriefingTaskId(1, "contact-b", "Website"));
  assert.notEqual(id, realityBriefingTaskId(1, "contact-a", "Accounting"));
});
test("confirmation requires needs and rejects privileged fields", () => {
  const base = {sessionId: "session-123"};
  assert.equal(welcomeDossierInput.safeParse({...base, briefingConfirmed: true}).success, false);
  assert.equal(welcomeDossierInput.safeParse({...base, businessNeeds: "Website", briefingConfirmed: true}).success, true);
  assert.equal(welcomeDossierInput.safeParse({...base, businessNeeds: "Website", briefingConfirmed: true, adminUserId: 1}).success, false);
  assert.equal(welcomeDossierInput.safeParse({...base, businessNeeds: "Website"}).success, true);
});
