const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const filename=path.resolve(__dirname,"../../src/lib/executive-agent/skipper-campaign-reply-stage.ts");
const compiled=ts.transpileModule(fs.readFileSync(filename,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const uuid=n=>n.repeat(8)+"-"+n.repeat(4)+"-4"+n.repeat(3)+"-8"+n.repeat(3)+"-"+n.repeat(12);
const RUN=uuid("1"),REQUEST=uuid("2"),GEN=uuid("3"),CLAIM=uuid("4"),ATTEMPT=uuid("5");
const ID="a".repeat(64),BOX="b".repeat(64),FP="c".repeat(64),DIGEST="d".repeat(64),flag="SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED";
const FLAGS=[flag,"SKIPPER_COMMERCIAL_SCHEDULER_ENABLED","SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED","SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED",
 "SKIPPER_CORRESPONDENCE_SYNC_ENABLED","SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED","SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
 "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED","SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED","SKIPPER_LIVE_REPLY_DRAFT_ENABLED",
 ...["CLAIM_EXECUTION","CANDIDATES","QUEUE_PREPARATION","CLAIM","MAILBOX","SCOPE","RECIPIENT","OWNERSHIP","CONTENT_RECOVERY","DISPOSITION","DRAFT","ATTEMPT","DISPATCH"].map(x=>"SKIPPER_CAMPAIGN_REPLY_"+x+"_ENABLED")];
const restricted={replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,ownershipReleaseAllowed:false,automaticRetryAllowed:false};
function fixture(o={}){
 const env={ADMIN_USERNAME:"executive",DATABASE_URL:"synthetic-validation-db",SKIPPER_COMMERCIAL_AI_MODEL:"synthetic-model",
 SKIPPER_COMMERCIAL_AI_API_KEY:"synthetic-key",SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED:"true",
 ...Object.fromEntries(FLAGS.map(f=>[f,"true"])),...o.env};
 const now=Math.floor(Date.now()/1000),ctrl=new AbortController(),calls=[],queries=[];
 const binding={campaignRequestId:REQUEST,authorityGeneration:GEN,authorizedBy:17};
 const candidate=Object.freeze({incomingId:ID,memberId:42,mailboxKey:BOX,agentId:"skipper",
 providerMessageId:"incoming",providerThreadId:"thread",receivedAtMs:Date.now()-1000,providerAcceptedAtMs:Date.now()-30000});
 const scope=Object.hasOwn(o,"scopeResult")?o.scopeResult:Object.freeze({status:"selected",stage:"incoming_replies",campaignRunId:RUN,...binding,
  initialAuthorityGeneration:GEN,authorizedAfter:now-60,expiresAt:now+3540,durationHours:1,repliesEnabled:true,notificationsEnabled:true,
  fingerprintVersion:2,specialistConsultationEnabled:false,specialistConsultationAuthorized:false,scopeVerified:true,
  schedulerLockedInTransaction:true,incomingReadAuthorized:false,commitConfirmed:false,...restricted,...o.scope});
 const page=Object.hasOwn(o,"pageResult")?o.pageResult:Object.freeze({campaignRunId:RUN,...binding,mailboxKey:BOX,agentId:"skipper",
  mailboxConfigurationBound:true,providerIdentityVerified:false,candidates:Object.freeze(o.empty?[]:[candidate]),hasMore:false,
  candidateSelectionVerified:true,schedulerLockedInTransaction:true,recipientVerified:false,messageOwnershipVerified:false,
  queuePreparationAuthorized:false,queueClaimAuthorized:false,decryptionAuthorized:false,draftAuthorized:false,commitConfirmed:false,...restricted,...o.page});
 const claim=Object.hasOwn(o,"claimResult")?o.claimResult:Object.freeze({...binding,...candidate,claimId:CLAIM,executionRunId:RUN,
  claimWrittenInTransaction:true,recipientVerified:true,messageOwnershipVerified:true,schedulerLockedInTransaction:true,decryptionAuthorized:false,
  draftAuthorized:false,commitConfirmed:true,...restricted,...o.claim});
 const draft=Object.freeze({status:"drafted",claimId:CLAIM,incomingId:ID,executionRunId:RUN,memberId:42,recipientEmail:"private@example.test",
  providerMessageId:"incoming",providerThreadId:"thread",internetMessageId:"<private@example.test>",originalSubject:"private subject",
  bodyText:"private body",authorityFingerprint:FP,contentDigest:DIGEST,persistedAuthorityRevalidated:true,delegationAuthorized:false,...restricted,...o.draft});
 const disposition=Object.freeze({status:o.disposition??"suppressed",claimId:CLAIM,incomingId:ID,executionRunId:RUN,memberId:42,
  campaignRequestId:REQUEST,authorityGeneration:GEN,queueCompleted:true,commitConfirmed:true,draftAuthorized:false,
  suppressionPersisted:(o.disposition??"suppressed")==="suppressed",delegationAuthorized:false,...restricted,...o.dispositionOverride});
 const accepted=Object.freeze({...binding,incomingId:ID,claimId:CLAIM,attemptId:ATTEMPT,executionRunId:RUN,
  memberId:42,mailboxKey:BOX,agentId:"skipper",incomingProviderMessageId:"incoming",originalProviderMessageId:"original",
  providerThreadId:"thread",acceptedProviderMessageId:"outgoing",acceptedProviderThreadId:"thread",
  authorityFingerprint:FP,contentDigest:DIGEST,messageDigest:"e".repeat(64),incomingCiphertextDigest:"f".repeat(64),recipientDigest:"a".repeat(64),specialistDigest:null,journalVersion:1,status:"provider_accepted",queueStatus:"sent",commitConfirmed:true,...restricted,...o.accepted});
 function hit(stage){calls.push(stage);o.boundary?.(stage,env,ctrl);if(o.fail===stage)throw Error("private provider database details");}
 const tx={async execute(q){hit("holds");queries.push(q);assert.match(q.text,/skipper_campaign_reply_queue/);assert.match(q.text,/status IN \('processing','review'\)/);return [o.holds??[]];}};
 const deps={"server-only":{},"drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})},
 "./skipper-authority-generation":{isSkipperAuthorityGeneration:v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v)},
 "./skipper-campaign-registration-claim":{campaignRegistrationEnabled:()=>o.registration!==false},
 "./skipper-campaign-registration-stage":{readSkipperCommercialExecutionMode:()=>o.mode??"campaign"},
 "./skipper-commercial-ai-provider":{isSkipperCommercialProviderConfigured:()=>o.provider!==false},
 "./skipper-campaign-reply-mailbox":{createSkipperCampaignReplyMailboxGuard:()=>o.noGuard?null:{assertCurrent(){},assertIdentity(m,a){assert.equal(m,BOX);assert.equal(a,"skipper");}}},
 "./skipper-commercial-db":{async withSkipperCommercialDb(fn,s){hit("db");assert.ok(s);const r=await fn({async transaction(cb){hit("begin");return cb(tx);}});hit("commit");return o.substitute?{...r}:r;}},
 "./skipper-campaign-incoming-scope":{async inspectLockedSkipperCampaignIncomingScope(t,r,s,signal){assert.equal(t,tx);assert.equal(r,RUN);assert.equal(s,"incoming_replies");assert.ok(signal);hit("scope");return scope;}},
 "./skipper-campaign-attempt-reconciliation":{async inspectLockedSkipperCampaignAttemptReconciliation(t,r,s){assert.equal(t,tx);assert.equal(r,RUN);assert.ok(s);hit("reconcile");return Object.freeze({runId:RUN,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedAttemptsPresent:false,ownershipReleaseAllowed:false,automaticRetryAllowed:false,transmissionAuthorized:false,...o.reconcile});}},
 "./skipper-campaign-reply-external-answer":{async retireLockedSkipperExternallyAnsweredReply(){return o.externallyAnswered===true;}},
 "./skipper-campaign-reply-candidates":{async inspectLockedSkipperCampaignReplyCandidates(t,r,s){assert.equal(t,tx);assert.equal(r,RUN);assert.ok(s);hit("candidates");return page;}},
 "./skipper-campaign-reply-claim-execution":{async claimSkipperCampaignReply(r,s,expected){assert.equal(r,RUN);assert.ok(s);assert.equal(expected,page);hit("claim");return claim;}},
 "./skipper-campaign-reply-preparation":{async prepareSkipperCampaignReply(c,s){assert.equal(c,claim);assert.ok(s);hit("prepare");return o.disposition?disposition:draft;}},
 "./skipper-campaign-reply-draft":{isSkipperGeneratedCampaignReplyDraft:d=>d===draft&&!o.forgedDraft},
 "./skipper-campaign-reply-attempt":{async executeSkipperCampaignReplySingleTransmission(c,d,s){assert.equal(c,claim);assert.equal(d,draft);assert.ok(s);hit("dispatch");return accepted;}}};
 const m={exports:{}};new Function("require","module","exports","process",compiled)(id=>{if(id==="./skipper-campaign-database-binding")return require("./skipper-campaign-database-binding-fixture.cjs")(env);if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},m,m.exports,{env});
 return {calls,env,ctrl,queries,api:m.exports,run:(runId=RUN)=>m.exports.runSkipperCampaignReplyStage(runId,ctrl.signal),configured:()=>m.exports.campaignReplyStageConfigured()};
}
function verify(r,status,sent=0){
 assert.ok(Object.isFrozen(r));assert.equal(r.status,status);assert.equal(r.sent,sent);assert.equal(r.campaignRunId,RUN);
 for(const [k,v] of Object.entries(restricted))assert.equal(r[k],v);
 assert.doesNotMatch(JSON.stringify(r),/private|@|providerMessageId|bodyText|recipientEmail|synthetic-key/);
}
test("one committed discovery, one claim, one draft and one journaled provider dispatch",async()=>{
 const f=fixture();const r=await f.run();verify(r,"completed",1);assert.equal(r.outcomeCode,"CAMPAIGN_REPLY_SENT");
 assert.deepEqual(f.calls,["db","begin","scope","reconcile","holds","candidates","commit","claim","prepare","dispatch"]);
});
for(const [o,code] of [[{scopeResult:Object.freeze({status:"none"})},"CAMPAIGN_NOT_ACTIVE"],[{scope:{repliesEnabled:false}},"CAMPAIGN_REPLIES_NOT_AUTHORIZED"],[{empty:true},"CAMPAIGN_NO_ELIGIBLE_REPLY"]])test("positive empty evidence "+code,async()=>{
 const f=fixture(o);const r=await f.run();verify(r,"none");assert.equal(r.outcomeCode,code);assert.ok(f.calls.includes("commit"));
 assert.ok(!f.calls.includes("claim"));assert.ok(!f.calls.includes("prepare"));assert.ok(!f.calls.includes("dispatch"));
});
test("notification-only scope without notification gate is not a completed empty result",async()=>{
 const f=fixture({scope:{repliesEnabled:false},env:{SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED:"false"}});verify(await f.run(),"review");assert.ok(!f.calls.includes("claim"));
});
test("a campaign that did not request notifications does not require notification gate",async()=>{
 const f=fixture({scope:{notificationsEnabled:false},env:{SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED:"false"}});verify(await f.run(),"completed",1);
});
for(const status of ["suppressed","review"])test("terminal pre-provider "+status+" never contacts Gmail",async()=>{
 const f=fixture({disposition:status});const r=await f.run();verify(r,status==="review"?"review":"completed");
 assert.equal(r.outcomeCode,status==="review"?"CAMPAIGN_REPLY_REVIEW_REQUIRED":"CAMPAIGN_REPLY_SUPPRESSED");assert.ok(!f.calls.includes("dispatch"));
});
for(const flag of FLAGS)test("fail closed before database without "+flag,async()=>{
 const f=fixture({env:{[flag]:"false"}});assert.equal(f.configured(),false);verify(await f.run(),"review");assert.deepEqual(f.calls,[]);
});
for(const o of [{mode:"pilot"},{mode:"blocked"},{registration:false},{provider:false},{noGuard:true},{env:{ADMIN_USERNAME:""}}])test("no prior authority or configuration "+JSON.stringify(o),async()=>{
 const f=fixture(o);verify(await f.run(),"review");assert.deepEqual(f.calls,[]);
});
for(const o of [{scopeResult:Object.freeze({status:"disabled"})},{scope:{repliesEnabled:1}},{scope:{notificationsEnabled:0}},{scope:{stage:"registration_outreach"}},{scope:{expiresAt:0}},{scope:{replyAuthorized:true}},
 {scope:{campaignRunId:REQUEST}},{reconcile:{unresolvedAttemptsPresent:true}},{reconcile:{ownershipVerified:false}},{holds:[{blocked:1}]},
 {pageResult:null},{page:{hasMore:true}},{page:{campaignRequestId:GEN}},{page:{queueClaimAuthorized:true}},{substitute:true},{fail:"commit"}])test("unconfirmed preflight never claims "+JSON.stringify(o),async()=>{
 const f=fixture(o);verify(await f.run(),"review");assert.ok(!f.calls.includes("claim"));assert.ok(!f.calls.includes("dispatch"));
});
for(const o of [{claimResult:null},{claim:{incomingId:"f".repeat(64)}},{claim:{campaignRequestId:GEN}},{claim:{commitConfirmed:false}},
 {claim:{replyAuthorized:true}},{claim:{memberId:99}},{forgedDraft:true},{draft:{providerThreadId:"another"}},{draft:{transmissionAuthorized:true}},
 {disposition:"suppressed",dispositionOverride:{suppressionPersisted:false}},{disposition:"review",dispositionOverride:{commitConfirmed:false}},
 {fail:"prepare"},{fail:"claim"}])test("unconfirmed claim or draft never dispatches "+JSON.stringify(o),async()=>{
 const f=fixture(o);verify(await f.run(),"review");assert.ok(!f.calls.includes("dispatch"));assert.ok(f.calls.filter(x=>x==="claim").length<=1);
});
for(const o of [{fail:"dispatch"},{accepted:{status:"intent_recorded"}},{accepted:{acceptedProviderThreadId:"wrong"}},{accepted:{acceptedProviderMessageId:"incoming"}},
 {accepted:{acceptedProviderMessageId:"original"}},{accepted:{commitConfirmed:false}},{accepted:{queueStatus:"processing"}},{accepted:{authorityFingerprint:DIGEST}},{accepted:{attemptId:CLAIM}},{accepted:{originalProviderMessageId:"incoming"}},{accepted:{messageDigest:"bad"}},{accepted:{specialistDigest:"a".repeat(64)}}])test("uncertain send stays in review without automatic retry "+JSON.stringify(o),async()=>{
 const f=fixture(o);verify(await f.run(),"review");assert.equal(f.calls.filter(x=>x==="dispatch").length,1);
});
for(const stage of ["scope","reconcile","holds","candidates","commit","claim","prepare","dispatch"])for(const reason of ["gate","admin","db","model","cancel"])test(stage+" interruption "+reason,async()=>{
 const f=fixture({boundary(s,e,c){if(s!==stage)return;if(reason==="gate")e[flag]="false";if(reason==="admin")e.ADMIN_USERNAME="other";if(reason==="db")e.DATABASE_URL="another";if(reason==="model")e.SKIPPER_COMMERCIAL_AI_MODEL="other";if(reason==="cancel")c.abort();}});
 const r=await f.run();verify(r,"review",stage==="dispatch"?1:0);
 assert.equal(f.calls.filter(x=>x==="dispatch").length,stage==="dispatch"?1:0);
});


// Compose the actual production adapter, actual orchestrator and actual
// reply-stage implementation with synthetic storage/provider boundaries.
function compose(o={}){
 const f=fixture(o),events=[],finalized=[];
 Object.assign(f.env,{SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED:"true",SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED:"true",SKIPPER_OUTREACH_SEND_ENABLED:"true"});
 function load(name,deps){
  const js=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/"+name+".ts"),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m={exports:{}};new Function("require","module","exports","process",js)(id=>{if(id==="server-only")return {};if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},m,m.exports,{env:f.env});return m.exports;
 }
 const panic=()=>{throw Error("legacy worker must never be invoked");};
 const adapter=load("skipper-commercial-execution",{
  "./skipper-commercial-pilot-scope":{loadSkipperCommercialPilotScope:panic},
  "./skipper-commercial-execution-store":{
    async acquireSkipperCommercialExecution(){events.push("acquire");return RUN;},
    async assertSkipperCommercialExecution(r){assert.equal(r,RUN);},
    async recordSkipperCommercialStage(r,s){assert.equal(r,RUN);events.push(s);},
    async finalizeSkipperCommercialExecution(r,outcome){assert.equal(r,RUN);events.push("finalize");finalized.push({...outcome});}},
  "./skipper-commercial-orchestrator":load("skipper-commercial-orchestrator",{}),
  "./skipper-commercial-pagination":{advanceSkipperCommercialPagination:panic},
  "./skipper-commercial-pagination-store":{loadSkipperPaginationCheckpoint:panic,persistSkipperPaginationCheckpoint:panic},
  "./skipper-correspondence-store":{syncSkipperCorrespondencePage:panic},
  "./skipper-registration-outreach-delivery":{deliverAutomaticSkipperRegistrationOutreach:panic},
  "./skipper-incoming-reply-worker":{runSkipperIncomingReplyWorker:panic},
  "./skipper-commercial-ai-provider":{isSkipperCommercialProviderConfigured:()=>true},
  "./skipper-campaign-registration-stage":{readSkipperCommercialExecutionMode:()=>"campaign",async runSkipperCampaignRegistrationStage(){events.push("registration");return {status:"completed",sent:1,review:0};}},
  "./skipper-campaign-registration-claim":{campaignRegistrationEnabled:()=>true},
  "./skipper-campaign-incoming-scan-stage":{async runSkipperCampaignIncomingScanStage(){events.push("scan");return Object.freeze({status:"complete",campaignRunId:RUN,processed:0,nextPageToken:null,scanCompleted:true,commitConfirmed:true,mailboxReadAuthorized:false,persistenceAuthorized:false,...restricted});}},
  "./skipper-campaign-reply-stage":f.api
 });
 return {...f,events,finalized,execute:()=>adapter.runSkipperCommercialExecution(f.ctrl.signal)};
}
for(const [name,opts,expected,sent] of [["sent",{},"completed",1],["suppressed",{disposition:"suppressed"},"completed",0],
 ["no replies",{scope:{repliesEnabled:false}},"completed",0],["uncertain provider",{fail:"dispatch"},"review",0],
 ["unresolved previous",{reconcile:{unresolvedAttemptsPresent:true}},"review",0]])test("synthetic adapter-to-stage chain "+name,async()=>{
 const f=compose(opts),r=await f.execute();assert.equal(r.status,expected);assert.equal(r.replySentCount,sent);
 assert.equal(r.registrationSentCount,1);assert.equal(f.finalized.length,1);assert.equal(f.finalized[0].status,expected);
 assert.ok(f.events.indexOf("scan")<f.events.indexOf("registration"));assert.ok(f.events.indexOf("registration")<f.events.indexOf("incoming_replies"));
 assert.ok(f.calls.includes("scope"));assert.equal(f.calls.filter(x=>x==="dispatch").length,name==="sent"||name==="uncertain provider"?1:0);
});

// Dedicated validation-mode substitution security.
const validationModeKey =
  "SKIPPER_CAMPAIGN_VALIDATION_MODE";

const validationUrlKey =
  "SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL";

const validationTestUrl =
  "mysql://3NgLFcqZxAxMK2Q.skipper_camp_v1:synthetic-password@" +
  "gateway01.us-east-1.prod.aws.tidbcloud.com:4000/skipper_validation";

function dedicatedValidationEnv() {
  return {
    DATABASE_URL: undefined,
    VERCEL_ENV: "preview",
    [validationModeKey]: "true",
    [validationUrlKey]: validationTestUrl
  };
}

const validationSubstitutions = {
  password(e) {
    e[validationUrlKey] =
      validationTestUrl.replace(
        "synthetic-password",
        "substituted-password"
      );
  },
  schema(e) {
    e[validationUrlKey] =
      validationTestUrl.replace(
        "/skipper_validation",
        "/hero-market"
      );
  },
  disabled(e) {
    e[validationModeKey] = "false";
  },
  removed(e) {
    delete e[validationModeKey];
    delete e[validationUrlKey];
  },
  production(e) {
    e.VERCEL_ENV = "production";
  }
};


test("dedicated validation mode permits verified reply stage",
async () => {
  const f = fixture({env: dedicatedValidationEnv()});
  verify(await f.run(), "completed", 1);
});

for (const [reason, mutate] of
  Object.entries(validationSubstitutions)) {

  for (const stage of ["prepare", "dispatch"]) {

    test("validation substitution in reply stage: " +
      reason + " at " + stage, async () => {

      const f = fixture({
        env: dedicatedValidationEnv(),
        boundary(s,e) {
          if (s === stage) mutate(e);
        }
      });

      verify(
        await f.run(),
        "review",
        stage === "dispatch" ? 1 : 0
      );

      assert.equal(
        f.calls.filter(x => x === "dispatch").length,
        stage === "dispatch" ? 1 : 0
      );
    });
  }
}

test("committed external answer does not claim, draft or send",async()=>{const f=fixture({externallyAnswered:true});const r=await f.run();verify(r,"completed");assert.equal(r.outcomeCode,"CAMPAIGN_REPLY_ALREADY_ANSWERED");assert.ok(!f.calls.includes("claim")&&!f.calls.includes("prepare")&&!f.calls.includes("dispatch"));});
