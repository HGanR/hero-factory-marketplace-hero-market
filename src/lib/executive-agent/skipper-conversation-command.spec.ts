import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSkipperConversationCommand } from "./skipper-conversation-command";
import { dispatchSkipperConversationCommand, type ConversationDependencies, type ConversationSnapshot } from "./skipper-conversation-dispatch";

const exact = "Hey Skipper, let's go ahead and do a reach out campaign on the pending accounts. I'm authorizing you to do outreach for the next 72 hours. When a response comes in, you can notify me and respond.";
const future = "Skipper, I authorize you to contact newly enrolled registrations for the next 72 hours.";
const id = "11111111-1111-4111-8111-111111111111";
const audit = "22222222-2222-4222-8222-222222222222";
const snapshot: ConversationSnapshot = {
  authorizations: [
    { workflow: "registration_outreach", status: "not_authorized", executiveOwnershipConfirmed: false, authorization: null },
    { workflow: "incoming_reply", status: "not_authorized", executiveOwnershipConfirmed: false, authorization: null }
  ],
  executionFlags: { automaticCorrespondence: true, autonomousCorrespondence: true, emailVerification: true, scheduler: false, outreachSend: true }
};
function fixture(overrides: Partial<ConversationDependencies> = {}) {
  const calls: unknown[] = [];
  const deps: ConversationDependencies = {
    liveGovernance: true, registrationDeliveryConfigured: true,
    readStatus: async () => { calls.push("status"); return snapshot; },
    readCounts: async () => { calls.push("counts"); return { pending: 20, total: 74, today: 3, approved: 54, verifiedEligible: 8, queuedEligible: 6, matchedResponses: 2, contacted: 4, generatedAt: "2026-12-25T00:00:00.000Z" }; },
    commit: async decision => { calls.push(decision); return { requestId: id, auditId: audit, expiresAfter: 1890000000 }; },
    ...overrides
  };
  return { calls, deps };
}
function command(prompt: string) { const result = parseSkipperConversationCommand(prompt); assert.ok(result); return result; }

test("recognizes the executive's pending account campaign instruction and all three goals", () => {
  assert.deepEqual(command(exact), { kind: "grant", audience: "pending_accounts", durationHours: 72, replies: true, notify: true });
});
test("recognizes spoken seventy-two and three days", () => {
  assert.equal((command(exact.replace("72 hours","seventy-two hours")) as {durationHours:number}).durationHours,72);
  assert.equal((command(exact.replace("72 hours","3 days")) as {durationHours:number}).durationHours,72);
});
test("pending campaign needs explicit authorization", () => {
  assert.equal(command("Start an outreach campaign for pending accounts for 72 hours").kind,"clarify");
});
for (const prompt of [
  exact.replace("72 hours","721 hours"),
  exact.replace("72 hours","0 hours"),
  exact.replace("72 hours","72 hours or 24 hours"),
  exact.replace("72 hours","-72 hours"),
  exact.replace("72 hours","1.5 hours"),
  "If " + exact,
  'Someone said "' + exact + '"',
  "Do not " + exact,
  exact + "?"
]) test("rejects unsafe or ambiguous intent: " + prompt.slice(0,70), () => {
  assert.equal(command(prompt).kind,"clarify");
});
test("does not hijack existing non-correspondence modules", () => {
  assert.equal(parseSkipperConversationCommand("How many agents are ready for work?"), null);
  assert.equal(parseSkipperConversationCommand("Show new registrations"), null);
  assert.equal(parseSkipperConversationCommand("How many pending accounts?"), null);
  assert.equal(parseSkipperConversationCommand("Draft an email to person@example.com"), null);
});
test("strict explicit new-enrollment grant", () => {
  assert.deepEqual(command(future), {kind:"grant",audience:"future_enrollments",durationHours:72,replies:false,notify:false});
  assert.equal(command(future + " Also contact a different recipient.").kind,"clarify");
});
test("direct control is scoped to the two existing standing workflows", () => {
  assert.deepEqual(command("Skipper, suspend all correspondence."), {kind:"control",action:"suspend",workflows:["registration_outreach","incoming_reply"]});
  assert.deepEqual(command("Skipper, revoke incoming replies."), {kind:"control",action:"revoke",workflows:["incoming_reply"]});
  assert.equal(command("Could you suspend all correspondence?").kind,"clarify");
});
test("pending campaign preview reads only the actual audience counts", async () => {
  const {deps,calls} = fixture({liveGovernance:false});
  const result = await dispatchSkipperConversationCommand(command(exact),deps,false);
  assert.equal(result.status, "preview");
  assert.match(result.answer,/72-hour.*existing pending accounts.*replies.*notifications/);
  assert.match(result.answer,/Pending accounts: 20.*Total registered: 74/);
  assert.deepEqual(calls,["counts"]);
});
test("dry run never writes even with live configuration", async () => {
  const {deps,calls} = fixture();
  assert.equal((await dispatchSkipperConversationCommand(command(future),deps,true)).status,"preview");
  assert.deepEqual(calls,[]);
});
test("pending cohort request never creates a partial or broad standing grant", async () => {
  const {deps,calls} = fixture();
  const result = await dispatchSkipperConversationCommand(command(exact),deps,false);
  assert.equal(result.status,"blocked");
  assert.match(result.answer,/No partial grant/);
  assert.deepEqual(calls,["status","counts"]);
});
test("actual supported future grant invokes exactly one journal decision", async () => {
  const {deps,calls} = fixture();
  const result = await dispatchSkipperConversationCommand(command(future),deps,false);
  assert.equal(result.status,"committed");
  assert.deepEqual(calls,["status",{workflow:"registration_outreach",action:"grant",expectedAuthorityGeneration:null,durationHours:72}]);
  assert.deepEqual(result.receipts,[{requestId:id,auditId:audit,expiresAfter:1890000000}]);
});
test("no grant when delivery configuration is disabled", async () => {
  const {deps,calls} = fixture({registrationDeliveryConfigured:false});
  assert.equal((await dispatchSkipperConversationCommand(command(future),deps,false)).status,"blocked");
  assert.deepEqual(calls,["status"]);
});
test("status is read only and reports verified counts not fabricated runs", async () => {
  const {deps,calls} = fixture();
  const result = await dispatchSkipperConversationCommand(command("Skipper, give me an outreach status report."),deps,false);
  assert.equal(result.status,"reported");
  assert.match(result.answer,/Pending accounts: 20/);
  assert.match(result.answer,/Matched incoming messages stored for pending accounts: 2/);
  assert.deepEqual(calls,["status","counts"]);
});
test("authority lookup failure fails closed before any journal dispatch", async () => {
  const {deps,calls} = fixture({readStatus:async()=>{throw new Error("offline");}});
  assert.equal((await dispatchSkipperConversationCommand(command(future),deps,false)).status,"blocked");
  assert.deepEqual(calls,[]);
});
test("interrupted committed outcome is not retried and preserves request identity", async () => {
  let attempts=0;
  const {deps} = fixture({commit:async()=>{attempts++;throw Object.assign(new Error("lost"),{requestId:id});}});
  const result = await dispatchSkipperConversationCommand(command(future),deps,false);
  assert.equal(result.status,"unconfirmed");
  assert.equal(attempts,1);
  assert.match(result.answer,new RegExp(id));
});
test("suspend targets only verified current generations and halts on uncertainty",async()=>{
  const current: ConversationSnapshot = {...snapshot,authorizations:[
    {workflow:"registration_outreach",status:"active",executiveOwnershipConfirmed:true,authorization:{authorityGeneration:id,expiresAfter:1890000000}},
    {workflow:"incoming_reply",status:"active",executiveOwnershipConfirmed:true,authorization:{authorityGeneration:audit,expiresAfter:1890000000}}
  ]};
  const calls:unknown[]=[];
  const {deps}=fixture({readStatus:async()=>current,commit:async d=>{calls.push(d);throw new Error("unknown");}});
  assert.equal((await dispatchSkipperConversationCommand(command("suspend all correspondence"),deps,false)).status,"unconfirmed");
  assert.deepEqual(calls,[{workflow:"registration_outreach",action:"suspend",expectedAuthorityGeneration:id}]);
});
test("conflicting standing grant cannot be replaced by conversational repetition", async () => {
  const active:ConversationSnapshot={...snapshot,authorizations:[{workflow:"registration_outreach",status:"active",executiveOwnershipConfirmed:true,authorization:{authorityGeneration:id,expiresAfter:1890000000}}]};
  const {deps,calls}=fixture({readStatus:async()=>active});
  assert.equal((await dispatchSkipperConversationCommand(command(future),deps,false)).status,"blocked");
  assert.deepEqual(calls,[]);
});


