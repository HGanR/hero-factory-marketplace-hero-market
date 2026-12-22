import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseMemberId,parseMembers,parseReplies,parseProgressSnapshot,suggestedAgentNames } from "./skipper-entrepreneur-panel-state";
import { createEntrepreneurRoadmapDraft } from "./skipper-entrepreneur-roadmap";
import { EXECUTIVE_COMMAND_PROMPTS, resolveExecutiveCommandPromptFromVoice } from "./executive-command-prompts";
test("member IDs and directory payloads are bounded",()=>{
  assert.equal(parseMemberId("123"),123);
  for(const s of ["","0","-1","1e2","2147483648","01"])assert.equal(parseMemberId(s),null);
  assert.deepEqual(parseMembers({draftOnly:true,members:[{memberId:1,username:"member",hasProgress:true}]}),[{memberId:1,username:"member",hasProgress:true}]);
  assert.equal(parseMembers({draftOnly:false,members:[]}),null);
});
test("reply directory rejects mismatched selected member",()=>{
  const result={draftOnly:true,memberId:3,replies:[{incomingId:"a".repeat(64),receivedAt:1234}]};
  assert.equal(parseReplies(result,2),null);
  assert.equal(parseReplies(result,3)?.length,1);
});
test("preview validates current stage and reviewed profile",()=>{
  const draft=createEntrepreneurRoadmapDraft({participation:"confirmed",answers:{vision:"A recording service"}});
  const sample={draftOnly:true,revision:2,roadmap:draft,profile:{focus:"creative",reviewedAnswers:[{stage:"vision",summary:"A recording service"}]}};
  assert.equal(parseProgressSnapshot(sample)?.roadmap?.stage,"resources");
  assert.equal(parseProgressSnapshot({...sample,roadmap:{...draft,stage:"launch"}}),null);
  assert.equal(parseProgressSnapshot({...sample,profile:{...sample.profile,reviewedAnswers:[{stage:"offer",summary:"wrong"}]}}),null);
  assert.equal(parseProgressSnapshot({...sample,draftOnly:false}),null);
});
test("blocked snapshots retain revision but cannot display a draft",()=>{
  assert.deepEqual(parseProgressSnapshot({draftOnly:true,revision:5,roadmap:null,blockedReason:"CONSENT_UNAVAILABLE"}),{draftOnly:true,revision:5,roadmap:null,profile:null,blockedReason:"CONSENT_UNAVAILABLE"});
  assert.equal(parseProgressSnapshot({draftOnly:true,revision:5,roadmap:createEntrepreneurRoadmapDraft({participation:"confirmed",answers:{}}),blockedReason:"CONSENT_CHANGED"}),null);
});
test("agent recommendations are deduplicated and never generated for unrelated service",()=>{
  assert.deepEqual(suggestedAgentNames(["Business Growth","Business Growth","Recording Studio"]),["Bentley — Revenue OS"]);
});
test("registry and HUD route entrepreneurial development to its own module",()=>{
  assert.equal(EXECUTIVE_COMMAND_PROMPTS.filter(p=>p.id==="entrepreneurial_development").length,1);
  assert.equal(resolveExecutiveCommandPromptFromVoice("open entrepreneur roadmap"),"entrepreneurial_development");
  const hud=readFileSync("src/components/executive-admin/ExecutiveCommandHudContent.tsx","utf8");
  assert.match(hud,/case "entrepreneurial_development":\s*return <SkipperEntrepreneurDevelopmentPanel/);
});
test("directory and UI do not bypass verified isolation, consent, or mail controls",()=>{
  const directory=readFileSync("src/lib/executive-agent/skipper-entrepreneur-directory.ts","utf8");
  const panel=readFileSync("src/components/executive-admin/SkipperEntrepreneurDevelopmentPanel.tsx","utf8");
  const route=readFileSync("src/app/api/admin/executive-agent/skipper/entrepreneur-roadmap/directory/route.ts","utf8");
  assert.match(directory,/SELECT DATABASE\(\)/);
  assert.match(directory,/!== "skipper_validation"/);
  assert.match(directory,/p\.suppressedAt IS NULL/);
  assert.match(directory,/THREAD_ADDRESS_MATCH/);
  assert.match(directory,/n\.emailType = 'SKIPPER_OUTREACH'/);
  assert.match(route,/getExecutiveAdminUserId/);
  assert.match(route,/ORIGIN_REJECTED/);
  assert.match(panel,/memberConfirmed:true/);
  assert.match(panel,/reviewed:true/);
  assert.match(panel,/current\.revision/);
  assert.doesNotMatch(panel+directory,/messages\/send|reserveSkipperSend|bodyEncrypted|localStorage|sessionStorage/);
});
