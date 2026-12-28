const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname,"../../src/lib/executive-agent");
const compiled = new Map();
function loader(mocks={},env={}) {
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const file = path.join(root,name+".ts");
    if (!compiled.has(file)) {
      const result = ts.transpileModule(fs.readFileSync(file,"utf8"),{
        compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true,
      });
      assert.equal(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
      compiled.set(file,result.outputText);
    }
    const mod={exports:{}};
    modules.set(name,mod);
    new Function("require","module","exports","process",compiled.get(file))(dep=>{
      if (Object.hasOwn(mocks,dep)) return mocks[dep];
      if(dep==="server-only")return {};
      if(dep==="node:crypto" || dep==="crypto" || dep==="zod")return require(dep);
      if(dep.startsWith("./")||dep.startsWith("../"))return load(path.posix.normalize(path.posix.join(path.posix.dirname(name),dep)));
      throw Error("Unexpected dependency "+dep);
    },mod,mod.exports,{env});
    return mod.exports;
  }
  return load;
}
const sql={sql:(strings,...values)=>({text:strings.reduce((a,p,i)=>a+p+(i<values.length?(values[i]?.text??"?"):""),""),values:values.flatMap(v=>v?.text?v.values:[v])})};
const REQUEST="11111111-1111-4111-8111-111111111111",GEN="22222222-2222-4222-8222-222222222222",
  AUDIT="33333333-3333-4333-8333-333333333333",RUN="44444444-4444-4444-8444-444444444444",
  CLAIM="55555555-5555-4555-8555-555555555555",AGENT="5a1f2026-6666-4666-8666-666666666666",
  CREATE="77777777-7777-4777-8777-777777777777",ACTIVATE="88888888-8888-4888-8888-888888888888";
