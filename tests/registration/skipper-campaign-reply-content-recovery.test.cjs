const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {createHash}=require("node:crypto");
const compile=name=>ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/"+name+".ts"),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const compiled=compile("skipper-campaign-reply-content-recovery"),locked=compile("skipper-campaign-reply-locked-content"),disposition=compile("skipper-campaign-reply-disposition"),suppression=compile("skipper-correspondence-suppression"),preparation=compile("skipper-campaign-reply-preparation");
const RUN="11111111-1111-4111-8111-111111111111", REQUEST="22222222-2222-4222-8222-222222222222", GENERATION="33333333-3333-4333-8333-333333333333", CLAIM="44444444-4444-4444-8444-444444444444";
const ID="a".repeat(64), MAIL="skipper@example.test", KEY=createHash("sha256").update(MAIL).digest("hex");
const INTENT=Object.freeze({incomingId:ID,claimId:CLAIM,executionRunId:RUN,attemptId:"55555555-5555-4555-8555-555555555555",messageDigest:"e".repeat(64)});
const DISPATCH_FLAG="SKIPPER_CAMPAIGN_REPLY_DISPATCH_ENABLED";
const DISPOSITION_FLAG="SKIPPER_CAMPAIGN_REPLY_DISPOSITION_ENABLED";
const FLAGS=["CONTENT_RECOVERY","CLAIM_EXECUTION","MAILBOX","SCOPE","RECIPIENT","OWNERSHIP"].map(x=>"SKIPPER_CAMPAIGN_REPLY_"+x+"_ENABLED");
function harness(o={}){
 const env={ADMIN_USERNAME:"executive",[DISPOSITION_FLAG]:"true",[DISPATCH_FLAG]:"true",...Object.fromEntries(FLAGS.map(x=>[x,"true"])),...o.env};
 const controller=new AbortController(),calls=[];
 const boundary=s=>{calls.push(s);o.boundary?.(s,env,controller);};
 const identity={mailboxKey:KEY,agentId:"skipper",providerMessageId:"message",providerThreadId:"thread",campaignRequestId:REQUEST};
 const claim=Object.freeze({...identity,incomingId:ID,executionRunId:RUN,claimId:CLAIM,authorityGeneration:GENERATION,authorizedBy:1,memberId:101,commitConfirmed:true,claimWrittenInTransaction:true,transmissionAuthorized:false,...o.claim});
 const now=Date.now(), times={receivedAtMs:now-1000,providerAcceptedAtMs:now-2000};
 const scope=Object.freeze({stage:"incoming_replies",repliesEnabled:true,campaignRunId:RUN,campaignRequestId:REQUEST,authorityGeneration:GENERATION,authorizedBy:1,expiresAt:Math.floor(now/1000)+3600,fingerprintVersion:2,specialistConsultationEnabled:false,...o.scope});
 const recipient=Object.freeze({...times,incomingId:ID,memberId:101,recipientEmail:"client@example.test",recipientVerified:true,messageOwnershipVerified:true,commitConfirmed:false,replyScope:{scope},ownership:{ownership:{...identity,ownerRecordId:ID,ownerKind:"campaign",...o.owner}},...o.recipient});
 const row={...identity,...times,id:ID,authorityGeneration:GENERATION,authorizedBy:1,memberId:101,incomingRunId:RUN,outboundReservationId:"skipper-"+"c".repeat(64),registrationAttemptId:CLAIM,originalProviderMessageId:"original",contentEncrypted:"synthetic",...o.row};
 const content=Object.freeze({...times,id:ID,providerMessageId:"message",providerThreadId:"thread",senderEmail:"client@example.test",recipientMailbox:MAIL,authenticatedDecryptionConfirmed:true,untrustedContent:true,replyAuthorized:false,transmissionAuthorized:false,notificationAuthorized:false,subject:"Question",bodyText:"synthetic message",...o.content});
 let durable={suppressed:false,status:"processing"},working={...durable},transportSignal;
 const tx={async execute(q){
   if(q.text.includes("UPDATE skipper_correspondence_preferences")){
     boundary("suppress");assert.match(q.text,/suppressedAt IS NULL/);assert.match(q.text,/BINARY recipientEmail = BINARY/);
     assert.deepEqual(q.values,[101,"client@example.test",scope.expiresAt]);
     assert.doesNotMatch(q.text,/DELETE|INSERT|consentRecordedAt\s*=/i);
     if(!working.suppressed)working.suppressed=true;
     return [o.prefMutation??{affectedRows:1},[]];
   }
   if(q.text.includes("FROM skipper_correspondence_preferences")&&/^\s*SELECT/.test(q.text)){
     boundary("prefReadback");assert.match(q.text,/LIMIT 2 FOR UPDATE/);
     return [o.prefRows??[{memberId:101,recipientEmail:"client@example.test",suppressionVerified:working.suppressed?1:0}],[]];
   }
   // Readback also ends with FOR UPDATE, so recognize the actual mutation
   // by its statement prefix rather than a substring.
   if(/^\s*UPDATE skipper_campaign_reply_queue/.test(q.text)){
     boundary("queueUpdate");
     assert.match(q.text,/q.status = 'processing'/);assert.match(q.text,/q.completedAt IS NULL/);
     assert.match(q.text,/p.suppressedAt IS NOT NULL/);assert.match(q.text,/p.suppressedAt IS NULL/);
     for(const value of [ID,CLAIM,RUN,REQUEST,GENERATION,KEY,"skipper","message","thread",101,1,"client@example.test",scope.expiresAt])assert.ok(q.values.includes(value));
     assert.doesNotMatch(q.text.split("WHERE")[0],/claimId\s*=/i); // exact claim occurs only in WHERE
     assert.equal(working.status,"processing");
     assert.equal(q.values[0],working.suppressed?"suppressed":"review");
     working.status=q.values[0];
     return [o.queueMutation??{affectedRows:1},[]];
   }
   if(q.text.includes("AS completionVerified")){
     boundary("queueReadback");assert.match(q.text,/LIMIT 2 FOR UPDATE/);assert.ok(q.values.includes(ID));
     return [o.queueRows??[{...identity,incomingId:ID,claimId:CLAIM,executionRunId:RUN,authorityGeneration:GENERATION,memberId:101,authorizedBy:1,status:working.status,completionVerified:1,...o.finalRow}],[]];
   }
   boundary("read");assert.match(q.text,/q.status = 'processing'/);assert.ok(q.values.includes(CLAIM));return [o.rows??[row],[]];
 }};
 const deps={
 "./skipper-correspondence-db":{async withSkipperCorrespondenceDb(s,fn){
   transportSignal=s;boundary("dispatchDb");working={...durable};
   const result=await fn({transaction:cb=>cb(tx)});boundary("commit");return o.substitute?{...result}:result;
 }},
 "server-only":{},"node:crypto":require("node:crypto"),
 "drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})},
 "./skipper-commercial-db":{async withSkipperCommercialDb(fn){boundary("db");working={...durable};let r;try{r=await fn({transaction:cb=>cb(tx)});}catch(e){working={...durable};throw e;}durable={...working};boundary("commit");if(o.commitFailure)throw Error("UNCERTAIN_COMMIT");return o.substitute?{...r}:r;}},
 "./skipper-authority-generation":{isSkipperAuthorityGeneration:x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x)},
 "./skipper-campaign-reply-mailbox":{createSkipperCampaignReplyMailboxGuard:()=>({assertIdentity(k,a){assert.equal(k,KEY);assert.equal(a,"skipper");}})},
 "./skipper-google-config":{getSkipperGoogleConfig:()=>({mailbox:MAIL})},
 "./skipper-campaign-reply-recipient":{async inspectLockedSkipperCampaignReplyRecipient(t,r,i){assert.equal(t,tx);assert.equal(r,RUN);assert.equal(i,ID);boundary("recipient");return o.noRecipient||working.suppressed||working.status!=="processing"?null:recipient;}},
 "./skipper-campaign-attempt-reconciliation":{async inspectLockedSkipperCampaignAttemptReconciliation(){boundary("reconcile");return Object.freeze({runId:RUN,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedAttemptsPresent:false,transmissionAuthorized:false,...o.reconciliation});},
 async inspectLockedSkipperCampaignReplyDispatchReconciliation(t,r,i,s){
  assert.equal(t,tx);assert.equal(r,RUN);assert.equal(i,INTENT);assert.equal(s,transportSignal);
  boundary("dispatchReconcile");
  return Object.freeze({runId:RUN,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedAttemptsPresent:false,transmissionAuthorized:false,...o.dispatchReconciliation});
 }},
 "./skipper-campaign-incoming-encryption-binding":{normalizeSkipperCampaignIncomingBinding:x=>Object.freeze(x)},
 "./skipper-campaign-incoming-content-envelope":{decryptSkipperCampaignIncomingContent(b,c,s,m){boundary("decrypt");assert.equal(b.id,ID);assert.equal(c,"synthetic");assert.equal(s,"client@example.test");assert.equal(m,MAIL);if(o.decryptFailure)throw Error("INVALID_CIPHERTEXT");return content;}},
 "./skipper-campaign-reply-grant-evidence":{async inspectLockedSkipperCampaignReplyGrant(t,s){assert.equal(t,tx);assert.equal(s,scope);boundary("grant");if(o.grantFailure)throw Error("INVALID_GRANT");return Object.freeze({requestFingerprint:"f".repeat(64),specialistConsultationRequired:s.specialistConsultationEnabled,grantVerified:true,transmissionAuthorized:false});}},
 "./skipper-database-integer":{parseSkipperDatabaseInteger:v=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:typeof v==="string"&&/^(0|[1-9][0-9]*)$/.test(v)?Number(v):NaN},
 "./skipper-correspondence-identity":{normalizeCorrespondenceAddress:v=>v},
 "./skipper-campaign-reply-draft":{async draftSkipperCampaignReply(c,signal){boundary("draft");assert.equal(c,claim);if(o.draftFailure)throw Error("DRAFT_UNAVAILABLE");return Object.freeze({status:"drafted",claimId:CLAIM,incomingId:ID,executionRunId:RUN,memberId:101,persistedAuthorityRevalidated:true,replyAuthorized:false,transmissionAuthorized:false,notificationAuthorized:false,delegationAuthorized:false,automaticRetryAllowed:false,...o.draftResult});}}
 };
 const mod={exports:{}},shared={exports:{}},disp={exports:{}},classifier={exports:{}},prep={exports:{}};
 const requireDependency=id=>{if(id==="./skipper-campaign-database-binding")return require("./skipper-campaign-database-binding-fixture.cjs")(env);if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];};
 new Function("require","module","exports","process",locked)(requireDependency,shared,shared.exports,{env});
 deps["./skipper-campaign-reply-locked-content"]=shared.exports;
 new Function("require","module","exports","process",compiled)(requireDependency,mod,mod.exports,{env});
 new Function("require","module","exports","process",suppression)(requireDependency,classifier,classifier.exports,{env});
 deps["./skipper-correspondence-suppression"]=classifier.exports;
 new Function("require","module","exports","process",disposition)(requireDependency,disp,disp.exports,{env});
 deps["./skipper-campaign-reply-disposition"]=disp.exports;
 new Function("require","module","exports","process",preparation)(requireDependency,prep,prep.exports,{env});
 return {calls,dispatch:(i=INTENT)=>shared.exports.withLockedSkipperCampaignReplyDispatch(claim,i,async(t,v,current,s)=>{
   assert.equal(t,tx);assert.equal(s,transportSignal);assert.equal(v.content,content);assert.equal(v.outboundReservationId,row.outboundReservationId);assert.equal(v.providerAcceptedAtMs,row.providerAcceptedAtMs);
   current();boundary("dispatchCallback");current();return Object.freeze({ready:true});
 },controller.signal),state:()=>({...durable}),run:()=>mod.exports.recoverSkipperCampaignReplyContent(claim,controller.signal),
   screen:()=>disp.exports.screenSkipperCampaignReplyClaim(claim,controller.signal),
   review:()=>disp.exports.markSkipperCampaignReplyForReview(claim,controller.signal),
   prepare:()=>prep.exports.prepareSkipperCampaignReply(claim,controller.signal),
   classify:classifier.exports.requestsSkipperCampaignReplySuppression};
}
test("recover only after persisted claim revalidation",async()=>{const h=harness();const r=await h.run();assert.equal(r.commitConfirmed,true);assert.equal(r.content.untrustedContent,true);assert.equal(r.draftAuthorized,false);assert.equal(r.transmissionAuthorized,false);assert.deepEqual(h.calls,["db","recipient","reconcile","grant","read","decrypt","commit"]);});
for(const flag of FLAGS)test("disabled "+flag,async()=>{const h=harness({env:{[flag]:"false"}});await assert.rejects(h.run());assert.deepEqual(h.calls,[]);});
for(const o of [{claim:{commitConfirmed:false}},{claim:{mailboxKey:"wrong"}},{scope:{expiresAt:1}},{scope:{repliesEnabled:false}},{scope:{authorityGeneration:RUN}},{owner:{providerThreadId:"foreign"}},{recipient:{memberId:999}},{noRecipient:true},{reconciliation:{unresolvedAttemptsPresent:true}},{rows:[]},{rows:[{},{}]},{row:{memberId:999}},{row:{providerMessageId:"foreign"}},{row:{receivedAtMs:1}}])test("reject before decryption "+JSON.stringify(o),async()=>{const h=harness(o);await assert.rejects(h.run());assert.equal(h.calls.includes("decrypt"),false);});
for(const o of [{decryptFailure:true},{content:{untrustedContent:false}},{content:{transmissionAuthorized:true}},{commitFailure:true},{substitute:true}])test("reject recovery outcome "+JSON.stringify(o),async()=>{await assert.rejects(harness(o).run());});
for(const stage of ["recipient","reconcile","grant","read","decrypt","commit"]){
 test("revocation at "+stage,async()=>{await assert.rejects(harness({boundary(s,e){if(s===stage)e[FLAGS[0]]="false";}}).run());});
 test("cancellation at "+stage,async()=>{await assert.rejects(harness({boundary(s,e,c){if(s===stage)c.abort();}}).run());});
}

