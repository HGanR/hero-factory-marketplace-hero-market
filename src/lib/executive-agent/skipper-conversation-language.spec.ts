import { test } from "node:test";
import assert from "node:assert/strict";
import { interpretSkipperCorrespondence as understand, isSkipperCorrespondenceCandidate as candidate, readCorrespondencePlan, recoverSkipperCorrespondenceContext } from "./skipper-conversation-language";
import { dispatchSkipperConversationCommand, type ConversationDependencies } from "./skipper-conversation-dispatch";

const phrasings = [
  "Skipper, get in touch with everyone waiting for account approval for three days. Answer their questions and keep me updated.",
  "Reach out to people who have already signed up for the next seventy-two hours. Respond to them and notify me.",
  "Please follow up with unapproved members for 3 days, reply to them and report back.",
  "You have my permission to email the existing registered participants for 72 hours, respond to their replies and keep me informed.",
  "Hey Skipper, let's touch base with those awaiting approval for the next three days and handle their responses. Let me know when they reply."
];
for (const wording of phrasings) test("understands: "+wording,()=>{
  assert.equal(candidate(wording),true);
  const result=understand(wording);
  assert.ok(result);
  assert.equal(result.direct,false);
  assert.deepEqual(result.plan,{audience:"pending_accounts",durationHours:72,replies:true,notify:true});
});
test("conversational duration and notification additions preserve previous plan",()=>{
  const first=understand("Contact everyone waiting for account approval.");
  assert.ok(first?.plan);
  assert.equal(first.command.kind,"clarify");
  const second=understand("Go ahead and handle that for the next three days",first.plan);
  assert.deepEqual(second?.plan,{audience:"pending_accounts",durationHours:72,replies:false,notify:false});
  const third=understand("Also keep me informed",second!.plan);
  assert.deepEqual(third?.plan,{audience:"pending_accounts",durationHours:72,replies:false,notify:true});
  const fourth=understand("And respond to their questions",third!.plan);
  assert.equal(fourth?.plan?.replies,true);
  assert.equal(fourth?.direct,false);
});
test("no context can invent an audience",()=>{
  assert.equal(understand("Go ahead and handle that for the next three days"),null);
  assert.equal(understand("Yes"),null);
});
test("preserves the original exact independently bounded governance grammar",()=>{
  assert.equal(understand("Skipper, I authorize you to contact newly enrolled registrations for the next 72 hours.")?.direct,true);
  const future=understand("Please contact new registrations for three days.");
  assert.equal(future?.direct,false);
  assert.equal(future?.plan?.audience,"future_enrollments");
});
test("unrelated agent instructions and private trust requests remain outside correspondence routing",()=>{
  for(const s of ["How many agents are ready for work?","Create an agent for the building","Show pending accounts","Prepare a private trust for a client","Draft an email to person@example.com"]) {
    assert.equal(candidate(s),false);
    assert.equal(understand(s),null);
  }
});
test("never accept an ambiguous or conditional duration",()=>{
  for(const s of ["Contact pending accounts for 3 days or 4 days","Contact pending accounts for -3 days","Contact pending accounts for 1.5 days","Contact pending accounts for 31 days","If I say contact pending accounts for 3 days","Don't reach out to pending accounts for three days"]) {
    const result=understand(s);
    assert.equal(result?.command.kind,"clarify",s);
    assert.equal(result?.direct,false,s);
  }
});
test("only valid structured plans can be recovered",()=>{
  assert.equal(readCorrespondencePlan({audience:"all_customers",durationHours:72,replies:true,notify:true}),null);
  assert.equal(readCorrespondencePlan({audience:"pending_accounts",durationHours:900,replies:true,notify:true}),null);
  assert.equal(readCorrespondencePlan({audience:"pending_accounts",durationHours:72,replies:"yes",notify:true}),null);
});
test("model-proposed audience is advisory, with duration taken from utterance",()=>{
  const result=understand("Send an outreach campaign to our participants for three days",null,{audience:"pending_accounts",durationHours:1,replies:false,notify:false});
  assert.equal(result?.direct,false);
  assert.equal(result?.plan?.durationHours,72);
});
test("contextual authorization and model suggestions cannot dispatch a live journal write",async()=>{
  const calls:string[]=[];
  const deps:ConversationDependencies={liveGovernance:true,registrationDeliveryConfigured:true,readStatus:async()=>{calls.push("status");throw Error("unexpected")},readCounts:async()=>{calls.push("counts");throw Error("unexpected")},commit:async()=>{calls.push("commit");throw Error("unexpected")}};
  const start=understand("Contact new enrollments.")!;
  const next=understand("You have my permission for three days",start.plan)!;
  assert.equal(next.direct,false);
  const outcome=await dispatchSkipperConversationCommand(next.command,deps,!next.direct);
  assert.equal(outcome.status,"preview");
  assert.deepEqual(calls,[]);
});


