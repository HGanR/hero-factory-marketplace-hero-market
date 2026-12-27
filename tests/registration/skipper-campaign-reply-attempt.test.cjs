const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const ts=require("typescript");
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
const source=name=>fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/"+name+".ts"),"utf8");
function load(name,deps,env={}){
 const js=ts.transpileModule(source(name),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const m={exports:{}};
 new Function("require","module","exports","process",js)(id=>{if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},m,m.exports,{env});
 return m.exports;
}
const flags=["SKIPPER_CAMPAIGN_REPLY_ATTEMPT_ENABLED","SKIPPER_CAMPAIGN_REPLY_DISPOSITION_ENABLED",
 "SKIPPER_CAMPAIGN_REPLY_DRAFT_ENABLED","SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
 "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED","SKIPPER_OUTREACH_SEND_ENABLED",
 "SKIPPER_AUTOMATIC_REPLY_SEND_ENABLED","SKIPPER_LIVE_REPLY_DRAFT_ENABLED"];
const id=n=>`${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`;
const fields=["incomingId","attemptId","claimId","executionRunId","campaignRequestId","authorityGeneration",
 "authorizedBy","memberId","mailboxKey","agentId","incomingProviderMessageId","originalProviderMessageId","providerThreadId",
 "authorityFingerprint","recipientDigest","incomingCiphertextDigest","contentDigest","messageDigest","specialistDigest"];
const common={"server-only":{},"node:crypto":crypto};
const identity=load("skipper-correspondence-identity",common);
const mime=load("skipper-threaded-reply-mime",{...common,"./skipper-correspondence-identity":identity});
const integers=load("skipper-database-integer",common);
function fixture(o={}){
 const env=Object.fromEntries(flags.map(f=>[f,"true"]));
 Object.assign(env,o.env);
 const claim=Object.freeze({incomingId:"a".repeat(64),claimId:id("1"),executionRunId:id("2"),campaignRequestId:id("3"),authorityGeneration:id("4"),
  authorizedBy:1,memberId:101,mailboxKey:"b".repeat(64),agentId:"skipper",providerMessageId:"incoming",providerThreadId:"thread",commitConfirmed:true,...o.claim});
 const content=Object.freeze({senderEmail:"client@example.test",subject:"Question about services",bodyText:"Can you explain the service?",internetMessageId:"<incoming@example.test>",...o.content});
 const grant=Object.freeze({requestFingerprint:"f".repeat(64),specialistConsultationRequired:!!o.specialist,...o.grant});
 const draft=Object.freeze({status:"drafted",claimId:claim.claimId,incomingId:claim.incomingId,executionRunId:claim.executionRunId,memberId:claim.memberId,
  recipientEmail:content.senderEmail,providerMessageId:claim.providerMessageId,providerThreadId:claim.providerThreadId,internetMessageId:content.internetMessageId,
  originalSubject:content.subject,bodyText:"Thank you. Here is information about the service.",authorityFingerprint:grant.requestFingerprint,
  contentDigest:hash(JSON.stringify([content.subject,content.bodyText])),persistedAuthorityRevalidated:true,transmissionAuthorized:false,
  ...(o.specialist?{specialistEvidence:Object.freeze({role:"specialist",contentDigest:hash(JSON.stringify([content.subject,content.bodyText]))})}:{}),...o.draft});
 const verified=Object.freeze({content,grant,incomingCiphertextDigest:hash("ciphertext"),originalProviderMessageId:"original",...o.verified});
 const calls=[],queries=[],controller=new AbortController();
 let state={journal:null,queueStatus:"processing"},mode="intent";
 function boundary(stage){calls.push(stage);o.boundary?.(stage,env,controller);if(o.fail===stage)throw Error("Injected failure "+stage);}
 async function transact(fn){
  const working=structuredClone(state);
  const tx={async execute(q){
   queries.push(q);
   const s=q.text.trim();
   let stage,result;
   if(s.startsWith("INSERT INTO skipper_campaign_reply_attempts")){
    stage="insert";if(working.journal)throw Error("Duplicate attempt");
    working.journal={...Object.fromEntries(fields.map((f,i)=>[f,q.values[i]])),journalVersion:1,status:"intent_recorded",
     recordedVerified:1,acceptanceVerified:0,acceptedProviderMessageId:null,acceptedProviderThreadId:null};
    result={affectedRows:1};
   }else if(s.startsWith("SELECT incomingId, attemptId")){
    stage=mode==="intent"?"readIntent":working.journal?.status==="intent_recorded"?"readAccountingIntent":"readAcceptance";
    result=working.journal?[{...working.journal}]:[];
   }else if(s.startsWith("SELECT q.incomingId, q.claimId, q.executionRunId, q.status")){
    stage="readCompletion";result=[{incomingId:claim.incomingId,claimId:claim.claimId,executionRunId:claim.executionRunId,status:working.queueStatus,completionVerified:1}];
   }else if(s.startsWith("SELECT q.incomingId, q.claimId, q.executionRunId")){
    stage="historical";result=working.queueStatus==="processing"?[{incomingId:claim.incomingId,claimId:claim.claimId,executionRunId:claim.executionRunId}]:[];
   }else if(s.startsWith("UPDATE skipper_campaign_reply_attempts")){
    stage="accept";Object.assign(working.journal,{status:"provider_accepted",acceptedProviderMessageId:q.values[0],acceptedProviderThreadId:q.values[1],acceptanceVerified:1});result={affectedRows:1};
   }else if(s.startsWith("UPDATE skipper_campaign_reply_queue")){
    stage="complete";working.queueStatus="sent";result={affectedRows:1};
   }else throw Error("Unexpected SQL "+s);
   boundary(stage);
   return [Object.hasOwn(o.results??{},stage)?o.results[stage]:result];
  }};
  const result=await fn(tx);boundary(mode+"BeforeCommit");state=working;boundary(mode+"AfterCommit");return o.falseCommit===mode?{}:result;
 }
 const deps={...common,"drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})},
  "./skipper-campaign-reply-locked-content":{async withLockedSkipperCampaignReplyContent(c,fn,s){
   assert.equal(c,claim);assert.ok(s);boundary("lock");
   if(state.journal)throw Error("Unresolved attempt");
   return transact(tx=>fn(tx,verified,()=>{s.throwIfAborted();boundary("current");}));
  }},
  "./skipper-campaign-reply-draft":{isSkipperGeneratedCampaignReplyDraft:v=>v===draft},
  "./skipper-campaign-specialist-consultation":{async revalidateSkipperCampaignSpecialistEvidence(c,e,s){assert.equal(c,claim);assert.equal(e,draft.specialistEvidence);assert.ok(s);boundary("specialist");}},
  "./skipper-correspondence-suppression":{requestsSkipperCampaignReplySuppression:()=>!!o.suppression},
  "./skipper-threaded-reply-mime":mime,
  "./skipper-authority-generation":{isSkipperAuthorityGeneration:v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v)},
  "./skipper-database-integer":integers,
  "./skipper-commercial-db":{withSkipperCommercialDb:fn=>fn({transaction:transact})},
  "./skipper-campaign-incoming-execution-fence":{async inspectLockedSkipperCampaignIncomingExecutionFence(tx,run,stage,s){boundary("fence");assert.equal(run,claim.executionRunId);assert.equal(stage,"incoming_replies");assert.ok(s);
   return Object.freeze({runId:run,stage,ownershipVerified:true,schedulerLockedInTransaction:true,commitConfirmed:false,transmissionAuthorized:false,...o.fence});}}
 };
 const m=load("skipper-campaign-reply-attempt",deps,env);
 return {claim,draft,env,queries,calls,get state(){return state;},build:d=>m.buildSkipperCampaignReplyAttemptRequest(d??draft),
  record:(d=draft,c=claim)=>{mode="intent";return m.recordSkipperCampaignReplyAttempt(c,d,controller.signal);},
  accept:(r,p={id:"accepted",threadId:"thread"})=>{mode="account";return m.accountSkipperCampaignReplyAcceptance(r,p);}};
}
test("exact text-only MIME and journal commit; no plaintext persisted",async()=>{
 const f=fixture(),request=f.build(),r=await f.record();
 const decoded=Buffer.from(JSON.parse(request.body).raw,"base64url").toString("utf8");
 assert.match(decoded,/^To: client@example.test\r\n/);assert.match(decoded,/In-Reply-To: <incoming@example.test>/);
 assert.match(decoded,/Auto-Submitted: auto-replied/);assert.doesNotMatch(decoded,/\r\n(?:Cc|Bcc|Content-Disposition):/i);
 assert.equal(request.messageDigest,hash(request.body));assert.equal(r.messageDigest,request.messageDigest);
 assert.equal(r.recipientDigest,hash("client@example.test"));assert.equal(r.incomingCiphertextDigest,hash("ciphertext"));
 assert.equal(r.status,"intent_recorded");assert.equal(r.commitConfirmed,true);assert.ok(Object.isFrozen(r));
 for(const k of ["transmissionAuthorized","replyAuthorized","notificationAuthorized","ownershipReleaseAllowed","automaticRetryAllowed"])assert.equal(r[k],false);
 assert.equal(f.state.queueStatus,"processing");assert.equal(f.state.journal.status,"intent_recorded");
 assert.equal(f.queries.length,2);assert.doesNotMatch(JSON.stringify(f.queries),/client@example.test|Thank you|Question about services|Can you explain/);
 await assert.rejects(f.record());assert.equal(f.queries.length,2);
});
for(const flag of flags)test("disabled "+flag,async()=>{const f=fixture({env:{[flag]:"false"}});await assert.rejects(f.record());assert.equal(f.queries.length,0);});
for(const [label,o] of Object.entries({suppression:{suppression:true},foreignRecipient:{draft:{recipientEmail:"other@example.test"}},foreignThread:{draft:{providerThreadId:"other"}},foreignFingerprint:{draft:{authorityFingerprint:"e".repeat(64)}},foreignContent:{draft:{contentDigest:"e".repeat(64)}},badCiphertext:{verified:{incomingCiphertextDigest:"x"}},sameOriginal:{verified:{originalProviderMessageId:"incoming"}},uncommitted:{claim:{commitConfirmed:false}},missingSpecialist:{grant:{specialistConsultationRequired:true}},wrongMessageId:{draft:{internetMessageId:"<other@test>"}},headerInjection:{content:{subject:"hello\r\nBcc: other@test"}},specialistFailure:{specialist:true,fail:"specialist"}}))
 test("reject "+label,async()=>{const f=fixture(o);await assert.rejects(f.record());assert.equal(f.state.journal,null);});