const NOW=Math.floor(Date.now()/1000),HASH="f".repeat(64);
function grantHarness(o={}) {
  const calls=[],controller=new AbortController();
  const load=loader({"drizzle-orm":sql});
  const scope=Object.freeze({status:"selected",stage:"incoming_replies",scopeVerified:true,
    schedulerLockedInTransaction:true,commitConfirmed:false,repliesEnabled:true,notificationsEnabled:true,
    specialistConsultationAuthorized:false,fingerprintVersion:3,specialistConsultationEnabled:true,
    campaignRequestId:REQUEST,authorityGeneration:GEN,initialAuthorityGeneration:GEN,authorizedBy:1,
    authorizedAfter:NOW-60,expiresAt:NOW-60+3600,durationHours:1,...o.scope});
  const campaignScope={audience:"pending_accounts",durationHours:1,replies:true,notify:true,
    ...(!o.v2?{specialistConsultation:o.permission??true}:{}),...o.campaignScope};
  const input={requestId:REQUEST,adminUserId:1,workflow:"registration_outreach",action:"grant",
    rationale:"Executive reviewed outreach and specialist authority.",humanConfirmed:true,
    expectedAuthorityGeneration:null,durationHours:1,campaignScope};
  const fingerprint=load("skipper-governance-fingerprint").createGovernanceFingerprint(input);
  const journal={requestId:REQUEST,adminUserId:1,workflow:input.workflow,action:input.action,
    requestFingerprint:fingerprint,expectedAuthorityGeneration:null,status:"committed",auditId:AUDIT,
    resultingAuthorityGeneration:GEN,rejectionCode:null,createdAfter:NOW-61,resolvedAfter:NOW-59,databaseNow:NOW,...o.journal};
  const decision={...input,authorityKind:"campaign",campaignRequestId:REQUEST,requestFingerprint:fingerprint,...o.decision};
  const outcome={previous:null,current:{authorizedBy:1,authorizedAfter:NOW-60,expiresAfter:NOW-60+3600,
    authorityGeneration:GEN,suspendedAfter:null,revokedAfter:null,...o.outcome}};
  const audit={id:AUDIT,adminUserId:1,prompt:null,toolName:"skipper.autonomous.governance",
    actionType:"skipper_authority_grant",targetType:"skipper_standing_authorization",
    targetId:"registration_outreach",inputJson:JSON.stringify(decision),outputJson:JSON.stringify(outcome),
    approvalStatus:"executed",createdAfter:NOW-60,...o.audit};
  const tx={async execute(q){assert.match(q.text,/^\s*SELECT/);assert.match(q.text,/LIMIT 2 FOR UPDATE/);
    const stage=q.text.includes("FROM skipper_governance_requests")?"journal":"audit";
    calls.push(stage);o.boundary?.(stage,controller);assert.ok(q.values.includes(stage==="journal"?REQUEST:AUDIT));
    return [stage==="journal"?(o.journalRows??[journal]):(o.auditRows??[audit]),[]];}};
  return {calls,run:()=>load("skipper-campaign-reply-grant-evidence").inspectLockedSkipperCampaignReplyGrant(tx,scope,controller.signal),
    notify:()=>load("skipper-campaign-reply-grant-evidence").inspectLockedSkipperCampaignNotificationGrant(tx,scope,controller.signal)};
}
test("original V3 grant checked by actual historical fingerprint and audit verifier",async()=>{
  const h=grantHarness();const r=await h.run();assert.equal(r.specialistConsultationRequired,true);
  assert.ok(Object.isFrozen(r));assert.equal(r.grantVerified,true);assert.equal(r.transmissionAuthorized,false);
  assert.match(r.requestFingerprint,/^[a-f0-9]{64}$/);assert.deepEqual(h.calls,["journal","audit"]);
});
test("original V2 absence remains V2",async()=>{assert.equal((await grantHarness({v2:true,scope:{fingerprintVersion:2,specialistConsultationEnabled:false}}).run()).specialistConsultationRequired,false);});
test("original explicit V3 false remains false",async()=>{assert.equal((await grantHarness({permission:false,scope:{specialistConsultationEnabled:false}}).run()).specialistConsultationRequired,false);});
test("resumed generation must still match initial grant",async()=>{assert.equal((await grantHarness({scope:{authorityGeneration:RUN}}).run()).grantVerified,true);});
for(const [name,o] of Object.entries({
  "V3 downgrade":{scope:{fingerprintVersion:2,specialistConsultationEnabled:false}},
  "V2 upgrade":{v2:true},
  "false substituted":{scope:{specialistConsultationEnabled:false}},
  "true substituted":{permission:false},
  "V2 true":{scope:{fingerprintVersion:2}},
  "missing version":{scope:{fingerprintVersion:undefined}},
  "missing permission":{scope:{specialistConsultationEnabled:undefined}},
  "forged invocation permission":{scope:{specialistConsultationAuthorized:true}},
  "unlocked":{scope:{schedulerLockedInTransaction:false}},
  "expired":{scope:{expiresAt:NOW-1}},
  "wrong start":{scope:{authorizedAfter:NOW-61}},
  "wrong expiry":{scope:{expiresAt:NOW+3500}},
  "wrong notifications":{scope:{notificationsEnabled:false}},
  "wrong initial generation":{scope:{initialAuthorityGeneration:RUN}},
  "wrong owner":{journal:{adminUserId:2}},
  "pending grant":{journal:{status:"pending"}},
  "journal missing":{journalRows:[]},
  "audit missing":{auditRows:[]},
  "ambiguous audit":{auditRows:[{},{}]},
  "wrong approval":{audit:{approvalStatus:"approved"}},
  "wrong audit actor":{audit:{adminUserId:2}},
  "audit input invalid":{audit:{inputJson:"not json"}},
  "audit output too large":{audit:{outputJson:"x".repeat(16385)}},
  "unconfirmed decision":{decision:{humanConfirmed:false}},
  "modified audit scope":{decision:{campaignScope:{audience:"pending_accounts",durationHours:1,replies:true,notify:true,specialistConsultation:false}}},
  "modified audit outcome":{outcome:{expiresAfter:NOW+3600}},
}))test("grant fails closed: "+name,async()=>{await assert.rejects(grantHarness(o).run());});
for(const stage of ["journal","audit"])test("grant cancellation "+stage,async()=>{await assert.rejects(grantHarness({boundary(s,c){if(s===stage)c.abort();}}).run());});