test("grant verification precedes decryption",async()=>{const h=harness({grantFailure:true});await assert.rejects(h.run());assert.equal(h.calls.includes("decrypt"),false);});
test("V3 consultation policy preserved",async()=>{const r=await harness({scope:{fingerprintVersion:3,specialistConsultationEnabled:true}}).run();assert.equal(r.specialistConsultationRequired,true);assert.equal(r.authorityFingerprint,"f".repeat(64));});

const OPT_OUT={subject:"Re: Welcome",bodyText:"STOP"};
const START={suppressed:false,status:"processing"};
const SUPPRESSED={suppressed:true,status:"suppressed"};
const REVIEW={suppressed:false,status:"review"};
const MUTATIONS=["suppress","queueUpdate"];
function restricted(r){
 assert.ok(Object.isFrozen(r));assert.equal(r.commitConfirmed,true);
 for(const key of ["draftAuthorized","replyAuthorized","transmissionAuthorized","notificationAuthorized","delegationAuthorized","ownershipReleaseAllowed","automaticRetryAllowed"])assert.equal(r[key],false);
 assert.doesNotMatch(JSON.stringify(r),/STOP|client@example\.test|synthetic message|contentEncrypted|bodyText/);
}
test("standalone STOP with ordinary subject is an explicit opt-out",()=>{const h=harness();for(const [s,b] of [["Re: Welcome","STOP"],["STOP!","Thanks"],["Welcome","Unsubscribe"],["Welcome","Please do not contact me"],["Opt out",""],["Welcome","No more emails"]])assert.equal(h.classify(s,b),true,s+" / "+b);assert.equal(h.classify("Welcome","I would like more information."),false);});
test("ordinary screen stays read-only and never grants drafting",async()=>{const h=harness();const r=await h.screen();restricted(r);assert.equal(r.status,"draft_pending");assert.equal(r.queueCompleted,false);assert.equal(r.suppressionPersisted,false);assert.deepEqual(h.state(),START);assert.deepEqual(h.calls,["db","recipient","reconcile","grant","read","decrypt","commit"]);});
test("suppression and exact queue completion commit together",async()=>{const h=harness({content:OPT_OUT});const r=await h.screen();restricted(r);assert.equal(r.status,"suppressed");assert.equal(r.suppressionPersisted,true);assert.equal(r.queueCompleted,true);assert.deepEqual(h.state(),SUPPRESSED);assert.deepEqual(h.calls,["db","recipient","reconcile","grant","read","decrypt","suppress","prefReadback","queueUpdate","queueReadback","commit"]);});
test("V3 specialist-required opt-out still does not draft",async()=>{const h=harness({content:OPT_OUT,scope:{fingerprintVersion:3,specialistConsultationEnabled:true},draftFailure:true});const r=await h.prepare();restricted(r);assert.deepEqual(h.state(),SUPPRESSED);assert.equal(h.calls.includes("draft"),false);});
test("opt-out is persisted even if live AI and send flags are absent",async()=>{const h=harness({content:OPT_OUT,env:{SKIPPER_COMMERCIAL_AI_ENABLED:"false",SKIPPER_LIVE_REPLY_DRAFT_ENABLED:"false",SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED:"false"}});assert.equal((await h.prepare()).status,"suppressed");assert.equal(h.calls.includes("draft"),false);});
test("review retains claim without changing contact permission",async()=>{const h=harness();const r=await h.review();restricted(r);assert.equal(r.status,"review");assert.equal(r.suppressionPersisted,false);assert.equal(r.queueCompleted,true);assert.deepEqual(h.state(),REVIEW);assert.equal(h.calls.includes("suppress"),false);});
test("opt-out takes precedence over review",async()=>{const h=harness({content:OPT_OUT});assert.equal((await h.review()).status,"suppressed");assert.deepEqual(h.state(),SUPPRESSED);});
test("already committed suppression cannot be reprocessed",async()=>{const h=harness({content:OPT_OUT});await h.screen();const count=h.calls.filter(c=>c==="suppress").length;await assert.rejects(h.screen());assert.equal(h.calls.filter(c=>c==="suppress").length,count);assert.deepEqual(h.state(),SUPPRESSED);});
test("completed review cannot be reset or requeued",async()=>{const h=harness();await h.review();await assert.rejects(h.screen());assert.deepEqual(h.state(),REVIEW);assert.equal(h.calls.filter(c=>c==="queueUpdate").length,1);});
test("read-only recovery remains available without disposition flag",async()=>{const h=harness({env:{[DISPOSITION_FLAG]:"false"}});assert.equal((await h.run()).commitConfirmed,true);assert.deepEqual(h.state(),START);});
for(const flag of [DISPOSITION_FLAG,...FLAGS])test("mutation disabled "+flag,async()=>{const h=harness({content:OPT_OUT,env:{[flag]:"false"}});await assert.rejects(h.screen());assert.deepEqual(h.calls,[]);assert.deepEqual(h.state(),START);});
for(const [name,o] of Object.entries({
 "uncommitted claim":{claim:{commitConfirmed:false}},
 "foreign claim binding":{claim:{campaignRequestId:RUN}},
 "wrong mailbox":{claim:{mailboxKey:"wrong"}},
 "wrong recipient":{content:{senderEmail:"foreign@example.test"}},
 "unverified decryption":{content:{authenticatedDecryptionConfirmed:false}},
 "not untrusted":{content:{untrustedContent:false}},
 "expired scope":{scope:{expiresAt:1}},
 "revoked consent or missing preference":{noRecipient:true},
 "unresolved prior attempt":{reconciliation:{unresolvedAttemptsPresent:true}},
 "forged grant":{grantFailure:true},
 "wrong member":{row:{memberId:999}},
 "wrong thread":{row:{providerThreadId:"foreign"}},
 "wrong ID":{content:{id:"foreign"}},
 "bad ciphertext":{decryptFailure:true},
 "non-string subject":{content:{subject:null}},
 "non-string body":{content:{bodyText:null}},
}))test("disposition rejects before writes: "+name,async()=>{const h=harness({...o,content:{...OPT_OUT,...o.content}});await assert.rejects(h.screen());assert.deepEqual(h.state(),START);assert.equal(h.calls.some(s=>MUTATIONS.includes(s)),false);});
for(const [name,o] of Object.entries({
 "zero preference rows":{prefMutation:{affectedRows:0}},
 "multiple preference rows":{prefMutation:{affectedRows:2}},
 "malformed preference result":{prefMutation:{}},
 "string mutation count":{prefMutation:{affectedRows:"1"}},
 "preference missing":{prefRows:[]},
 "preference ambiguous":{prefRows:[{},{}]},
 "wrong preference member":{prefRows:[{memberId:999,recipientEmail:"client@example.test",suppressionVerified:1}]},
 "wrong preference email":{prefRows:[{memberId:101,recipientEmail:"foreign@example.test",suppressionVerified:1}]},
 "no suppression readback":{prefRows:[{memberId:101,recipientEmail:"client@example.test",suppressionVerified:0}]},
 "zero queue rows":{queueMutation:{affectedRows:0}},
 "multiple queue rows":{queueMutation:{affectedRows:2}},
 "malformed queue result":{queueMutation:{}},
 "queue missing":{queueRows:[]},
 "queue ambiguous":{queueRows:[{},{}]},
 "wrong queue status":{finalRow:{status:"sent"}},
 "wrong queue claim":{finalRow:{claimId:RUN}},
 "wrong queue run":{finalRow:{executionRunId:REQUEST}},
 "wrong queue campaign":{finalRow:{campaignRequestId:RUN}},
 "wrong queue generation":{finalRow:{authorityGeneration:RUN}},
 "wrong queue member":{finalRow:{memberId:999}},
 "wrong queue approver":{finalRow:{authorizedBy:2}},
 "wrong queue mailbox":{finalRow:{mailboxKey:"foreign"}},
 "wrong queue agent":{finalRow:{agentId:"foreign"}},
 "wrong queue message":{finalRow:{providerMessageId:"foreign"}},
 "wrong queue thread":{finalRow:{providerThreadId:"foreign"}},
 "wrong queue incoming":{finalRow:{incomingId:"foreign"}},
 "queue completion missing":{finalRow:{completionVerified:0}},
}))test("atomic rollback: "+name,async()=>{const h=harness({content:OPT_OUT,...o});await assert.rejects(h.screen());assert.deepEqual(h.state(),START);assert.equal(h.calls.includes("commit"),false);});
for(const stage of ["recipient","reconcile","grant","read","decrypt","suppress","prefReadback","queueUpdate","queueReadback"]){
 test("cancellation rolls back disposition at "+stage,async()=>{const h=harness({content:OPT_OUT,boundary(s,e,c){if(s===stage)c.abort();}});await assert.rejects(h.screen());assert.deepEqual(h.state(),START);});
 test("disposition flag revocation rolls back at "+stage,async()=>{const h=harness({content:OPT_OUT,boundary(s,e){if(s===stage)e[DISPOSITION_FLAG]="false";}});await assert.rejects(h.screen());assert.deepEqual(h.state(),START);});
 test("authority revocation rolls back at "+stage,async()=>{const h=harness({content:OPT_OUT,boundary(s,e){if(s===stage)e[FLAGS[0]]="false";}});await assert.rejects(h.screen());assert.deepEqual(h.state(),START);});
}
for(const o of [{commitFailure:true},{substitute:true},{boundary(s,e,c){if(s==="commit")c.abort();}},{boundary(s,e){if(s==="commit")e[DISPOSITION_FLAG]="false";}}])test("uncertain commit returns no receipt or draft",async()=>{const h=harness({content:OPT_OUT,...o});await assert.rejects(h.prepare());assert.deepEqual(h.state(),SUPPRESSED);assert.equal(h.calls.includes("draft"),false);assert.equal(h.calls.filter(x=>x==="suppress").length,1);});
test("normal claim reaches guarded drafting only after committed screen",async()=>{const h=harness();const r=await h.prepare();assert.equal(r.status,"drafted");assert.equal(r.transmissionAuthorized,false);assert.deepEqual(h.state(),START);assert.deepEqual(h.calls,["db","recipient","reconcile","grant","read","decrypt","commit","draft"]);});
test("drafting error records a verified review, not a retry",async()=>{const h=harness({draftFailure:true});const r=await h.prepare();restricted(r);assert.equal(r.status,"review");assert.deepEqual(h.state(),REVIEW);assert.equal(h.calls.filter(s=>s==="draft").length,1);assert.equal(h.calls.filter(s=>s==="db").length,2);});
test("draft opt-out status must be independently verified; inconsistent status becomes review",async()=>{const h=harness({draftResult:{status:"suppression_required"}});const r=await h.prepare();assert.equal(r.status,"review");assert.deepEqual(h.state(),REVIEW);});
for(const o of [{draftResult:{claimId:RUN}},{draftResult:{transmissionAuthorized:true}},{draftResult:{persistedAuthorityRevalidated:false}}])test("untrusted draft result is never delivered",async()=>{const h=harness(o);assert.equal((await h.prepare()).status,"review");assert.deepEqual(h.state(),REVIEW);});
test("revocation during drafting retains processing claim for reconciliation",async()=>{const h=harness({draftFailure:true,boundary(s,e){if(s==="draft")e[DISPOSITION_FLAG]="false";}});await assert.rejects(h.prepare());assert.deepEqual(h.state(),START);assert.equal(h.calls.includes("queueUpdate"),false);});
test("review mutation failure remains processing and is never retried",async()=>{const h=harness({draftFailure:true,queueMutation:{affectedRows:0}});await assert.rejects(h.prepare());assert.deepEqual(h.state(),START);assert.equal(h.calls.filter(s=>s==="queueUpdate").length,1);});