test("exact reported orchestration prompt recognizes pending registered accounts without asking for an audience", async () => {
  const prompt = "Skipper, I'm authorizing you to conduct email outreach to all pending registered accounts for the next 72 hours. Respond to their questions based on their individual needs and notify me when responses are received.";
  const parsed = command(prompt);
  assert.deepEqual(parsed, {kind:"grant",audience:"pending_accounts",durationHours:72,replies:true,notify:true});
  const {deps,calls}=fixture({liveGovernance:false});
  const outcome=await dispatchSkipperConversationCommand(parsed,deps,false);
  assert.equal(outcome.status,"preview");
  assert.match(outcome.answer,/72-hour.*existing pending accounts/);
  assert.match(outcome.answer,/Pending accounts: 20/);
  assert.doesNotMatch(outcome.answer,/which audience/i);
  assert.deepEqual(calls,["counts"]);
});

test("missing optional correspondence evidence preserves actual registration totals, not fabricated zeros",async()=>{
  const {deps,calls}=fixture();
  const outcome=await dispatchSkipperConversationCommand(command(exact),{...deps,readCounts:async()=>({
    total:20,today:0,pending:20,approved:0,verifiedEligible:null,queuedEligible:null,matchedResponses:null,contacted:null,generatedAt:"2026-12-25T00:00:00.000Z"
  })},true);
  assert.match(outcome.answer,/Pending accounts: 20/);
  assert.match(outcome.answer,/New registrations today \(UTC\): 0/);
  assert.match(outcome.answer,/outreach preflight: unavailable/);
  assert.deepEqual(calls,[]);
});
test("unavailable registration data does not claim a zero audience or dispatch a write",async()=>{
  const {deps,calls}=fixture({readCounts:async()=>{throw new Error("offline")}});
  const outcome=await dispatchSkipperConversationCommand(command(exact),deps,true);
  assert.match(outcome.answer,/counts could not be verified/);
  assert.doesNotMatch(outcome.answer,/Pending accounts: 0/);
  assert.deepEqual(calls,[]);
});
