const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const ts=require("typescript");
const candidate={memberId:7,recipientEmail:"member@example.test",subject:"Welcome",bodyText:"Hello",purpose:"initial_outreach"};
function setup(overrides={}) {
 const calls=[];
 const defaults={
  autonomousRegistrationEnabled:()=>true,
  listAutonomousRegistrationCandidates:async()=>[candidate,candidate],
  claimAutonomousRegistration:async()=>({claimId:"claim",authorizedBy:1}),
  executeAutomaticSkipperRegistration:async(ctx,payload)=>{calls.push(["execute",ctx,payload]);return {ok:true,data:{reservationId:"reservation"}}},
  finalizeOwnedSkipperRegistrationClaim:async()=>true,
  reviewOwnedSkipperRegistrationClaim:async()=>{calls.push(["review"])}
 };
 const mocks={...defaults,...overrides};
 const source=fs.readFileSync(path.join(__dirname,"../../src/lib/executive-agent/skipper-autonomous-registration-delivery.ts"),"utf8");
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const module={exports:{}};
 vm.runInNewContext(outputText,{module,exports:module.exports,require:(id)=>id==="server-only"?{}:mocks});
 return {run:module.exports.deliverAutonomousSkipperRegistration,calls};
}
test("worker disabled does not query or transmit",async()=>{
 const {run,calls}=setup({autonomousRegistrationEnabled:()=>false,listAutonomousRegistrationCandidates:()=>{throw Error("unexpected query")}});
 assert.equal((await run()).sent,0);assert.equal(calls.length,0);
});
test("unclaimed recipients never reach executor",async()=>{
 const {run,calls}=setup({claimAutonomousRegistration:async()=>null});
 assert.equal((await run()).blocked,2);assert.equal(calls.length,0);
});
test("explicit autonomous mode and one message per invocation",async()=>{
 const {run,calls}=setup();
 assert.equal((await run()).sent,1);assert.equal(calls.length,1);
 assert.equal(calls[0][1].authorityMode,"autonomous");
 assert.equal(calls[0][1].registrationClaimId,"claim");
 assert.equal(calls[0][2],candidate);
});
test("uncertain send is reviewed, never repeated",async()=>{
 const {run,calls}=setup({executeAutomaticSkipperRegistration:async()=>{throw Error("unknown delivery")}});
 const result=await run();assert.equal(result.review,1);assert.equal(result.sent,0);assert.equal(calls.length,1);
});