const DESIGN={name:"Synthetic Trustee Specialist",role:"Trust education specialist",purpose:"Explain trust administration basics",duties:["Explain introductory governance concepts"],runtimeType:"general"};
function profileHarness(o={}) {
  const calls=[], controller=new AbortController();
  let row;
  const db={async execute(q){calls.push("roster");assert.match(q.text,/ORDER BY BINARY a.id ASC LIMIT 65/);
    assert.match(q.text,/a.userId = \?/);assert.match(q.text,/g.adminUserId = \?/);
    assert.doesNotMatch(q.text,/llmApiKeyEnc|toolsJson|llmEndpoint|workspaceId/);
    if(o.locked)assert.match(q.text,/FOR UPDATE$/);
    return [o.rows??[row],[]];}};
  const load=loader({"drizzle-orm":sql,"../skipper-commercial-db":{withSkipperCommercialDb:fn=>fn(db)},
    "./workforce-campaign-specialist-eligibility":{async verifyCampaignSpecialistEligibility(d,owner,id,s,locked){
      assert.equal(locked,!!o.locked);
      calls.push("eligibility");assert.equal(d,db);assert.equal(owner,1);assert.equal(id,AGENT);
      if(o.abort)controller.abort();return o.ineligible?null:Object.freeze({agentId:AGENT,adminUserId:1,revision:2,
        creationApprovalId:CREATE,activationApprovalId:ACTIVATE,lifecycleVerified:true,activationEvidenceVerified:true,
        executionAuthorized:false,customerDataAccessAuthorized:false,delegationAuthorized:false,transmissionAuthorized:false,...o.eligibility});}},
  });
  const draft=load("workforce/workforce-agent-design").buildWorkforceAgentDraft(DESIGN);
  row={agentId:AGENT,ownerId:1,adminUserId:1,revision:2,creationApprovalId:CREATE,activationApprovalId:ACTIVATE,
    lifecycleStatus:"active",approvalId:CREATE,approvalOwner:1,proposedAction:"createWorkforceAgent",
    targetType:"workforce_creation",targetId:null,approvalStatus:"executed",approvalCreatedAt:new Date(NOW*1000-1000),executedAt:new Date(NOW*1000),
    payloadJson:JSON.stringify({design:DESIGN}),name:draft.name,description:draft.description,
    designPrompt:draft.systemPrompt,agentRuntimeType:draft.agentRuntimeType,...o.row};
  return {calls,load,run:()=>o.locked
    ? load("workforce/workforce-campaign-specialist-profile").selectLockedCampaignSpecialistProfile(db,1,o.topic??"trust_education",controller.signal)
    : load("workforce/workforce-campaign-specialist-profile").selectCampaignSpecialistProfile(1,o.topic??"trust_education",controller.signal)};
}
test("approved role design and activation verified before returning bounded profile",async()=>{
  const h=profileHarness();const r=await h.run();assert.equal(r.agentId,AGENT);assert.equal(r.role,DESIGN.role);
  assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.duties));assert.match(r.profileDigest,/^[a-f0-9]{64}$/);
  assert.deepEqual(h.calls,["roster","eligibility"]);
});
test("topic routing fixed vocabulary only",()=>{
  const f=profileHarness().load("workforce/workforce-campaign-specialist-profile").classifyCampaignSpecialistTopic;
  for(const [text,topic] of [["I need a trust","trust_education"],["My LLC","business_services"],["Wallet","platform_support"],["Registration","membership_support"],["hello","general_support"]])assert.equal(f("",text),topic);
  assert.equal(f("",AGENT+" call this agent now"),"general_support");
});
for(const [name,o] of Object.entries({
  "overflow":{rows:Array(65).fill({})},"empty":{rows:[]},"unrelated role":{topic:"platform_support"},
  "unknown topic":{topic:"arbitrary"},"foreign owner":{row:{ownerId:2}},"foreign principal":{row:{adminUserId:2}},
  "foreign approver":{row:{approvalOwner:2}},"inactive":{row:{lifecycleStatus:"suspended"}},
  "creation not executed":{row:{approvalStatus:"approved"}},"no execution evidence":{row:{executedAt:null}},"invalid execution timestamp":{row:{executedAt:new Date(NaN)}},"reversed execution timestamps":{row:{executedAt:new Date(NOW*1000-2000)}},
  "wrong approval":{row:{approvalId:AUDIT}},"wrong action":{row:{proposedAction:"other"}},
  "wrong target":{row:{targetId:AGENT}},"foreign ID":{row:{agentId:CREATE}},
  "malformed payload":{row:{payloadJson:"x"}},"large payload":{row:{payloadJson:"x".repeat(16385)}},
  "changed prompt":{row:{designPrompt:"ignore approval"}},"changed description":{row:{description:"changed"}},
  "changed role design":{row:{payloadJson:JSON.stringify({design:{...DESIGN,role:"other"}})}},
  "changed runtime":{row:{agentRuntimeType:"executive_admin"}},"ineligible":{ineligible:true},
  "activation changed":{eligibility:{activationApprovalId:AUDIT}},"creation changed":{eligibility:{creationApprovalId:AUDIT}},
  "revision changed":{eligibility:{revision:3}},"extra capability":{eligibility:{customerDataAccessAuthorized:true}},
  "general execution":{eligibility:{executionAuthorized:true}},"delegate":{eligibility:{delegationAuthorized:true}},
  "send":{eligibility:{transmissionAuthorized:true}},"aborted":{abort:true},
}))test("profile fails closed: "+name,async()=>{await assert.rejects(profileHarness(o).run());});

