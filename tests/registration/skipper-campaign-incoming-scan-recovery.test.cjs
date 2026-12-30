const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ts = require("typescript");

const root = path.resolve(__dirname, "../../src/lib/executive-agent");
const sql = (strings, ...values) => ({text: strings.join("?").replace(/\s+/g," ").trim(), values});
function load(name,deps={}) {
  const source = fs.readFileSync(path.join(root,name+".ts"),"utf8");
  const result = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert.equal(result.diagnostics.length,0);
  const module = {exports:{}};
  new Function("require","module","exports","process","console",result.outputText)(
    id => id==="server-only"?{}:id==="node:crypto"?crypto:id==="drizzle-orm"?{sql}:
      Object.hasOwn(deps,id)?deps[id]:assert.fail("Unexpected dependency "+id),
    module,module.exports,{env:deps.env||{}},{warn(){}} );
  return module.exports;
}
const uuid = n => `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`;
const runId=uuid("1"), requestId=uuid("2"), generation=uuid("3"), scanId=uuid("4"),
  outreachRunId=uuid("5"), attemptId=uuid("6"), reservation="skipper-"+"b".repeat(64),
  previous="skipper-"+"a".repeat(64);
const authority=load("skipper-authority-generation");
const integer=load("skipper-database-integer");
const policy=load("skipper-campaign-incoming-scan-checkpoint-policy");
const normalize=policy.normalizeSkipperCampaignIncomingScanCheckpoint;
const mailbox="mailbox@example.test", agentId="agent-1", mailboxKey=crypto.createHash("sha256").update(mailbox).digest("hex");
const msgId="incoming-message";
const incomingId=crypto.createHash("sha256").update(JSON.stringify(["skipper-campaign-incoming-v1",mailboxKey,msgId])).digest("hex");
const now=Date.now(), received=now-600000, created=(now-500000)*1000, updated=created-1000000;
const restricted={mailboxReadAuthorized:false,persistenceAuthorized:false,replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,ownershipReleaseAllowed:false,automaticRetryAllowed:false};
const source=fs.readFileSync(path.join(root,"skipper-campaign-incoming-scan-recovery.ts"),"utf8");
const flags=[...source.matchAll(/"(SKIPPER_[A-Z_]+_ENABLED)"/g)].map(m=>m[1]);
function fixture(o={}) {
  const env=Object.fromEntries(flags.map(flag=>[flag,"true"]));
  Object.assign(env,{ADMIN_USERNAME:"admin",SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY:"synthetic"},o.env);
  const controller=new AbortController(), calls=[], writes=[];
  const scope=Object.freeze({status:"selected",campaignRunId:runId,stage:"incoming_sync",
    campaignRequestId:requestId,authorityGeneration:generation,authorizedBy:1,
    authorizedAfter:Math.floor(now/1000)-3600,expiresAt:Math.floor(now/1000)+3600,
    repliesEnabled:true,notificationsEnabled:true,scopeVerified:true,schedulerLockedInTransaction:true,
    incomingReadAuthorized:false,commitConfirmed:false,replyAuthorized:false,notificationAuthorized:false,
    transmissionAuthorized:false,ownershipReleaseAllowed:false,...o.scope});
  const thread=Object.freeze({reservationId:reservation,registrationAttemptId:attemptId,
    registrationClaimId:uuid("7"),outreachRunId,campaignRequestId:requestId,authorityGeneration:generation,
    authorizedBy:1,memberId:9,recipientEmail:"member@example.test",providerMessageId:"initial-message",
    providerThreadId:"thread-1",providerAcceptedAtMs:received-1000,...o.thread});
  const checkpoint=normalize({campaignRequestId:requestId,authorityGeneration:generation,scanId,mailboxKey,agentId,authorizedBy:1,
    scanState:"running",checkpointVersion:308,lastRunId:runId,activeRunId:runId,
    conversationAfterReservationId:previous,continuationReservationId:reservation,continuationThreadId:"thread-1",
    afterProviderMessageId:"previous-message",afterInternalDateMs:received-500,
    attemptReservationId:reservation,attemptThreadId:"thread-1",completedThreadCount:3,
    examinedCount:0,excludedCount:0,contentNotConfirmedCount:0,persistedCount:0,outcomeCode:null,
    scanStartedAtUs:updated-1000000,scanCompletedAtUs:null,updatedAtUs:updated,...o.checkpoint});
  assert.ok(checkpoint);
  let state={owner:runId,checkpoint,screened:false,audit:null,status:"review"};
  const row={id:incomingId,mailboxKey,agentId,campaignRequestId:requestId,authorityGeneration:generation,
    incomingRunId:runId,outboundReservationId:reservation,registrationAttemptId:attemptId,authorizedBy:1,memberId:9,
    providerMessageId:msgId,providerThreadId:"thread-1",originalProviderMessageId:"initial-message",
    receivedAtMs:received,providerAcceptedAtMs:received-1000,encryptionBindingVersion:1,contentVersion:1,
    senderAddressMatched:1,cryptographicAuthenticationVerified:0,untrustedContent:1,createdAtUs:created,...o.row};
  const owner={mailboxKey,agentId,providerMessageId:msgId,providerThreadId:"thread-1",ownerKind:"campaign",
    ownerRecordId:incomingId,campaignRequestId:requestId,ownershipVersion:1,acquiredAtUs:created-100,...o.owner};
  const tx={async execute(q) {
    calls.push(q.text);
    if(q.text.startsWith("SELECT ownerId FROM")) return [state.owner&&!o.noLock?[{ownerId:state.owner}]:[]];
    if(q.text.startsWith("SELECT 1 AS blocked")) return [o.blockHold&&q.text.includes(o.blockHold)?[{blocked:1}]:[]];
    if(q.text.startsWith("SELECT id, mailboxKey")) return [o.persistenceRows||[row]];
    if(q.text.startsWith("SELECT mailboxKey, agentId")) return [[owner]];
    if(q.text.startsWith("SELECT 1 AS confirmed")) return [o.badTiming?[]:[{confirmed:1}]];
    if(q.text.startsWith("UPDATE skipper_campaign_incoming_scan_checkpoints")){
      writes.push("checkpoint");
      const [checkpointVersion,examinedCount,persistedCount,completedThreadCount,conversationAfterReservationId,
        continuationReservationId,continuationThreadId,afterProviderMessageId,afterInternalDateMs,outcomeCode]=q.values;
      state.checkpoint=normalize({...state.checkpoint,scanState:"ready",activeRunId:null,attemptReservationId:null,
        attemptThreadId:null,checkpointVersion,examinedCount,persistedCount,completedThreadCount,
        conversationAfterReservationId,continuationReservationId,continuationThreadId,afterProviderMessageId,
        afterInternalDateMs,outcomeCode,updatedAtUs:now*1000});
      assert.ok(state.checkpoint);
      return [{affectedRows:o.checkpointAffected??1}];
    }
    if(q.text.startsWith("INSERT INTO executive_agent_audit_logs")){
      writes.push("audit"); const [id,adminUserId,targetId,inputJson,outputJson]=q.values;
      state.audit={id,adminUserId,targetId,inputJson,outputJson,toolName:"skipper_campaign_incoming_recovery",
        actionType:"incoming_scan_reconciled",targetType:"campaign_incoming_scan_checkpoint",approvalStatus:"not_required"};
      return [{affectedRows:1}];
    }
    if(q.text.startsWith("SELECT id,adminUserId")) return [[{...state.audit,...o.audit}]];
    if(q.text.startsWith("UPDATE skipper_commercial_scheduler_runs")){
      writes.push("run");state.status="deferred";return [{affectedRows:o.runAffected??1}];
    }
    if(q.text.startsWith("SELECT runId,status,stage,outcomeCode")) return [[{runId,status:state.status,stage:"incoming_sync",
      outcomeCode:"INCOMING_SCAN_RECOVERED",synchronizedCount:1,registrationSentCount:0,replySentCount:0,reviewCount:0,...o.runReadback}]];
    if(q.text.startsWith("UPDATE skipper_commercial_scheduler_lock")){
      writes.push("release");state.owner=null;return [{affectedRows:o.releaseAffected??1}];
    }
    if(q.text.startsWith("SELECT ownerId,acquiredAt")) return [[{ownerId:state.owner,acquiredAt:null}]];
    assert.fail("Unexpected SQL "+q.text);
  }};
  const dependencies={
    env,
    "./skipper-commercial-db":{withSkipperCommercialDb:async cb=>cb({transaction:async fn=>{
      calls.push("transaction");const snapshot={...state};
      try{return await fn(tx)}catch(e){state=snapshot;throw e}
    }})},
    "./skipper-campaign-registration-claim":{campaignRegistrationEnabled:()=>!o.disabled},
    "./skipper-campaign-database-binding":{captureCampaignDatabaseBinding:()=>({}),campaignDatabaseBindingIsCurrent:()=>!o.drift},
    "./skipper-google-config":{getSkipperGoogleConfig:()=>({mailbox,agentId})},
    "./skipper-correspondence-identity":{normalizeCorrespondenceAddress:v=>v},
    "./skipper-database-integer":integer,"./skipper-authority-generation":authority,
    "./skipper-campaign-incoming-execution-fence":{inspectLockedSkipperInterruptedIncomingFence:async()=>o.busy?null:({
      runId,stage:"incoming_sync",ownershipVerified:true,schedulerLockedInTransaction:true,recoveryAuthorized:false,
      commitConfirmed:false,ownershipReleaseAllowed:false,transmissionAuthorized:false,...o.fence})},
    "./skipper-campaign-incoming-scope":{inspectLockedSkipperInterruptedIncomingScope:async()=>scope},
    "./skipper-campaign-conversation-threads":{inspectLockedSkipperInterruptedConversationThreads:async(_tx,id,cursor)=>{
      assert.equal(id,runId);assert.equal(cursor.afterReservationId,previous);
      return Object.freeze({status:"selected",scope,threads:o.noThread?[]:[thread],...restricted});
    }},
    "./skipper-campaign-attempt-reconciliation":{inspectLockedSkipperCampaignAttemptReconciliation:async()=>({
      runId,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedAttemptsPresent:!!o.unresolvedAttempts,...restricted})},
    "./skipper-campaign-incoming-scan-reconciliation":{inspectLockedSkipperCampaignIncomingScanReconciliation:async()=>({
      runId,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedScansPresent:!!o.unresolvedScans,
      currentRunReadyPresent:true,reconciliationEvidenceOnly:true,commitConfirmed:false,...restricted})},
    "./skipper-campaign-incoming-scan-checkpoint-store":{readLockedSkipperCampaignIncomingScanCheckpoint:async()=>
      o.badReadback&&state.checkpoint.scanState==="ready"?{...state.checkpoint,checkpointVersion:999}:state.checkpoint},
    "./skipper-campaign-incoming-scan-checkpoint-policy":policy,
    "./skipper-incoming-message-ownership":{deriveSkipperCampaignIncomingId:(m,p)=>crypto.createHash("sha256").update(JSON.stringify(["skipper-campaign-incoming-v1",m,p])).digest("hex")},
    "./skipper-campaign-incoming-suppression":{
      screenLockedSkipperCampaignIncomingSuppression:async(_tx,s,t,e,m,k,a)=>{
        assert.equal(e.persistedRecordId,incomingId);assert.equal(e.persistedCount,1);
        assert.equal(e.commitConfirmed,false);assert.equal(e.transmissionAuthorized,false);
        assert.ok(Object.isFrozen(e));assert.equal(m,mailbox);assert.equal(k,mailboxKey);assert.equal(a,agentId);
        if(o.screenFails)throw Error("screen failed");
        state.screened=true;writes.push("screen");
        if(o.abortAtScreen)controller.abort();
        if(o.revokeAtScreen)env.SKIPPER_CAMPAIGN_INCOMING_RECOVERY_ENABLED="false";
        return Object.freeze({incomingId,memberId:9,campaignRunId:runId,screeningRecordedInTransaction:true,
          suppressionPersisted:!!o.suppressed,commitConfirmed:false,...restricted});
      },
      assertLockedSkipperCampaignIncomingSuppressionCoverage:async()=>{
        assert.ok(state.screened);if(o.coverageFails)throw Error("coverage failed");
        return {campaignRequestId:requestId,campaignRunId:runId,suppressionCoverageVerified:true,commitConfirmed:false,...restricted};
      }
    }
  };
  const {recoverSkipperInterruptedIncomingScan:recover}=load("skipper-campaign-incoming-scan-recovery",dependencies);
  return {run:()=>recover(controller.signal),controller,calls,writes,state:()=>state,checkpoint};
}
test("one persisted reply reconciles, preserving both safe cursors",async()=>{
  const f=fixture();assert.equal(await f.run(),true);
  assert.deepEqual(f.writes,["screen","checkpoint","audit","run","release"]);
  const s=f.state();assert.equal(s.owner,null);assert.equal(s.status,"deferred");
  assert.equal(s.checkpoint.checkpointVersion,309);assert.equal(s.checkpoint.scanState,"ready");
  assert.equal(s.checkpoint.conversationAfterReservationId,previous);
  assert.equal(s.checkpoint.afterProviderMessageId,"previous-message");
  assert.equal(s.checkpoint.persistedCount,1);assert.equal(s.checkpoint.examinedCount,1);
  assert.equal(s.checkpoint.completedThreadCount,3);assert.equal(s.checkpoint.scanCompletedAtUs,null);
  assert.equal(JSON.parse(s.audit.outputJson).transmissionAuthorized,false);
  assert.equal(await f.run(),false);assert.equal(f.writes.length,5);
});
test("verified opt-out clears continuation and advances only suppressed conversation",async()=>{
  const f=fixture({suppressed:true});assert.equal(await f.run(),true);
  const cp=f.state().checkpoint;assert.equal(cp.conversationAfterReservationId,reservation);
  assert.equal(cp.continuationReservationId,null);assert.equal(cp.afterProviderMessageId,null);
  assert.equal(cp.completedThreadCount,4);assert.equal(cp.scanCompletedAtUs,null);
});
for(const [name,opts] of [
  ["explicit recovery flag absent",{env:{SKIPPER_CAMPAIGN_INCOMING_RECOVERY_ENABLED:undefined}}],
  ["campaign disabled",{disabled:true}],["no scheduler lock",{noLock:true}],["normal busy run",{busy:true}]
])test(name,async()=>{const f=fixture(opts);assert.equal(await f.run(),false);assert.deepEqual(f.writes,[])});
for(const [name,opts] of [
  ["unknown delivery outcome",{unresolvedAttempts:true}],["registration hold",{blockHold:"registration_outreach_queue"}],
  ["legacy reply hold",{blockHold:"skipper_incoming_reply_queue"}],["campaign reply hold",{blockHold:"skipper_campaign_reply_queue"}],
  ["pending outreach notification",{blockHold:"email_notifications"}],["other review run",{blockHold:"scheduler_runs"}],
  ["outbound attempt on old run",{blockHold:"campaign_transmission_attempts"}],["reply attempt on old run",{blockHold:"campaign_reply_attempts"}],
  ["missing stored reply",{persistenceRows:[]}],["multiple stored replies",{persistenceRows:[{},{}]}],
  ["wrong run",{row:{incomingRunId:outreachRunId}}],["wrong message ID",{row:{id:"0".repeat(64)}}],
  ["wrong thread",{row:{providerThreadId:"other"}}],["wrong member",{row:{memberId:10}}],
  ["wrong authority generation",{row:{authorityGeneration:uuid("8")}}],["wrong ownership",{owner:{ownerKind:"legacy"}}],
  ["wrong ownership record",{owner:{ownerRecordId:"0".repeat(64)}}],["wrong timestamps",{badTiming:true}],
  ["no eligible conversation",{noThread:true}],["expired authority",{scope:{expiresAt:Math.floor(now/1000)-1}}],
  ["database drift",{drift:true}],["screening failure",{screenFails:true}],["coverage failure",{coverageFails:true}],
  ["cancellation during screening",{abortAtScreen:true}],["revocation during screening",{revokeAtScreen:true}],
  ["checkpoint update unconfirmed",{checkpointAffected:0}],["checkpoint readback mismatch",{badReadback:true}],
  ["another unresolved scan",{unresolvedScans:true}],["audit readback mismatch",{audit:{inputJson:"bad"}}],
  ["run update unconfirmed",{runAffected:0}],["run readback mismatch",{runReadback:{status:"review"}}],["release unconfirmed",{releaseAffected:0}]
])test(name+" retains original review and lock",async()=>{
  const f=fixture(opts);await assert.rejects(f.run(),/CAMPAIGN_INCOMING_RECOVERY_UNCONFIRMED/);
  assert.equal(f.state().owner,runId);assert.equal(f.state().checkpoint,f.checkpoint);
  assert.equal(f.state().status,"review");assert.equal(f.state().screened,false);assert.equal(f.state().audit,null);
});
test("preaborted request opens no database transaction",async()=>{
  const f=fixture();f.controller.abort();await assert.rejects(f.run());assert.deepEqual(f.calls,[]);
});
test("interrupted fence uses only read queries, exact stage and aged finalized review",async()=>{
  const {inspectLockedSkipperInterruptedIncomingFence:inspect}=load("skipper-campaign-incoming-execution-fence",{"./skipper-authority-generation":authority});
  const calls=[];const tx={async execute(q){calls.push(q.text);return [calls.length===1?
    [{lockId:"skipper-commercial",ownerId:runId,acquiredAt:new Date()}]:
    [{runId,status:"review",stage:"incoming_sync",outcomeCode:"EXECUTION_INTERRUPTED"}]]}};
  const result=await inspect(tx,runId);assert.ok(result);assert.equal(result.recoveryAuthorized,false);
  assert.equal(calls.length,2);assert.match(calls[1],/completedAt <= UTC_TIMESTAMP\(\) - INTERVAL 3 MINUTE/);
  assert.match(calls[1],/registrationSentCount = 0 AND replySentCount = 0/);
  assert.ok(calls.every(q=>q.startsWith("SELECT")));
});
