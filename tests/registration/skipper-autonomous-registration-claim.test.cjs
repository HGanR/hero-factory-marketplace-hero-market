const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const ts=require("typescript");
const generation="12345678-1234-4234-8234-123456789abc";
const grant={authorityGeneration:generation,authorizedBy:1,authorizedAfter:1,enrolledAfter:2};
function setup(options={}) {
 const calls=[];
 const env=Object.fromEntries(["SKIPPER_REGISTRATION_WORKER_ENABLED","SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED","SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED","SKIPPER_AUTONOMOUS_CORRESPONDENCE_ENABLED","SKIPPER_EMAIL_VERIFICATION_ENABLED","SKIPPER_OUTREACH_SEND_ENABLED"].map(x=>[x,"true"]));
 Object.assign(env,options.env);
 const deps={
  "server-only":{},
  "node:crypto":require("node:crypto"),
  "drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})},
  "./skipper-commercial-db":{withSkipperCommercialDb:async fn=>fn({execute:async q=>{calls.push(q);return options.rows===undefined?[{affectedRows:1}]:[options.rows]}})},
  "./skipper-authority-generation":{isSkipperAuthorityGeneration:x=>x===generation},
  "./skipper-autonomous-correspondence-authorization":{
   getActiveSkipperStandingAuthorization:async()=>options.grant===undefined?grant:options.grant,
   revalidateSkipperStandingAuthorization:async (...args)=>{calls.push(args);return options.revalidated===undefined?grant:options.revalidated}
  },
  "./skipper-registration-outreach-template":{SKIPPER_REGISTRATION_TEMPLATE:{subject:"Welcome",bodyText:"Hello",purpose:"initial_outreach"}}
 };
 const source=fs.readFileSync(path.join(__dirname,"../../src/lib/executive-agent/skipper-autonomous-registration-claim.ts"),"utf8");
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};
 vm.runInNewContext(code,{module,exports:module.exports,process:{env},require:id=>{if(!(id in deps))throw Error(id);return deps[id]}});
 return {api:module.exports,calls};
}
const candidate={memberId:7,recipientEmail:"member@example.test",subject:"Welcome",bodyText:"Hello",purpose:"initial_outreach"};
test("disabled worker cannot claim",async()=>{
 const {api,calls}=setup({env:{SKIPPER_REGISTRATION_WORKER_ENABLED:"false"}});
 assert.equal(await api.claimAutonomousRegistration(candidate),null);assert.equal(calls.length,0);
});
test("no standing grant or enrollment predating grant cannot claim",async()=>{
 for(const grant of [null,{authorizedAfter:3,enrolledAfter:2}]){
  const {api,calls}=setup({grant});assert.equal(await api.claimAutonomousRegistration(candidate),null);assert.equal(calls.length,0);
 }
});
test("atomic claim persists expected generation and rejects old queue records",async()=>{
 const {api,calls}=setup();const claimed=await api.claimAutonomousRegistration(candidate);
 assert.equal(claimed.authorizedBy,1);assert.ok(claimed.claimId);
 assert.match(calls[0].text,/q\.authorityGeneration = \?/);
 assert.match(calls[0].text,/q\.createdAt >= e\.enrolledAt/);
 assert.match(calls[0].text,/q\.claimId IS NULL/);
 assert.ok(calls[0].values.includes(generation));
});
test("revalidation uses persisted claim generation",async()=>{
 const {api,calls}=setup({rows:[{authorityGeneration:generation}]});
 assert.equal((await api.revalidateAutonomousRegistrationClaim(7,"claim","member@example.test")).authorityGeneration,generation);
 assert.equal(calls[1][3],generation);
 assert.match(calls[0].text,/q\.claimId = \?/);
});
test("missing or revoked generation never falls back to pilot",async()=>{
 for(const opts of [{rows:[]},{rows:[{authorityGeneration:null}]},{rows:[{authorityGeneration:generation}],revalidated:null}]){
  const {api}=setup(opts);assert.equal(await api.revalidateAutonomousRegistrationClaim(7,"claim","member@example.test"),null);
 }
});