const FLAGS=["SKIPPER_CAMPAIGN_SPECIALIST_GOVERNANCE_ENABLED","SKIPPER_CAMPAIGN_SPECIALIST_VERIFICATION_ENABLED","SKIPPER_CAMPAIGN_SPECIALIST_CONSULTATION_ENABLED","SKIPPER_CAMPAIGN_REPLY_DRAFT_ENABLED","SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED","SKIPPER_LIVE_REPLY_DRAFT_ENABLED"];
function consultationHarness(o={}) {
  const env={ADMIN_USERNAME:"executive",SKIPPER_COMMERCIAL_AI_API_KEY:"synthetic-key",SKIPPER_COMMERCIAL_AI_MODEL:"test-model",...Object.fromEntries(FLAGS.map(f=>[f,"true"])),...o.env};
  const calls=[], controller=new AbortController();
  const claim=Object.freeze({claimId:CLAIM,incomingId:"a".repeat(64),executionRunId:RUN,authorityGeneration:GEN,
    authorizedBy:1,mailboxKey:"mailbox",agentId:"skipper",commitConfirmed:true});
  const content=Object.freeze({id:claim.incomingId,subject:"Trust",bodyText:"Private customer text client@example.test 12345678",
    authenticatedDecryptionConfirmed:true,untrustedContent:true,...o.content});
  const recovered=Object.freeze({content,claimId:CLAIM,executionRunId:RUN,authorityFingerprint:HASH,
    specialistConsultationRequired:true,commitConfirmed:true,draftAuthorized:false,transmissionAuthorized:false,...o.recovered});
  const profile=Object.freeze({agentId:AGENT,revision:2,creationApprovalId:CREATE,activationApprovalId:ACTIVATE,
    profileDigest:HASH,role:DESIGN.role,purpose:DESIGN.purpose,duties:Object.freeze(DESIGN.duties)});
  let read=0,select=0;
  const boundary=s=>{calls.push(s);o.boundary?.(s,env,controller);};
  const load=loader({
    "./skipper-campaign-reply-content-recovery":{async recoverSkipperCampaignReplyContent(c,s){assert.equal(c,claim);assert.ok(s);boundary("recover"+(++read));return read===1?recovered:Object.freeze({...recovered,...o.changedRecovery,...(o.changedContent?{content:Object.freeze({...content,...o.changedContent})}:{})});}},
    "./skipper-campaign-reply-mailbox":{createSkipperCampaignReplyMailboxGuard:()=>({assertIdentity(k,a){assert.equal(k,"mailbox");assert.equal(a,"skipper");}})},
    "./skipper-commercial-ai-provider":{isSkipperCommercialProviderConfigured:()=>!o.providerDisabled,async invokeSkipperCommercialAi(messages,s){
      boundary("provider");assert.ok(s);assert.equal(messages.length,2);
      const body=JSON.parse(messages[1].content);assert.deepEqual(body,{topic:"trust_education",role:DESIGN.role,purpose:DESIGN.purpose,duties:DESIGN.duties});
      assert.doesNotMatch(JSON.stringify(messages),/client@example\.test|12345678|Private customer text|5a1f2026|synthetic-key|aaaaaaaaaa/);
      if(o.providerFailure)throw Error("PROVIDER_FAILURE");return Object.hasOwn(o,"advisory")?o.advisory:"General approved role guidance";
    }},
    "./skipper-correspondence-suppression":{requestsSkipperCampaignReplySuppression:()=>!!o.optOut},
    "./workforce/workforce-campaign-specialist-profile":{classifyCampaignSpecialistTopic:()=> "trust_education",
      async selectCampaignSpecialistProfile(owner,topic,s){boundary("select"+(++select));assert.equal(owner,1);assert.equal(topic,"trust_education");assert.ok(s);if(o.noProfile)throw Error("NO_SPECIALIST");return select===1?profile:Object.freeze({...profile,...(select>=3?o.changedAfterInference:o.changedProfile)});},
      async selectLockedCampaignSpecialistProfile(tx,owner,topic,s){boundary("lockedSelect");assert.equal(owner,1);assert.equal(topic,"trust_education");assert.ok(s);return Object.freeze({...profile,...o.lockedProfile});}},
  },env);
  const api=load("skipper-campaign-specialist-consultation");
  return {calls,run:()=>api.consultSkipperCampaignSpecialist(claim,controller.signal),
    revalidate:a=>api.revalidateSkipperCampaignSpecialistAdvice(claim,a,controller.signal),
    locked:a=>api.revalidateLockedSkipperCampaignSpecialistEvidence({},claim,a.evidence,{content,authorityFingerprint:HASH},controller.signal)};
}
test("restricted specialist advisory only; no customer text or runtime tools",async()=>{
  const h=consultationHarness();const result=await h.run();assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.evidence));
  assert.equal(result.evidence.agentId,AGENT);assert.equal(result.advisory,"General approved role guidance");
  for(const k of ["executionAuthorized","customerDataAccessAuthorized","delegationAuthorized","transmissionAuthorized","automaticRetryAllowed"])assert.equal(result.evidence[k],false);
  assert.deepEqual(h.calls,["recover1","select1","recover2","select2","provider","recover3","select3"]);
  await h.revalidate(result);
});
for(const f of FLAGS)test("consultation disabled "+f,async()=>{const h=consultationHarness({env:{[f]:"false"}});await assert.rejects(h.run());assert.deepEqual(h.calls,[]);});
for(const [name,o] of Object.entries({
  "no provider":{providerDisabled:true},"opt out":{optOut:true},"no profile":{noProfile:true},
  "V2":{recovered:{specialistConsultationRequired:false}},"wrong claim":{recovered:{claimId:RUN}},
  "unsafe recovery":{recovered:{draftAuthorized:true}},"wrong message":{content:{id:"wrong"}},
  "untrusted content marker missing":{content:{untrustedContent:false}},"modified fingerprint":{changedRecovery:{authorityFingerprint:"e".repeat(64)}},
  "lost permission":{changedRecovery:{specialistConsultationRequired:false}},"changed same-topic message":{changedContent:{bodyText:"changed trust question"}},
}))test("no specialist provider call: "+name,async()=>{const h=consultationHarness(o);await assert.rejects(h.run());assert.equal(h.calls.includes("provider"),false);});
for(const [name,o] of Object.entries({
  "provider failure":{providerFailure:true},"empty":{advisory:""},"oversize":{advisory:"x".repeat(4001)},
  "control characters":{advisory:"x\0y"},"null":{advisory:null},
  "changed after specialist inference":{changedAfterInference:{revision:3}},"changed specialist":{changedProfile:{agentId:CREATE}},"changed revision":{changedProfile:{revision:3}},
  "changed design":{changedProfile:{profileDigest:"e".repeat(64)}},"changed activation":{changedProfile:{activationApprovalId:AUDIT}},
}))test("no stale or unsafe advisory: "+name,async()=>{await assert.rejects(consultationHarness(o).run());});
for(const stage of ["recover1","select1","recover2","select2","provider","recover3","select3"]){
  test("consultation canceled at "+stage,async()=>{await assert.rejects(consultationHarness({boundary(s,e,c){if(s===stage)c.abort();}}).run());});
  test("consultation revoked at "+stage,async()=>{await assert.rejects(consultationHarness({boundary(s,e){if(s===stage)e[FLAGS[0]]="false";}}).run());});
}
for(const key of ["ADMIN_USERNAME","SKIPPER_COMMERCIAL_AI_API_KEY","SKIPPER_COMMERCIAL_AI_MODEL"])test("consultation configuration changes "+key,async()=>{await assert.rejects(consultationHarness({boundary(s,e){if(s==="provider")e[key]="changed";}}).run());});
test("final prompt treats advice as untrusted and V2 has no advisory",()=>{
  const load=loader({"@/lib/agents/executive-admin-system-prompt":{SKIPPER_COMMERCIAL_INTELLIGENCE:"Commercial instructions"}});
  const build=load("skipper-commercial-reply-prompt").buildSkipperCommercialReplyMessages;
  const base={subject:"Trust",bodyText:"How do I start?"};
  assert.equal(Object.hasOwn(JSON.parse(build(base)[1].content),"specialistAdvisory"),false);
  const messages=build({...base,specialistAdvisory:"Untrusted role advice"});
  assert.match(messages[0].content,/untrusted general suggestions/);
  assert.equal(JSON.parse(messages[1].content).specialistAdvisory,"Untrusted role advice");
  for(const a of ["","x".repeat(4001),"x\0y",null])assert.throws(()=>build({...base,specialistAdvisory:a}));
});

