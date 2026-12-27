const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const runId="11111111-1111-4111-8111-111111111111";
const source=fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/skipper-commercial-execution-store.ts"),"utf8");
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const good={status:"completed",stage:"finalizing",outcomeCode:"COMPLETED",synchronizedCount:1,registrationSentCount:0,replySentCount:0,reviewCount:0};
function fixture(o={}){
 const queries=[];let state={owner:o.acquire?null:runId,status:"running",outcomeCode:null};
 const deps={"server-only":{},"node:crypto":{randomUUID:()=>runId},"drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})},
 "./skipper-commercial-db":{withSkipperCommercialDb:fn=>fn({async transaction(cb){
  const w={...state};const tx={async execute(q){queries.push(q);const s=q.text.trim();
   if(s.startsWith("INSERT INTO skipper_commercial_scheduler_lock"))return [{affectedRows:1}];
   if(s.startsWith("UPDATE skipper_commercial_scheduler_lock")&&s.includes("ownerId IS NULL")){w.owner=runId;return [{affectedRows:1}];}
   if(s.startsWith("SELECT ownerId"))return [[{ownerId:w.owner}]];
   if(s.startsWith("SELECT 1 AS blocked")&&s.includes("FROM skipper_campaign_reply_queue")){
    if(o.unavailable)throw Error("Reply queue unavailable");
    return [Object.hasOwn(o,"replies")?o.replies:[]];
   }
   if(s.startsWith("INSERT INTO skipper_commercial_scheduler_runs"))return [{affectedRows:1}];
   if(s.startsWith("UPDATE skipper_commercial_scheduler_runs")){w.status=q.values[0];w.outcomeCode=q.values[6];return [{affectedRows:1}];}
   if(s.startsWith("UPDATE skipper_commercial_scheduler_lock")&&s.includes("ownerId = NULL")){w.owner=null;return [{affectedRows:1}];}
   throw Error("Unexpected query "+s);
  }};const r=await cb(tx);state=w;return r;
 }})},
 "./skipper-campaign-attempt-reconciliation":{async inspectLockedSkipperCampaignAttemptReconciliation(tx,id){return Object.freeze({runId:id,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedAttemptsPresent:!!o.attemptHold,ownershipReleaseAllowed:false,automaticRetryAllowed:false,transmissionAuthorized:false});}},
 "./skipper-campaign-incoming-scan-reconciliation":{async inspectLockedSkipperCampaignIncomingScanReconciliation(tx,id){return Object.freeze({runId:id,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedScansPresent:!!o.scanHold,currentRunReadyPresent:false,reconciliationEvidenceOnly:true,commitConfirmed:false,mailboxReadAuthorized:false,persistenceAuthorized:false,replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,recoveryAuthorized:false,ownershipReleaseAllowed:false,automaticRetryAllowed:false});}}
 };
 const mod={exports:{}};
 new Function("require","module","exports","process",code)(id=>{if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},mod,mod.exports,{env:{}});
 return {queries,get state(){return state;},finalize:r=>mod.exports.finalizeSkipperCommercialExecution(runId,r??good),acquire:()=>mod.exports.acquireSkipperCommercialExecution()};
}
test("clear journals and queues allow ordinary scheduler release",async()=>{const f=fixture();await f.finalize();assert.equal(f.state.owner,null);assert.match(f.queries[1].text,/status IN \('processing', 'review'\)[\s\S]*?FOR UPDATE/);});
for(const blocked of [1,"1"])test("processing or review reply forces durable review with flags off "+typeof blocked,async()=>{const f=fixture({replies:[{blocked}]});await assert.rejects(f.finalize(),/CAMPAIGN_REPLY_QUEUE_RECONCILIATION_REQUIRED/);assert.equal(f.state.owner,runId);assert.equal(f.state.status,"review");assert.equal(f.state.outcomeCode,"CAMPAIGN_REPLY_QUEUE_RECONCILIATION_REQUIRED");});
for(const replies of [null,undefined,{},[{}],[{blocked:0}],[{blocked:1},{blocked:1}]])test("malformed reply inspection never releases "+JSON.stringify(replies),async()=>{const f=fixture({replies});await assert.rejects(f.finalize(),/CAMPAIGN_REPLY_QUEUE_RECONCILIATION_UNAVAILABLE/);assert.equal(f.state.owner,runId);assert.equal(f.state.status,"running");});
test("missing queue never releases",async()=>{const f=fixture({unavailable:true});await assert.rejects(f.finalize(),/Reply queue unavailable/);assert.equal(f.state.owner,runId);});
test("explicit review needs no further inspections and retains lock",async()=>{const f=fixture({unavailable:true});await f.finalize({...good,status:"review"});assert.equal(f.state.status,"review");assert.equal(f.state.owner,runId);});
for(const [key,code] of [["attemptHold","CAMPAIGN_ATTEMPT_RECONCILIATION_REQUIRED"],["scanHold","CAMPAIGN_INCOMING_SCAN_RECONCILIATION_REQUIRED"]])test(key+" retains priority over reply queue",async()=>{const f=fixture({[key]:true,unavailable:true});await assert.rejects(f.finalize(),new RegExp(code));assert.equal(f.state.owner,runId);assert.equal(f.state.status,"review");});
test("active campaign reply blocks new scheduler acquisition and rolls back lock",async()=>{const f=fixture({acquire:true,replies:[{blocked:1}]});await assert.rejects(f.acquire(),/Commercial reconciliation required/);assert.equal(f.state.owner,null);assert.match(f.queries[2].text,/FROM skipper_campaign_reply_queue\s+WHERE status IN \('processing', 'review'\)/);});
test("clear acquisition succeeds",async()=>{const f=fixture({acquire:true});assert.equal(await f.acquire(),runId);assert.equal(f.state.owner,runId);});
