const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const compiled=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/workforce/workforce-campaign-specialist-eligibility.ts"),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const FLAG="SKIPPER_CAMPAIGN_SPECIALIST_VERIFICATION_ENABLED";
const ID="11111111-1111-4111-8111-111111111111";
function harness(o={}){
 const env={ADMIN_USERNAME:"executive",[FLAG]:"true",...o.env};
 const controller=new AbortController(),calls=[];
 const boundary=s=>{calls.push(s);o.boundary?.(s,env,controller);};
 const governance={agentId:ID,adminUserId:1,creationApprovalId:"creation",activationApprovalId:"activation",lifecycleStatus:"active",revision:2,...o.governance};
 const row={agentId:ID,ownerId:1,governance,...o.row};
 let count=0;
 const db={select(){return {from(){return this;},innerJoin(){return this;},where(){return this;},limit(n){assert.equal(n,2);const result=()=>{boundary(++count===1?"read":"confirm");return count===1?(o.rows??[row]):(o.confirmed??[{...row,governance:{...governance,...o.changed}}]);};return o.locked?{async for(mode){assert.equal(mode,"update");boundary("lock");return result();}}:Promise.resolve(result());}};}};
 const deps={
 "server-only":{},"drizzle-orm":{eq:(a,b)=>[a,b]},
 "@/lib/db/schema":{aiAgents:{id:"id",userId:"userId"}},
 "./workforce-governance-schema":{skipperWorkforceGovernance:Object.fromEntries(Object.keys(governance).map(k=>[k,k]))},
 "./workforce-identity":{isWorkforceAgentId:x=>x===ID},
 "./workforce-runtime-authority":{evaluateWorkforceRuntimeAuthority(i,l){boundary("lifecycle");assert.equal(i.agentId,ID);assert.equal(i.adminUserId,1);return {decision:l.record.lifecycleStatus==="active"&&l.record.adminUserId===1&&!o.lifecycleDenied?"allow-governed-lifecycle":"deny"};}},
 "./workforce-activation-reader":{async readWorkforceActivationEvidence(d,g,locked){assert.equal(locked,!!o.locked);assert.equal(d,db);assert.ok(Object.isFrozen(g));boundary("evidence");return {verified:!o.evidenceDenied,reason:o.evidenceReason??"activation-evidence-verified"};}}
 };
 const mod={exports:{}};
 new Function("require","module","exports","process",compiled)(id=>{if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},mod,mod.exports,{env});
 return {calls,run:()=>mod.exports.verifyCampaignSpecialistEligibility(db,o.adminId??1,o.agentId??ID,controller.signal,!!o.locked)};
}
test("active owned specialist with verified approval yields restricted evidence",async()=>{const h=harness();const r=await h.run();assert.equal(r.activationEvidenceVerified,true);assert.equal(r.lifecycleVerified,true);assert.equal(r.revision,2);assert.ok(Object.isFrozen(r));for(const k of ["executionAuthorized","customerDataAccessAuthorized","delegationAuthorized","transmissionAuthorized"])assert.equal(r[k],false);assert.deepEqual(h.calls,["read","lifecycle","evidence","confirm"]);});
for(const o of [{env:{[FLAG]:"false"}},{env:{ADMIN_USERNAME:""}},{adminId:0},{adminId:1.5},{adminId:2147483648},{agentId:"foreign"}])test("reject invalid input "+JSON.stringify(o),async()=>{const h=harness(o);assert.equal(await h.run(),null);assert.deepEqual(h.calls,[]);});
for(const o of [{rows:[]},{rows:[{},{}]},{row:{ownerId:2}},{row:{agentId:"foreign"}},{governance:{adminUserId:2}},{governance:{lifecycleStatus:"suspended"}},{lifecycleDenied:true},{evidenceDenied:true},{evidenceReason:"unexpected"},{confirmed:[]},{confirmed:[{},{}]},{changed:{revision:3}},{changed:{activationApprovalId:"other"}},{changed:{lifecycleStatus:"retired"}}])test("reject invalid evidence "+JSON.stringify(o),async()=>{assert.equal(await harness(o).run(),null);});
for(const stage of ["read","evidence","confirm"]){
 test("revocation at "+stage,async()=>{await assert.rejects(harness({boundary(s,e){if(s===stage)e[FLAG]="false";}}).run());});
 test("cancellation at "+stage,async()=>{await assert.rejects(harness({boundary(s,e,c){if(s===stage)c.abort();}}).run());});
}

test("dispatch locks both eligibility reads and activation evidence",async()=>{const h=harness({locked:true});assert.equal((await h.run()).activationEvidenceVerified,true);assert.deepEqual(h.calls,["lock","read","lifecycle","evidence","lock","confirm"]);});