test("dispatch-only reader uses the exact own-intent checker and shared transport signal",async()=>{
 const h=harness({reconciliation:{unresolvedAttemptsPresent:true}});assert.equal((await h.dispatch()).ready,true);
 assert.deepEqual(h.calls,["dispatchDb","recipient","dispatchReconcile","grant","read","decrypt","dispatchCallback","commit"]);
 await assert.rejects(h.run());assert.ok(h.calls.includes("reconcile"));
});
for(const o of [{dispatchReconciliation:{unresolvedAttemptsPresent:true}},{dispatchReconciliation:{runId:CLAIM}},{grantFailure:true},{noRecipient:true},{scope:{expiresAt:1}},{env:{[DISPATCH_FLAG]:"false"}},{substitute:true}])test("dispatch content fail-closed "+JSON.stringify(o),async()=>{await assert.rejects(harness(o).dispatch());});
test("foreign own intent rejected before DB",async()=>{const h=harness();await assert.rejects(h.dispatch(Object.freeze({...INTENT,claimId:RUN})));assert.equal(h.calls.length,0);});
for(const stage of ["dispatchReconcile","grant","read","decrypt","dispatchCallback"])test("dispatch authorization loss at "+stage,async()=>{const h=harness({boundary(s,e){if(s===stage)e[DISPATCH_FLAG]="false";}});await assert.rejects(h.dispatch());});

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


test("dedicated validation mode permits verified recovery",
async () => {
  const h = harness({env: dedicatedValidationEnv()});
  const r = await h.run();
  assert.equal(r.commitConfirmed, true);
  assert.equal(r.transmissionAuthorized, false);
});

for (const [reason, mutate] of
  Object.entries(validationSubstitutions)) {

  test("validation substitution blocks content recovery: " +
    reason, async () => {

    const h = harness({
      env: dedicatedValidationEnv(),
      boundary(s,e) {
        if (s === "recipient") mutate(e);
      }
    });

    await assert.rejects(h.run());
    assert.ok(!h.calls.includes("decrypt"));
  });
}