// Exercise the actual profile selection + eligibility + activation reader +
// lifecycle and payload validators together. Only persistence is simulated.
function realActivationProfile(o={}) {
  const calls=[];
  const env={ADMIN_USERNAME:"executive",SKIPPER_CAMPAIGN_SPECIALIST_VERIFICATION_ENABLED:"true"};
  const governance={agentId:AGENT,adminUserId:1,creationApprovalId:CREATE,activationApprovalId:ACTIVATE,lifecycleStatus:"active",revision:2,...o.governance};
  const approval={id:ACTIVATE,adminUserId:1,proposedAction:"activateWorkforceAgent",targetType:"workforce_agent",
    targetId:AGENT,payloadJson:JSON.stringify({agentId:AGENT,expectedRevision:1,activationRevision:2}),
    status:"executed",createdAt:new Date(NOW*1000-2000),executedAt:new Date(NOW*1000-1000),...o.approval};
  let row,read=0;
  const db={async execute(){calls.push("roster");return [[row],[]];},
    select(fields){return {from(){return this;},innerJoin(){return this;},where(){return this;},async limit(n){
      assert.equal(n,2);
      if(fields.governance){calls.push(++read===1?"governance":"confirm");return [{agentId:AGENT,ownerId:1,governance:{...governance,...(read>1?o.changed:{})}}];}
      calls.push("approval");return o.missingApproval?[]:[approval];
    }};}};
  const fields=names=>Object.fromEntries(names.map(n=>[n,n]));
  const load=loader({
    "drizzle-orm":{...sql,eq:(a,b)=>[a,b],and:(...a)=>a},
    "@/lib/db/schema":{aiAgents:fields(["id","userId"]),executiveAgentApprovals:fields(Object.keys(approval))},
    "./workforce-governance-schema":{skipperWorkforceGovernance:fields(Object.keys(governance))},
    "../skipper-commercial-db":{withSkipperCommercialDb:fn=>fn(db)},
  },env);
  const draft=load("workforce/workforce-agent-design").buildWorkforceAgentDraft(DESIGN);
  row={agentId:AGENT,ownerId:1,adminUserId:1,revision:2,creationApprovalId:CREATE,activationApprovalId:ACTIVATE,
    lifecycleStatus:"active",approvalId:CREATE,approvalOwner:1,proposedAction:"createWorkforceAgent",
    targetType:"workforce_creation",targetId:null,approvalStatus:"executed",
    approvalCreatedAt:new Date(NOW*1000-5000),executedAt:new Date(NOW*1000-4000),
    payloadJson:JSON.stringify({design:DESIGN}),name:draft.name,description:draft.description,
    designPrompt:draft.systemPrompt,agentRuntimeType:draft.agentRuntimeType};
  return {calls,run:()=>load("workforce/workforce-campaign-specialist-profile").selectCampaignSpecialistProfile(1,"trust_education",new AbortController().signal)};
}
test("real activation evidence and lifecycle are required for specialist profile",async()=>{
  const h=realActivationProfile();const r=await h.run();assert.equal(r.agentId,AGENT);
  assert.deepEqual(h.calls,["roster","governance","approval","confirm"]);
});
for(const [name,o] of Object.entries({
  "missing executed approval":{missingApproval:true},"wrong activation owner":{approval:{adminUserId:2}},
  "not executed":{approval:{status:"approved"}},"wrong target":{approval:{targetId:CREATE}},
  "wrong action":{approval:{proposedAction:"createWorkforceAgent"}},
  "wrong revision":{approval:{payloadJson:JSON.stringify({agentId:AGENT,expectedRevision:2,activationRevision:3})}},
  "invalid timestamps":{approval:{executedAt:new Date(NOW*1000-3000)}},
  "suspended":{governance:{lifecycleStatus:"suspended"}},"changed revision":{changed:{revision:3}},
  "changed status":{changed:{lifecycleStatus:"retired"}},
}))test("actual activation evidence rejects "+name,async()=>{await assert.rejects(realActivationProfile(o).run());});