test("stale, mismatched, future and non-correspondence history cannot recover context",()=>{
  const now=1900000000000;
  const plan={audience:"pending_accounts",durationHours:72,replies:true,notify:true} as const;
  const row={id:"latest",createdAt:new Date(now-60000),plannerMetaJson:JSON.stringify({voiceOperationalData:{correspondenceCommand:true,correspondencePlan:plan}})};
  assert.deepEqual(recoverSkipperCorrespondenceContext(row,"latest",now),plan);
  assert.equal(recoverSkipperCorrespondenceContext(row,"another-turn",now),null);
  assert.equal(recoverSkipperCorrespondenceContext(row,"latest",now+600001),null);
  assert.equal(recoverSkipperCorrespondenceContext({...row,createdAt:new Date(now+1)},"latest",now),null);
  assert.equal(recoverSkipperCorrespondenceContext({...row,plannerMetaJson:"{}"},"latest",now),null);
  assert.equal(candidate("How many agents are ready for work?",true),false);
  assert.equal(understand("How many agents are ready for work?",plan),null);
});


test("polite wording and terse answers need no scripted phrase",()=>{
  const first=understand("Could you email our participants?");
  assert.ok(first?.plan);
  assert.equal(first.plan.audience,null);
  const second=understand("Existing pending accounts",first.plan);
  assert.equal(second?.plan?.audience,"pending_accounts");
  const third=understand("three days",second!.plan);
  assert.equal(third?.plan?.durationHours,72);
  assert.equal(third?.direct,false);
});
test("switching audience does not inherit the prior duration or reply permissions",()=>{
  const previous={audience:"pending_accounts",durationHours:72,replies:true,notify:true} as const;
  const result=understand("Newly enrolled registrations",previous);
  assert.deepEqual(result?.plan,{audience:"future_enrollments",durationHours:null,replies:false,notify:false});
});


test("pending registered accounts is an explicit audience in both voice and typed wording",()=>{
  for (const s of [
    "Skipper, I'm authorizing you to conduct email outreach to all pending registered accounts for the next 72 hours. Respond to their questions based on their individual needs and notify me when responses are received.",
    "Please message all pending registered accounts for three days",
    "Reach out to everyone awaiting account approval for seventy-two hours"
  ]) {
    const result=understand(s);
    assert.equal(result?.plan?.audience,"pending_accounts",s);
    assert.equal(result?.plan?.durationHours,72,s);
  }
});
test("simple request for all pending accounts asks only for missing duration",()=>{
  const result=understand("Skipper, message all pending accounts");
  assert.equal(result?.plan?.audience,"pending_accounts");
  assert.equal(result?.command.kind,"clarify");
  if(result?.command.kind==="clarify"){
    assert.equal(result.command.audience,"pending_accounts");
    assert.match(result.command.answer,/How long/);
    assert.doesNotMatch(result.command.answer,/Which audience/);
  }
});
test("mixed audiences still require clarification",()=>{
  const result=understand("Email all pending registered accounts and future enrollments for 72 hours");
  assert.equal(result?.command.kind,"clarify");
  assert.equal(result?.direct,false);
});
