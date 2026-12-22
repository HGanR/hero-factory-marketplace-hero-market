import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyProgressCommand, draftForProgress, validateProgress } from "./skipper-entrepreneur-progress";
const ids = "abcdef0123456789".split("").map(c => c.repeat(64));
const evidence = (i: number, threadId = "threadA", enrollment = 1234) => ({ incomingId: ids[i], threadId, enrollment });
const enroll = () => applyProgressCommand(null, {action:"enroll",incomingId:ids[0],focus:"creative",memberConfirmed:true}, evidence(0));
const answer = (i: number, stage: "vision" | "resources" = "vision") => ({action:"answer",incomingId:ids[i],stage,summary:"Reviewed member goal",reviewed:true} as const);
test("consent evidence is required and stage begins at vision", () => {
  assert.throws(() => applyProgressCommand(null,{action:"enroll",incomingId:ids[0],focus:"creative",memberConfirmed:true}),/EVIDENCE_REQUIRED/);
  assert.equal(draftForProgress(enroll()).stage,"vision");
});
test("progress survives serialization and advances from the next unanswered stage", () => {
  const saved = applyProgressCommand(enroll(),answer(1),evidence(1));
  const reloaded = validateProgress(JSON.parse(JSON.stringify(saved)));
  assert.equal(draftForProgress(reloaded).stage,"resources");
  assert.equal(reloaded.answers.vision?.summary,"Reviewed member goal");
  assert.equal(reloaded.answers.vision?.incomingId,ids[1]);
});
test("duplicate evidence and out-of-order answers fail closed", () => {
  const p = applyProgressCommand(enroll(),answer(1),evidence(1));
  assert.throws(() => applyProgressCommand(p,answer(1,"resources"),evidence(1)),/REPLY_ALREADY_USED/);
  assert.throws(() => applyProgressCommand(enroll(),answer(2,"resources"),evidence(2)),/STAGE_MISMATCH/);
});
test("mismatched incoming ID, thread and enrollment cannot advance", () => {
  assert.throws(() => applyProgressCommand(enroll(),answer(1),evidence(2)),/EVIDENCE_REQUIRED/);
  assert.throws(() => applyProgressCommand(enroll(),answer(1),evidence(1,"threadB")),/EVIDENCE_SCOPE_CHANGED/);
  assert.throws(() => applyProgressCommand(enroll(),answer(1),evidence(1,"threadA",1235)),/EVIDENCE_SCOPE_CHANGED/);
});
test("pausing and declining stop drafts and prevent further answers", () => {
  for (const action of ["pause","decline"] as const) {
    const p = applyProgressCommand(enroll(),{action});
    assert.equal(draftForProgress(p).email,null);
    assert.throws(() => applyProgressCommand(p,answer(1),evidence(1)),/PARTICIPATION_INACTIVE/);
    assert.throws(() => applyProgressCommand(p,{action:"enroll",incomingId:ids[0],focus:"creative",memberConfirmed:true},evidence(0)),/ALREADY_ENROLLED/);
  }
});
test("malformed stored progress cannot be interpreted as completed work", () => {
  assert.throws(() => validateProgress({...enroll(),answers:{resources:{summary:"Skipped",incomingId:ids[2]}}}),/INVALID_PROGRESS/);
  assert.throws(() => validateProgress({...enroll(),answers:{vision:{summary:" ",incomingId:ids[2]}}}),/INVALID_PROGRESS/);
  assert.throws(() => validateProgress({...enroll(),answers:{vision:{summary:"x",incomingId:ids[2]},resources:{summary:"y",incomingId:ids[2]}}}),/INVALID_PROGRESS/);
});
test("reviewed answer does not become email content, and focus can be refined", () => {
  const p = applyProgressCommand(enroll(),{...answer(1),summary:"PRIVATE TEST INPUT",focus:"service_business"},evidence(1));
  assert.equal(p.focus,"service_business");
  assert.doesNotMatch(JSON.stringify(draftForProgress(p)),/PRIVATE TEST INPUT/);
});

test("store and authenticated route preserve validation-only, encrypted, draft-only boundary", () => {
  const store = readFileSync("src/lib/executive-agent/skipper-entrepreneur-progress-store.ts","utf8");
  const route = readFileSync("src/app/api/admin/executive-agent/skipper/entrepreneur-roadmap/progress/route.ts","utf8");
  assert.match(store,/VERCEL_ENV === "preview"/);
  assert.match(store,/SELECT DATABASE\(\)/);
  assert.match(store,/!== "skipper_validation"/);
  assert.match(store,/encryptSkipperCorrespondence\(JSON.stringify\(next\)/);
  assert.match(store,/REVISION_CONFLICT/);
  assert.match(store,/p\.suppressedAt IS NULL/);
  assert.match(store,/THREAD_ADDRESS_MATCH/);
  assert.match(route,/getExecutiveAdminUserId/);
  assert.match(route,/ORIGIN_REJECTED/);
  assert.doesNotMatch(store + route,/messages\/send|reserveSkipperSend|executeAutomaticSkipperRegistration|UPDATE skipper_incoming_reply_queue/);
});