test("caller-authored clone cannot create MIME or intent",async()=>{const f=fixture(),d=Object.freeze({...f.draft});assert.throws(()=>f.build(d));await assert.rejects(f.record(d));assert.equal(f.queries.length,0);});
test("required specialist evidence is revalidated and hashed",async()=>{const f=fixture({specialist:true}),r=await f.record();assert.equal(f.calls[0],"specialist");assert.equal(r.specialistDigest,hash(JSON.stringify(f.draft.specialistEvidence)));});
for(const stage of ["insert","readIntent","intentBeforeCommit"])test("rollback on "+stage,async()=>{const f=fixture({fail:stage});await assert.rejects(f.record());assert.equal(f.state.journal,null);});
for(const stage of ["insert","readIntent"])test("revocation rolls back at "+stage,async()=>{const f=fixture({boundary(s,env){if(s===stage)env[flags[0]]="false";}});await assert.rejects(f.record());assert.equal(f.state.journal,null);});
for(const stage of ["insert","readIntent"])test("cancellation rolls back at "+stage,async()=>{const f=fixture({boundary(s,e,c){if(s===stage)c.abort();}});await assert.rejects(f.record());assert.equal(f.state.journal,null);});
for(const results of [{insert:{affectedRows:0}},{insert:{affectedRows:2}},{readIntent:[]},{readIntent:[{}]}])test("ambiguous intent result "+JSON.stringify(results),async()=>{const f=fixture({results});await assert.rejects(f.record());assert.equal(f.state.journal,null);});
test("unknown intent commit cannot return receipt or be retried",async()=>{const f=fixture({fail:"intentAfterCommit"});await assert.rejects(f.record());assert.equal(f.state.journal.status,"intent_recorded");await assert.rejects(f.record());});
test("acceptance atomically finalizes exact processing queue even after revocation",async()=>{
 const f=fixture(),a=await f.record();for(const flag of flags)f.env[flag]="false";
 const r=await f.accept(a);assert.equal(r.status,"provider_accepted");assert.equal(r.queueStatus,"sent");assert.equal(r.commitConfirmed,true);
 assert.equal(r.transmissionAuthorized,false);assert.equal(r.ownershipReleaseAllowed,false);assert.equal(f.state.journal.acceptedProviderMessageId,"accepted");assert.equal(f.state.queueStatus,"sent");
 assert.deepEqual(f.calls.filter(s=>["fence","readAccountingIntent","historical","accept","readAcceptance","complete","readCompletion","accountBeforeCommit","accountAfterCommit"].includes(s)),["fence","readAccountingIntent","historical","accept","readAcceptance","complete","readCompletion","accountBeforeCommit","accountAfterCommit"]);
 await assert.rejects(f.accept(a));assert.equal(f.queries.filter(q=>q.text.includes("UPDATE skipper_campaign_reply_attempts")).length,1);
});
for(const provider of [null,{},[],{id:"incoming",threadId:"thread"},{id:"original",threadId:"thread"},{id:"accepted",threadId:"wrong"},{id:"bad id",threadId:"thread"},{id:"accepted",threadId:"thread",extra:true}])test("reject invalid provider observation "+JSON.stringify(provider),async()=>{const f=fixture(),a=await f.record();await assert.rejects(f.accept(a,provider));assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.state.queueStatus,"processing");assert.equal(f.queries.length,2);});
test("copied or foreign receipt cannot account",async()=>{const f=fixture(),a=await f.record();await assert.rejects(f.accept(Object.freeze({...a})));await assert.rejects(fixture().accept(a));assert.equal(f.queries.length,2);});
for(const stage of ["fence","readAccountingIntent","historical","accept","readAcceptance","complete","readCompletion","accountBeforeCommit"])test("accounting failure retains intent and cannot retry "+stage,async()=>{const f=fixture({fail:stage}),a=await f.record();await assert.rejects(f.accept(a));assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.state.queueStatus,"processing");await assert.rejects(f.accept(a));});
for(const results of [{historical:[]},{accept:{affectedRows:0}},{complete:{affectedRows:2}},{readCompletion:[]},{readAcceptance:[{}]}])test("ambiguous accounting fails atomically "+JSON.stringify(results),async()=>{const f=fixture({results}),a=await f.record();await assert.rejects(f.accept(a));assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.state.queueStatus,"processing");});
test("uncertain acceptance commit consumes receipt and no automatic retry",async()=>{const f=fixture({fail:"accountAfterCommit"}),a=await f.record();await assert.rejects(f.accept(a));assert.equal(f.state.queueStatus,"sent");await assert.rejects(f.accept(a));});
test("wrong scheduler fence cannot account",async()=>{const f=fixture({fence:{stage:"initial_outreach"}}),a=await f.record();await assert.rejects(f.accept(a));assert.equal(f.state.queueStatus,"processing");});
test("journal has unique identity and accepted ID and no raw body column",()=>{
 const sql=fs.readFileSync(path.resolve(__dirname,"../../scripts/sql/skipper-campaign-reply-attempt-staged.sql"),"utf8");
 for(const clause of ["PRIMARY KEY (incomingId)","(attemptId)","(claimId)","(mailboxKey, incomingProviderMessageId)","(mailboxKey, acceptedProviderMessageId)","acceptedProviderThreadId = providerThreadId"])assert.ok(sql.includes(clause));
 assert.doesNotMatch(sql,/\b(bodyText|raw|recipientEmail|contentEncrypted)\b/);
 assert.doesNotMatch(source("skipper-campaign-reply-attempt"),/\bfetch\s*\(|messages\/send|ON DUPLICATE KEY|DELETE FROM/);
});