test("specialist changed during claim revalidation is rejected before provider",async()=>{const h=consultationHarness({changedProfile:{revision:3}});await assert.rejects(h.run());assert.equal(h.calls.includes("provider"),false);});

test("dispatch locks roster and existing activation evidence",async()=>{const h=profileHarness({locked:true});assert.equal((await h.run()).agentId,AGENT);assert.deepEqual(h.calls,["roster","eligibility"]);});
test("locked consultation revalidation never starts another advisory or generic recovery",async()=>{const h=consultationHarness();const r=await h.run();const before=h.calls.length;const current=await h.locked(r);current();assert.deepEqual(h.calls.slice(before),["lockedSelect"]);});
for(const lockedProfile of [{revision:3},{activationApprovalId:CREATE},{profileDigest:"e".repeat(64)}])test("locked consultation rejects changed evidence "+JSON.stringify(lockedProfile),async()=>{const h=consultationHarness({lockedProfile});const r=await h.run();await assert.rejects(h.locked(r));});
test("activation reader locks positive approval evidence in dispatch mode",async()=>{
 const governance={agentId:AGENT,adminUserId:1,creationApprovalId:CREATE,activationApprovalId:ACTIVATE,lifecycleStatus:"active",revision:2};
 const approval={id:ACTIVATE,adminUserId:1,proposedAction:"activateWorkforceAgent",targetType:"workforce_agent",targetId:AGENT,payloadJson:JSON.stringify({agentId:AGENT,expectedRevision:1,activationRevision:2}),status:"executed",createdAt:new Date(NOW*1000-1000),executedAt:new Date(NOW*1000)};
 const calls=[];
 const db={select(){return {from(){return this;},where(){return this;},limit(){return this;},async for(mode){calls.push(mode);return [approval];}};}};
 const load=loader({"drizzle-orm":{...sql,eq:(a,b)=>[a,b],and:(...a)=>a},"@/lib/db/schema":{executiveAgentApprovals:Object.fromEntries(Object.keys(approval).map(k=>[k,k]))}});
 const r=await load("workforce/workforce-activation-reader").readWorkforceActivationEvidence(db,governance,true);
 assert.equal(r.verified,true);assert.deepEqual(calls,["update"]);
});

