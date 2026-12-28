const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),crypto=require("node:crypto");
function load(file,deps,env){
 const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"../../"+file),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const m={exports:{}};new Function("require","module","exports","process",code)(id=>{if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},m,m.exports,{env});return m.exports;
}
const secret="synthetic-scheduler-secret-not-a-production-key";
function fixture(o={}){
 const env={SKIPPER_COMMERCIAL_SCHEDULER_SECRET:secret,...o.env},calls=[],controller=new AbortController();
 const diag=load("src/lib/executive-agent/skipper-commercial-scheduler.ts",{"server-only":{}},env);
 const route=load("src/app/api/cron/skipper-commercial/route.ts",{
  "next/server":{NextResponse:{json:(body,opts)=>new Response(JSON.stringify(body),opts)}},"node:crypto":crypto,
  "@/lib/executive-agent/skipper-commercial-scheduler":diag,
  "@/lib/executive-agent/skipper-commercial-execution":{async runSkipperCommercialExecution(s){assert.equal(s,controller.signal);calls.push("execute");if(o.failure)throw Error("private provider info");return {status:o.status??"completed",replySentCount:1};}},
  "@/lib/executive-agent/skipper-commercial-reconciliation":{async inspectSkipperCommercialReconciliation(s){assert.equal(s,controller.signal);calls.push("reconcile");return {reconciliationOnly:true};}}
 },env);
 return {calls,env,controller,route,post:(query="",auth="Bearer "+secret)=>route.POST({nextUrl:new URL("https://example.test/api/cron/skipper-commercial"+query),headers:new Headers({Authorization:auth}),signal:controller.signal})};
}
test("diagnostics report new independent flags without asserting runtime readiness or sending",async()=>{
 const f=fixture(),r=await f.post();assert.equal(r.status,200);const b=await r.json();
 assert.equal(b.configuration.campaignIncomingSuppression,false);assert.equal(b.configuration.campaignReplyStage,false);assert.equal(b.configuration.campaignExecutiveNotifications,false);
 assert.equal(b.executionAvailable,false);assert.equal(b.readinessRequiresRuntimeVerification,true);assert.deepEqual(f.calls,[]);
 assert.match(r.headers.get("Cache-Control"),/no-store/);assert.doesNotMatch(JSON.stringify(b),/synthetic-scheduler-secret/);
});
test("configured flags are not live readiness or authority",async()=>{
 const f=fixture({env:{SKIPPER_PENDING_CAMPAIGN_EXECUTION_ENABLED:"true",SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED:"true",SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED:"true",SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED:"true",SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED:"true"}});
 const b=await (await f.post()).json();for(const name of ["campaignExecution","campaignProviderExecution","campaignIncomingSuppression","campaignReplyStage","campaignExecutiveNotifications"])assert.equal(b.configuration[name],true);
 assert.equal(b.executionAvailabilityVerified,false);assert.deepEqual(f.calls,[]);
});
for(const auth of ["","Bearer incorrect","basic "+secret,"Bearer "+secret+"x"])test("no scheduler execution with invalid authentication "+auth.slice(0,12),async()=>{
 const f=fixture({env:{SKIPPER_COMMERCIAL_SCHEDULER_ENABLED:"true",SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED:"true"}});
 assert.equal((await f.post("?mode=execute",auth)).status,401);assert.deepEqual(f.calls,[]);
});
for(const env of [{},{SKIPPER_COMMERCIAL_SCHEDULER_ENABLED:"true"},{SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED:"true"}])test("both existing HTTP scheduler gates required "+JSON.stringify(env),async()=>{
 const f=fixture({env});assert.equal((await f.post("?mode=execute")).status,503);assert.deepEqual(f.calls,[]);
});
const enabled={SKIPPER_COMMERCIAL_SCHEDULER_ENABLED:"true",SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED:"true"};
for(const [status,http] of [["completed",200],["deferred",200],["review",503],["busy",409],["disabled",503]])test("authenticated explicit execute forwards one guarded result "+status,async()=>{
 const f=fixture({env:enabled,status});const r=await f.post("?mode=execute");assert.equal(r.status,http);assert.equal((await r.json()).status,status);assert.deepEqual(f.calls,["execute"]);
});
test("execution errors are redacted and never retried",async()=>{
 const f=fixture({env:enabled,failure:true});const r=await f.post("?mode=execute");assert.equal(r.status,503);
 assert.deepEqual(await r.json(),{ok:false,error:"SKIPPER_SCHEDULER_UNAVAILABLE"});assert.deepEqual(f.calls,["execute"]);
});
test("duplicate operation selectors cannot call the scheduler",async()=>{
 const f=fixture({env:enabled});assert.equal((await f.post("?mode=execute&mode=execute")).status,400);assert.deepEqual(f.calls,[]);
});
test("reconciliation remains a separate read-only route operation",async()=>{
 const f=fixture();assert.equal((await f.post("?mode=reconciliation")).status,200);assert.deepEqual(f.calls,["reconcile"]);
});
test("pre-cancelled execute never invokes scheduler",async()=>{
 const f=fixture({env:enabled});f.controller.abort();assert.equal((await f.post("?mode=execute")).status,503);assert.deepEqual(f.calls,[]);
});
test("commercial endpoint has no GET worker or configured automatic cron",()=>{
 const f=fixture();assert.equal(f.route.GET,undefined);
 // The deployed project currently has only the registration-only cron;
 // commercial execution remains an authenticated explicit POST.
 const config=JSON.parse(fs.readFileSync(path.resolve(__dirname,"../../vercel.json"),"utf8"));
 assert.equal(config.git.deploymentEnabled,false);assert.ok(!config.crons.some(x=>x.path==="/api/cron/skipper-commercial"));
});
