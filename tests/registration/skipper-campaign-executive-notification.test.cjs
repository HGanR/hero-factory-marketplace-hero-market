"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),crypto=require("node:crypto");
const source=name=>fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/"+name+".ts"),"utf8");
const loader=(name,deps,env)=>{
 const js=ts.transpileModule(source(name),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const m={exports:{}};
 new Function("require","module","exports","process",js)(id=>{if(id==="./skipper-campaign-database-binding")return require("./skipper-campaign-database-binding-fixture.cjs")(env);if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},m,m.exports,{env});
 return m.exports;
};
const uuid=n=>n.repeat(8)+"-"+n.repeat(4)+"-4"+n.repeat(3)+"-8"+n.repeat(3)+"-"+n.repeat(12);
const HASH="a".repeat(64),FP="f".repeat(64),RUN=uuid("1"),REQUEST=uuid("2"),GEN=uuid("3"),ATTEMPT=uuid("4");
const flag="SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED";
const common={"server-only":{},"node:crypto":crypto,"drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})}};
const integers=loader("skipper-database-integer",common,{});
const authGen=loader("skipper-authority-generation",common,{});
const base={...common,"./skipper-database-integer":integers,"./skipper-authority-generation":authGen};
function fixture(o={}){
 const now=Date.now(),env={[flag]:"true",ADMIN_USERNAME:"executive",DATABASE_URL:"synthetic-validation-database",...o.env};
 const binding=Object.freeze({id:HASH,mailboxKey:"b".repeat(64),agentId:"skipper",campaignRequestId:REQUEST,authorityGeneration:GEN,
  incomingRunId:RUN,outboundReservationId:"skipper-"+"c".repeat(64),registrationAttemptId:ATTEMPT,authorizedBy:17,memberId:42,
  providerMessageId:"incoming",providerThreadId:"thread",originalProviderMessageId:"original",receivedAtMs:now-1000,providerAcceptedAtMs:now-30000,...o.binding});
 const scope=Object.freeze({status:"selected",stage:"incoming_sync",campaignRunId:RUN,campaignRequestId:REQUEST,authorityGeneration:GEN,
  initialAuthorityGeneration:GEN,authorizedBy:17,authorizedAfter:Math.floor(now/1000)-60,expiresAt:Math.floor(now/1000)+3540,
  durationHours:1,repliesEnabled:false,notificationsEnabled:true,fingerprintVersion:2,specialistConsultationEnabled:false,
  specialistConsultationAuthorized:false,scopeVerified:true,schedulerLockedInTransaction:true,incomingReadAuthorized:false,
  replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,ownershipReleaseAllowed:false,commitConfirmed:false,...o.scope});
 const grant=Object.freeze({requestFingerprint:FP,grantVerified:true,transmissionAuthorized:false,specialistConsultationRequired:false,...o.grant});
 const ctrl=new AbortController(),calls=[],queries=[];let written;
 function hit(stage){calls.push(stage);o.boundary?.(stage,env,ctrl);if(o.failure===stage)throw Error("synthetic DB failure");}
 const tx={async execute(q){
  queries.push(q);let rows,stage;
  if(q.text.includes("FROM skipper_campaign_incoming_correspondence i")){
   stage="owned";rows=[{...binding}];
  }else if(q.text.includes("INSERT INTO executive_agent_audit_logs")){
   stage="insert";if(written)throw Error("duplicate notice");const [id,adminUserId,toolName,actionType,targetType,targetId,inputJson,outputJson]=q.values;
   written={id,adminUserId,toolName,actionType,targetType,targetId,inputJson,outputJson,prompt:null,approvalStatus:"not_required",recorded:1};rows={affectedRows:1};
  }else if(q.text.includes("FROM executive_agent_audit_logs WHERE")){
   stage="readback";rows=[{...written}];
  }else if(q.text.includes("FROM executive_agent_audit_logs a")){
   stage="briefing";rows=[{...written,incomingId:binding.id,campaignRequestId:binding.campaignRequestId,authorityGeneration:binding.authorityGeneration,
     incomingRunId:binding.incomingRunId,memberId:binding.memberId,receivedAtMs:binding.receivedAtMs,requestFingerprint:FP}];
  }else throw Error("Unexpected SQL");
  hit(stage);return [Object.hasOwn(o.results??{},stage)?o.results[stage]:rows];
 }};
 const m=loader("skipper-campaign-executive-notification",{...base,
   "./skipper-campaign-incoming-scope":{async inspectLockedSkipperCampaignIncomingScope(t,r,s,signal){assert.equal(t,tx);assert.equal(r,RUN);assert.equal(s,"incoming_sync");assert.ok(signal);hit("scope");return o.freshScope??scope;}},
   "./skipper-campaign-reply-grant-evidence":{async inspectLockedSkipperCampaignNotificationGrant(t,s,signal){assert.equal(t,tx);assert.ok(signal);hit("grant");return grant;}},
   "./skipper-campaign-incoming-encryption-binding":{normalizeSkipperCampaignIncomingBinding:v=>v===binding?binding:null},
 },env);
 return {binding,scope,calls,queries,env,ctrl,get written(){return written;},record:(s=scope,b=binding)=>m.recordLockedSkipperCampaignExecutiveNotification(tx,s,b,ctrl.signal),read:(admin=17)=>m.readSkipperCampaignExecutiveNotificationSignals(tx,admin)};
}
test("authorized notification-only scope records one exact metadata-only executive audit event",async()=>{
 const f=fixture(),r=await f.record();
 assert.deepEqual(f.calls,["scope","grant","owned","insert","readback"]);
 assert.ok(Object.isFrozen(r));assert.equal(r.adminUserId,17);assert.equal(r.incomingId,HASH);assert.equal(r.commitConfirmed,false);
 assert.equal(r.notificationAuthorized,false);assert.equal(r.transmissionAuthorized,false);assert.equal(r.notificationRecordedInTransaction,true);
 assert.match(r.id,/^[a-f0-9-]{36}$/);assert.equal(f.written.prompt,null);assert.equal(f.written.actionType,"campaign_response_received");
 const payload=JSON.parse(f.written.inputJson);assert.deepEqual(Object.keys(payload),["version","incomingId","campaignRequestId","authorityGeneration","incomingRunId","memberId","receivedAtMs","authorityFingerprint"]);
 assert.equal(payload.memberId,42);assert.equal(payload.authorityFingerprint,FP);
 assert.doesNotMatch(JSON.stringify(f.written),/recipientEmail|providerMessageId|providerThreadId|bodyText|subject|ciphertext|token/i);
 assert.match(f.queries[0].text,/INNER JOIN skipper_incoming_message_ownership/);assert.match(f.queries[0].text,/j.status='provider_accepted'/);
 assert.match(f.queries[0].text,/LIMIT 2 FOR UPDATE/);assert.match(f.queries[2].text,/LIMIT 2 FOR UPDATE/);
 await assert.rejects(f.record());assert.equal(f.queries.filter(q=>q.text.includes("INSERT INTO executive_agent_audit_logs")).length,2); // second insert hits unique ID, never overwrites
 assert.doesNotMatch(f.queries.map(q=>q.text).join("\n"),/ON DUPLICATE|REPLACE INTO|DELETE FROM|UPDATE executive_agent_audit_logs/);
});
test("stable primary key across independent executions; distinct incoming IDs differ",async()=>{
 const a=fixture(),b=fixture(),c=fixture({binding:{id:"d".repeat(64)}});
 assert.equal((await a.record()).id,(await b.record()).id);assert.notEqual(a.written.id,(await c.record()).id);
});
for(const o of [{env:{[flag]:"false"}},{env:{ADMIN_USERNAME:""}},{scope:{notificationsEnabled:false}},
 {scope:{notificationsEnabled:1}},{scope:{stage:"incoming_replies"}},{scope:{schedulerLockedInTransaction:false}},
 {scope:{commitConfirmed:true}},{scope:{notificationAuthorized:true}},{scope:{transmissionAuthorized:true}},
 {scope:{expiresAt:0}},{binding:{authorizedBy:18}},{binding:{campaignRequestId:GEN}},{binding:{incomingRunId:GEN}},
 {binding:{receivedAtMs:1}},{binding:{receivedAtMs:Date.now()+999999}}])test("denied before notice "+JSON.stringify(o),async()=>{
 const f=fixture(o);await assert.rejects(f.record());assert.equal(f.written,undefined);
});
for(const o of [{freshScope:{status:"none"}},{freshScope:{status:"selected"}},{grant:{grantVerified:false}},
 {grant:{transmissionAuthorized:true}},{grant:{requestFingerprint:"bad"}},{results:{owned:[]}},{results:{owned:[{}]}},
 {results:{owned:[{},{}]}}])test("no write on invalid independently locked evidence "+JSON.stringify(o),async()=>{
 const f=fixture(o);await assert.rejects(f.record());assert.equal(f.written,undefined);
});
for(const o of [{results:{insert:{affectedRows:0}}},{results:{insert:{affectedRows:2}}},{results:{readback:[]}},{results:{readback:[{}]}}])
 test("unconfirmed notice never produces receipt "+JSON.stringify(o),async()=>{await assert.rejects(fixture(o).record());});
for(const stage of ["scope","grant","owned","insert","readback"])for(const reason of ["failure","cancel","flag","admin","database"])test(stage+" fails closed on "+reason,async()=>{
 const f=fixture({failure:reason==="failure"?stage:undefined,boundary(s,e,c){if(s!==stage)return;if(reason==="cancel")c.abort();if(reason==="flag")e[flag]="false";if(reason==="admin")e.ADMIN_USERNAME="other";if(reason==="database")e.DATABASE_URL="other";}});
 await assert.rejects(f.record());
});
test("briefing reads only current executive's bounded notice metadata",async()=>{
 const f=fixture();await f.record();const r=await f.read();assert.deepEqual(r.notices.map(x=>x.memberId),[42]);
 assert.equal(r.notices[0].receivedAt,new Date(f.binding.receivedAtMs).toISOString());assert.equal(r.moreAvailable,false);
 assert.deepEqual(Object.keys(r.notices[0]),["memberId","receivedAt"]);assert.ok(Object.isFrozen(r.notices));
 const q=f.queries.at(-1);assert.match(q.text,/a.adminUserId=\?/);assert.equal(q.values[0],17);assert.match(q.text,/s.notificationsEnabled=1/);
 assert.match(q.text,/LIMIT 11/);assert.match(q.text,/INTERVAL 1 DAY/);
 await assert.rejects(f.read(18)); // fixture maliciously substitutes previous executive's row
});
for(const o of [{results:{briefing:[]}},{results:{briefing:[{}]}},{results:{briefing:Array(12).fill({})}}])test("reader bounds and validates results "+JSON.stringify(o),async()=>{
 const f=fixture(o);await f.record();if(o.results.briefing.length===0){assert.equal((await f.read()).notices.length,0);}else await assert.rejects(f.read());
});
for(const admin of [0,-1,NaN,1.5,"17",2147483648])test("invalid executive ID "+String(admin),async()=>{const f=fixture();await assert.rejects(f.read(admin));assert.equal(f.queries.length,0);});

function briefingFixture({enabled=true,result={notices:[],moreAvailable:false},failure=false,historical=false}={}){
 const f=fixture(),calls=[],empty=async()=>undefined,now=new Date();
 const m=loader("executive-briefing-builder",{
  "server-only":{},
  "./skipper-campaign-executive-notification":{
   campaignExecutiveNotificationsEnabled:()=>enabled,
   async readSkipperCampaignExecutiveNotificationSignals(db,admin){calls.push([db,admin]);if(failure)throw Error("private database URI");return result;}
  },
  "@/lib/analytics/registration-briefing":{registrationBriefingActivity:()=>({})},
  "@/lib/db/schema":{},
  "@/lib/executive-agent/bentley-executive-bridge":{summarizeBentleyExecutiveBridge:empty},
  "@/lib/executive-agent/client-followup-intelligence":{gatherClientFollowUpSignals:empty,buildFollowUpRecommendations:()=>[]},
  "@/lib/executive-agent/executive-agent-approvals-store":{listExecutiveApprovals:async()=>[]},
  "@/lib/executive-agent/executive-agent-tools":{getPendingAccounts:async()=>({pendingAllTime:3}),getApprovedAccounts:empty,getActiveAccounts:empty,getPlatformAnalyticsSummary:empty,getInboxEngagementSummary:empty},
  "@/lib/executive-agent/executive-agent-voice-store":{listExecutiveVoiceTurnsSinceForAdmin:async()=>[]},
  "@/lib/executive-agent/executive-agent-prompt-redact":{redactSecretsFromExecutivePrompt:s=>s},
  "@/lib/executive-agent/executive-live-metrics":{buildLiveMetricsResponse:()=>({pendingAccounts:{},approvedAccounts:{},systemHealth:{}})},
  "@/lib/executive-agent/executive-memory-active":{isExecutiveMemoryItemActive:()=>true},
  "@/lib/executive-agent/executive-memory-store":{listExecutiveMemoryItems:async()=>[]},
  "@/lib/executive-agent/executive-recent-conversations":{loadRecentConversationsForExecutive:async()=>[]}
 },{});
 const db={};return {calls,db,build:()=>m.buildExecutiveDailyBriefing(db,17,{now,...historical?{briefingDate:"2020-01-01"}:{}})};
}
test("live executive briefing displays notification metadata before existing signals",async()=>{
 const f=briefingFixture({result:{notices:[{memberId:42,receivedAt:"2026-12-27T12:00:00.000Z",body:"private message"}],moreAvailable:false}});
 const r=await f.build();assert.deepEqual(f.calls,[[f.db,17]]);
 assert.match(r.agentSignals[0].detail,/1 response notice\(s\) recorded\. Member #42/);
 assert.doesNotMatch(JSON.stringify(r),/private message/);
 assert.equal(r.agentSignals[1].title,"New account registrations (7 days)");
 assert.match(r.headline,/3 marketplace account/);
});
test("live executive briefing distinguishes zero notices from unavailable",async()=>{
 const empty=await briefingFixture().build(),unavailable=await briefingFixture({failure:true}).build();
 assert.equal(empty.agentSignals[0].detail,"No response notices recorded.");
 assert.equal(unavailable.agentSignals[0].detail,"Executive response notifications are unavailable.");
 assert.doesNotMatch(JSON.stringify(unavailable),/private database URI|No response notices recorded/);
});
test("live executive briefing signals overflow without claiming an exact total",async()=>{
 const f=briefingFixture({result:{notices:Array.from({length:10},(_,i)=>({memberId:i+1,receivedAt:"2026-12-27T12:00:00.000Z"})),moreAvailable:true}});
 assert.match((await f.build()).agentSignals[0].detail,/^More than 10 response notice/);
});
for(const opts of [{enabled:false},{historical:true}])test("no notice query for disabled or historical briefing "+JSON.stringify(opts),async()=>{
 const f=briefingFixture(opts),r=await f.build();assert.equal(f.calls.length,0);
 assert.equal(r.agentSignals[0].title,"New account registrations (7 days)");
 assert.ok(!r.agentSignals.some(s=>s.title.includes("SKIPPER campaign responses")));
});