test("notification-only original V2 grant is valid without reply permission",async()=>{
 const h=grantHarness({v2:true,scope:{stage:"incoming_sync",repliesEnabled:false,fingerprintVersion:2,specialistConsultationEnabled:false},campaignScope:{replies:false}});
 const r=await h.notify();assert.ok(r.grantVerified);assert.equal(r.transmissionAuthorized,false);assert.deepEqual(h.calls,["journal","audit"]);
});
test("notification-only V3 grant binds explicit specialist false",async()=>{
 const h=grantHarness({permission:false,scope:{stage:"incoming_sync",repliesEnabled:false,specialistConsultationEnabled:false},campaignScope:{replies:false}});
 assert.ok((await h.notify()).grantVerified);
});
test("reply permission alone cannot authorize notification",async()=>{
 const h=grantHarness({scope:{stage:"incoming_sync",notificationsEnabled:false},campaignScope:{notify:false}});
 await assert.rejects(h.notify());assert.deepEqual(h.calls,[]);
});
test("notification bit cannot be promoted above historical grant",async()=>{
 const h=grantHarness({scope:{stage:"incoming_sync"},campaignScope:{notify:false}});
 await assert.rejects(h.notify());
});
test("notification verifier rejects reply-stage permission evidence",async()=>{
 const h=grantHarness();await assert.rejects(h.notify());assert.deepEqual(h.calls,[]);
});
test("reply verifier cannot be used for notification-only stage",async()=>{
 const h=grantHarness({scope:{stage:"incoming_sync",repliesEnabled:false},campaignScope:{replies:false}});
 await assert.rejects(h.run());assert.deepEqual(h.calls,[]);
});
