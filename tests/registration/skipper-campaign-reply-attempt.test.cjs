const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const ts=require("typescript");
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
const source=name=>fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/"+name+".ts"),"utf8");
function load(name,deps,env={},fetchFn=()=>{throw Error("Unexpected real provider request");}){
 const js=ts.transpileModule(source(name),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const m={exports:{}};
 new Function("require","module","exports","process","fetch",js+(name==="skipper-campaign-reply-attempt"?"\nmodule.exports.testOnlyAccount=accountSkipperCampaignReplyAcceptance;":""))(id=>{if(id==="./skipper-campaign-database-binding")return require("./skipper-campaign-database-binding-fixture.cjs")(env);if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},m,m.exports,{env},fetchFn);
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
const threadMetadata=load("skipper-campaign-thread-metadata",common);
const subject=load("skipper-campaign-message-subject",common);
const messageIdentity=load("skipper-campaign-message-identity",{...common,"./skipper-campaign-message-subject":subject,"./skipper-correspondence-identity":identity});
const boundedJson=load("skipper-bounded-json",common);
const dispatchFlags=["SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED","SKIPPER_COMMERCIAL_SCHEDULER_ENABLED","SKIPPER_COMMERCIAL_HTTP_EXECUTION_ENABLED","SKIPPER_AUTOMATIC_REPLY_WORKER_ENABLED","SKIPPER_CAMPAIGN_REPLY_DISPATCH_ENABLED","SKIPPER_CORRESPONDENCE_SYNC_ENABLED","SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED","SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED"];

function fixture(o={}){
 const env=Object.fromEntries([...flags,...dispatchFlags].map(f=>[f,"true"]));
 Object.assign(env,{DATABASE_URL:"synthetic-validation-database"},o.env);
 const claim=Object.freeze({incomingId:"a".repeat(64),claimId:id("1"),executionRunId:id("2"),campaignRequestId:id("3"),authorityGeneration:id("4"),
  authorizedBy:1,memberId:101,mailboxKey:"b".repeat(64),agentId:"skipper",providerMessageId:"incoming",providerThreadId:"thread",commitConfirmed:true,claimWrittenInTransaction:true,transmissionAuthorized:false,...o.claim});
 const now=Date.now(),receivedAtMs=now-2000,providerAcceptedAtMs=now-4000;
 const content=Object.freeze({id:claim.incomingId,providerMessageId:claim.providerMessageId,providerThreadId:claim.providerThreadId,recipientMailbox:"skipper@example.test",receivedAtMs,senderEmail:"client@example.test",subject:"Question about services",bodyText:"Can you explain the service?",internetMessageId:"<incoming@example.test>",...o.content});
 const grant=Object.freeze({requestFingerprint:"f".repeat(64),specialistConsultationRequired:!!o.specialist,...o.grant});
 const draft=Object.freeze({status:"drafted",claimId:claim.claimId,incomingId:claim.incomingId,executionRunId:claim.executionRunId,memberId:claim.memberId,
  recipientEmail:content.senderEmail,providerMessageId:claim.providerMessageId,providerThreadId:claim.providerThreadId,internetMessageId:content.internetMessageId,
  originalSubject:content.subject,bodyText:"Thank you. Here is information about the service.",authorityFingerprint:grant.requestFingerprint,
  contentDigest:hash(JSON.stringify([content.subject,content.bodyText])),persistedAuthorityRevalidated:true,transmissionAuthorized:false,
  ...(o.specialist?{specialistEvidence:Object.freeze({role:"specialist",contentDigest:hash(JSON.stringify([content.subject,content.bodyText]))})}:{}),...o.draft});
 const verified=Object.freeze({content,grant,incomingCiphertextDigest:hash("ciphertext"),originalProviderMessageId:"original",outboundReservationId:"skipper-"+"a".repeat(64),providerAcceptedAtMs,...o.verified});
 const calls=[],queries=[],requests=[],controller=new AbortController();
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
    stage=mode==="intent"?"readIntent":mode==="dispatch"?"readDispatchIntent":working.journal?.status==="intent_recorded"?"readAccountingIntent":"readAcceptance";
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
  },async withLockedSkipperCampaignReplyDispatch(c,i,fn,s){
   assert.equal(c,claim);assert.ok(s);mode="dispatch";boundary("dispatchLock");
   assert.equal(i.attemptId,state.journal.attemptId);assert.equal(i.messageDigest,state.journal.messageDigest);
   const run=()=>transact(tx=>fn(tx,verified,()=>{s.throwIfAborted();boundary("dispatchCurrent");},s));
   const result=await run();
   if(o.repeatDispatch)await run();
   return result;
  }},
  "./skipper-campaign-reply-draft":{isSkipperGeneratedCampaignReplyDraft:v=>v===draft},
  "./skipper-campaign-specialist-consultation":{async revalidateSkipperCampaignSpecialistEvidence(c,e,s){assert.equal(c,claim);assert.equal(e,draft.specialistEvidence);assert.ok(s);boundary("specialist");},async revalidateLockedSkipperCampaignSpecialistEvidence(tx,c,e,v,s){assert.equal(c,claim);assert.equal(e,draft.specialistEvidence);assert.equal(v.content,content);assert.ok(s);boundary("lockedSpecialist");return ()=>boundary("specialistCurrent");}},
  "./skipper-correspondence-suppression":{requestsSkipperCampaignReplySuppression:()=>!!o.suppression},
  "./skipper-threaded-reply-mime":mime,
  "./skipper-authority-generation":{isSkipperAuthorityGeneration:v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v)},
  "./skipper-database-integer":integers,
  "./skipper-commercial-db":{withSkipperCommercialDb:fn=>{mode="account";return fn({transaction:transact});}},
  "./skipper-campaign-registration-claim":{campaignRegistrationEnabled:()=>!o.registrationDisabled},
  "./skipper-campaign-reply-mailbox":{createSkipperCampaignReplyMailboxGuard:s=>o.noGuard?null:{assertIdentity(k,a){s.throwIfAborted();assert.equal(k,claim.mailboxKey);assert.equal(a,claim.agentId);boundary("mailbox");}}},
  "./skipper-google-config":{getSkipperGoogleConfig:()=>({mailbox:"skipper@example.test"})},
  "@/lib/agent-plugins/google-token":{async getValidSkipperGoogleAccessToken(s){assert.ok(s);boundary("token");return Object.hasOwn(o,"token")?o.token:"synthetic-token";}},
  "./skipper-bounded-json":boundedJson,
  "./skipper-campaign-thread-metadata":threadMetadata,
  "./skipper-campaign-message-identity":messageIdentity,
  "./skipper-campaign-message-subject":subject,
  "./skipper-campaign-incoming-execution-fence":{async inspectLockedSkipperCampaignIncomingExecutionFence(tx,run,stage,s){boundary("fence");assert.equal(run,claim.executionRunId);assert.equal(stage,"incoming_replies");assert.ok(s);
   return Object.freeze({runId:run,stage,ownershipVerified:true,schedulerLockedInTransaction:true,commitConfirmed:false,transmissionAuthorized:false,...o.fence});}}
 };
 const message={id:"incoming",threadId:"thread",internalDate:String(receivedAtMs),labelIds:["INBOX"]};
 const thread={id:"thread",messages:[{id:"original",threadId:"thread",internalDate:String(providerAcceptedAtMs),labelIds:["SENT"]},message]};
 const header={...message,payload:{headers:[{name:"From",value:content.senderEmail},{name:"To",value:"skipper@example.test"},{name:"Message-ID",value:content.internetMessageId},{name:"Subject",value:content.subject}]}};
 const fetchFn=async(url,init)=>{
   const u=new URL(url);assert.equal(u.origin,"https://gmail.googleapis.com");assert.equal(init.redirect,"error");assert.equal(init.cache,"no-store");assert.equal(init.headers.Authorization,"Bearer synthetic-token");assert.ok(init.signal);init.signal.throwIfAborted();
   const stage=u.pathname.endsWith("/profile")?"profile":u.pathname.endsWith("/send")?"send":u.pathname.includes("/threads/")?"thread":"header";
   requests.push({stage,url:String(u),method:init.method,body:init.body});
   boundary(stage);
   let payload=stage==="profile"?{emailAddress:"skipper@example.test"}:stage==="send"?{id:"accepted",threadId:"thread",labelIds:["SENT"]}:stage==="thread"?thread:header;
   if(o.modifyProvider)payload=o.modifyProvider(stage,structuredClone(payload),{receivedAtMs,providerAcceptedAtMs});
   if(stage==="send"&&o.sendFailure)throw Error("network failed after dispatch");
   if(stage==="send"&&o.rawResponse)return new Response(o.rawResponse,{status:o.sendStatus??200});
   return new Response(JSON.stringify(payload),{status:stage==="send"?(o.sendStatus??200):200});
 };
 const m=load("skipper-campaign-reply-attempt",deps,env,fetchFn);
 return {claim,draft,env,queries,calls,requests,get state(){return state;},build:d=>m.buildSkipperCampaignReplyAttemptRequest(d??draft),
  record:(d=draft,c=claim)=>{mode="intent";return m.recordSkipperCampaignReplyAttempt(c,d,controller.signal);},
  execute:(d=draft,c=claim)=>{mode="intent";return m.executeSkipperCampaignReplySingleTransmission(c,d,controller.signal);},
  accept:(r,p={id:"accepted",threadId:"thread"})=>{mode="account";return m.testOnlyAccount(r,p);}};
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
 const src=source("skipper-campaign-reply-attempt");
 assert.doesNotMatch(src.split("export async function executeSkipperCampaignReplySingleTransmission")[0],/\bfetch\s*\(|messages\/send|ON DUPLICATE KEY|DELETE FROM/);
 assert.doesNotMatch(src,/export async function accountSkipperCampaignReplyAcceptance/);
});

test("single real gateway in synthetic Gmail: exact body, profile, header, latest thread, send, accounting",async()=>{
 const f=fixture(),expected=f.build(),r=await f.execute();
 assert.equal(r.status,"provider_accepted");assert.equal(r.commitConfirmed,true);assert.equal(r.transmissionAuthorized,false);
 assert.equal(f.state.queueStatus,"sent");assert.equal(f.state.journal.messageDigest,expected.messageDigest);
 assert.deepEqual(f.requests.map(x=>x.stage),["profile","header","thread","send"]);
 const send=f.requests.at(-1);assert.equal(send.method,"POST");assert.equal(send.body,expected.body);
 for(const q of f.requests.slice(0,3))assert.equal(q.method,"GET");
 assert.equal(new URL(f.requests[1].url).searchParams.get("format"),"metadata");
 assert.equal(new URL(f.requests[2].url).searchParams.get("format"),"metadata");
 assert.ok(f.calls.indexOf("intentAfterCommit")<f.calls.indexOf("token"));
 assert.ok(f.calls.indexOf("readDispatchIntent")<f.calls.indexOf("header"));
 assert.ok(f.calls.indexOf("dispatchAfterCommit")<f.calls.indexOf("accept"));
 await assert.rejects(f.execute());assert.equal(f.requests.filter(x=>x.stage==="send").length,1);
});
for(const flag of [...flags,...dispatchFlags])test("dispatch denied with flag off "+flag,async()=>{const f=fixture({env:{[flag]:"false"}});await assert.rejects(f.execute());assert.equal(f.state.journal,null);assert.equal(f.requests.length,0);});
for(const o of [{registrationDisabled:true},{noGuard:true},{claim:{claimWrittenInTransaction:false}},{claim:{transmissionAuthorized:true}}])test("unready gateway "+JSON.stringify(o),async()=>{const f=fixture(o);await assert.rejects(f.execute());assert.equal(f.state.journal,null);assert.equal(f.requests.length,0);});
test("caller cannot supply a cloned draft",async()=>{const f=fixture();await assert.rejects(f.execute(Object.freeze({...f.draft})));assert.equal(f.requests.length,0);assert.equal(f.state.journal,null);});
for(const o of [{token:null},{token:"bad token"},{fail:"token"},{fail:"profile"},{fail:"dispatchLock"},{fail:"readDispatchIntent"},{fail:"header"},{fail:"thread"}])test("pre-send uncertainty holds committed intent "+JSON.stringify(o),async()=>{const f=fixture(o);await assert.rejects(f.execute());assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.state.queueStatus,"processing");assert.equal(f.requests.filter(x=>x.stage==="send").length,0);await assert.rejects(f.execute());});
const metadataFailures=[
 ["wrong profile","profile",p=>({...p,emailAddress:"foreign@example.test"})],
 ["foreign sender","header",p=>{p.payload.headers[0].value="other@example.test";return p;}],
 ["wrong subject","header",p=>{p.payload.headers[3].value="Other";return p;}],
 ["wrong message id","header",p=>{p.payload.headers[2].value="<other@test>";return p;}],
 ["automatic reply","header",p=>{p.payload.headers.push({name:"Auto-Submitted",value:"auto-replied"});return p;}],
 ["wrong thread","thread",p=>({...p,id:"foreign"})],
 ["missing original","thread",p=>({...p,messages:p.messages.slice(1)})],
 ["missing incoming","thread",p=>({...p,messages:p.messages.slice(0,1)})],
 ["newer incoming","thread",(p,t)=>{p.messages.push({id:"new",threadId:"thread",internalDate:String(t.receivedAtMs+1),labelIds:["INBOX"]});return p;}],
 ["newer sent","thread",(p,t)=>{p.messages.push({id:"new",threadId:"thread",internalDate:String(t.receivedAtMs+1),labelIds:["SENT"]});return p;}],
 ["ambiguous timestamp","thread",(p,t)=>{p.messages.push({id:"new",threadId:"thread",internalDate:String(t.receivedAtMs),labelIds:["INBOX"]});return p;}],
 ["message in spam","thread",p=>{p.messages[1].labelIds=["SPAM"];return p;}],
 ["duplicate message id","thread",p=>{p.messages.push(p.messages[1]);return p;}],
 ["malformed metadata","thread",()=>({id:"thread",messages:null})],
];
for(const [label,stage,alter] of metadataFailures)test("no send on "+label,async()=>{const f=fixture({modifyProvider:(s,p,t)=>s===stage?alter(p,t):p});await assert.rejects(f.execute());assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.requests.some(x=>x.stage==="send"),false);});
for(const stage of ["profile","header","thread","readDispatchIntent"])test("revocation before POST at "+stage,async()=>{const f=fixture({boundary(s,e){if(s===stage)e[dispatchFlags[0]]="false";}});await assert.rejects(f.execute());assert.equal(f.requests.some(x=>x.stage==="send"),false);});
for(const stage of ["profile","header","thread","readDispatchIntent"])test("cancellation before POST at "+stage,async()=>{const f=fixture({boundary(s,e,c){if(s===stage)c.abort();}});await assert.rejects(f.execute());assert.equal(f.requests.some(x=>x.stage==="send"),false);});
test("specialist evidence checked again under provider locks",async()=>{const f=fixture({specialist:true});await f.execute();assert.ok(f.calls.indexOf("readDispatchIntent")<f.calls.indexOf("lockedSpecialist"));assert.ok(f.calls.indexOf("lockedSpecialist")<f.calls.indexOf("header"));});
test("stale specialist blocks POST",async()=>{const f=fixture({specialist:true,fail:"lockedSpecialist"});await assert.rejects(f.execute());assert.equal(f.requests.some(x=>x.stage==="send"),false);});
for(const o of [{sendFailure:true},{sendStatus:429},{sendStatus:500},{rawResponse:"not-json"},{rawResponse:'{"id":"incoming","threadId":"thread"}'},{rawResponse:'{"id":"accepted","threadId":"wrong"}'},{rawResponse:'{"id":"original","threadId":"thread"}'},{rawResponse:"x".repeat(65537)}])test("uncertain POST never retried "+JSON.stringify(o).slice(0,90),async()=>{const f=fixture(o);await assert.rejects(f.execute());assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.requests.filter(x=>x.stage==="send").length,1);await assert.rejects(f.execute());assert.equal(f.requests.filter(x=>x.stage==="send").length,1);});
for(const o of [{fail:"dispatchBeforeCommit"},{fail:"dispatchAfterCommit"},{repeatDispatch:true},{boundary(s,e){if(s==="send")e[dispatchFlags[0]]="false";}}])test("positive acceptance accounted despite boundary failure "+JSON.stringify(o),async()=>{const f=fixture(o);await assert.rejects(f.execute(),/BOUNDARY_REVIEW_REQUIRED/);assert.equal(f.state.journal.status,"provider_accepted");assert.equal(f.state.queueStatus,"sent");assert.equal(f.requests.filter(x=>x.stage==="send").length,1);});
test("post-send accounting failure remains unresolved without another send",async()=>{const f=fixture({fail:"complete"});await assert.rejects(f.execute(),/ACCOUNTING_REQUIRED/);assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.state.queueStatus,"processing");await assert.rejects(f.execute());assert.equal(f.requests.filter(x=>x.stage==="send").length,1);});

test("database change during specialist revalidation prevents even intent creation",async()=>{
 const f=fixture({specialist:true,boundary(s,e){if(s==="specialist")e.DATABASE_URL="different-database";}});
 await assert.rejects(f.execute());assert.equal(f.state.journal,null);assert.equal(f.requests.length,0);
});
for(const stage of ["insert","readIntent"])test("database change rolls back intent at "+stage,async()=>{
 const f=fixture({boundary(s,e){if(s===stage)e.DATABASE_URL="different-database";}});
 await assert.rejects(f.execute());assert.equal(f.state.journal,null);assert.equal(f.requests.length,0);
});
for(const stage of ["token","profile","header","thread","readDispatchIntent"])test("database substitution before dispatch at "+stage,async()=>{
 const f=fixture({boundary(s,e){if(s===stage)e.DATABASE_URL="different-database";}});
 await assert.rejects(f.execute());assert.equal(f.state.journal.status,"intent_recorded");assert.equal(f.requests.some(x=>x.stage==="send"),false);
});
test("database substitution with positive provider response holds original journal, never accounts on substituted database",async()=>{
 const f=fixture({boundary(s,e){if(s==="send")e.DATABASE_URL="different-database";}});
 await assert.rejects(f.execute(),/ACCOUNTING_REQUIRED/);assert.equal(f.state.queueStatus,"processing");
 assert.equal(f.requests.filter(x=>x.stage==="send").length,1);assert.equal(f.queries.some(q=>q.text.includes("UPDATE skipper_campaign_reply_attempts")),false);
});
test("receipt cannot account in a substituted database even with well-formed provider IDs",async()=>{
 const f=fixture(),a=await f.record();f.env.DATABASE_URL="different-database";
 await assert.rejects(f.accept(a));assert.equal(f.queries.length,2);assert.equal(f.state.queueStatus,"processing");
 f.env.DATABASE_URL="synthetic-validation-database";await assert.rejects(f.accept(a));
});
test("accounting target change within transaction rolls back acceptance",async()=>{
 const f=fixture({boundary(s,e){if(s==="accept")e.DATABASE_URL="different-database";}});
 await assert.rejects(f.execute(),/ACCOUNTING_REQUIRED/);assert.equal(f.state.queueStatus,"processing");assert.equal(f.state.journal.status,"intent_recorded");
});
test("acceptance rejects already existing thread message ID, leaves intent unresolved",async()=>{
 const f=fixture({modifyProvider(s,p,t){if(s==="thread")p.messages.splice(1,0,{id:"older",threadId:"thread",internalDate:String(t.receivedAtMs-1),labelIds:["INBOX"]});if(s==="send")p.id="older";return p;}});
 await assert.rejects(f.execute());assert.equal(f.requests.filter(x=>x.stage==="send").length,1);assert.equal(f.state.queueStatus,"processing");
});
test("historical accounting rejects provider IDs already owned by incoming or initial-outreach evidence",async()=>{
 const f=fixture();await f.execute();const q=f.queries.find(q=>q.text.includes("SELECT q.incomingId, q.claimId, q.executionRunId")&&!q.text.includes("q.status,"));
 assert.match(q.text,/NOT EXISTS \([\s\S]*?FROM skipper_campaign_incoming_correspondence other[\s\S]*?other.providerMessageId = BINARY \?/);
 assert.match(q.text,/NOT EXISTS \([\s\S]*?FROM skipper_campaign_transmission_attempts original[\s\S]*?original.providerMessageId = BINARY \?/);
 assert.equal(q.values.filter(v=>v==="accepted").length,2);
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


test("dedicated validation mode permits synthetic transmission",
async () => {
  const f = fixture({env: dedicatedValidationEnv()});
  const r = await f.execute();
  assert.equal(r.status, "provider_accepted");
  assert.equal(f.state.queueStatus, "sent");
  assert.equal(
    f.requests.filter(x => x.stage === "send").length, 1
  );
});

for (const [reason, mutate] of
  Object.entries(validationSubstitutions)) {

  for (const stage of ["insert", "thread"]) {
    test("validation substitution before send: " +
      reason + " at " + stage, async () => {
      const f = fixture({
        env: dedicatedValidationEnv(),
        boundary(s,e) {
          if (s === stage) mutate(e);
        }
      });

      await assert.rejects(f.execute());

      assert.equal(
        f.requests.some(x => x.stage === "send"), false
      );

      if (stage === "insert") {
        assert.equal(f.state.journal, null);
      } else {
        assert.equal(
          f.state.journal.status, "intent_recorded"
        );
      }
    });
  }

  test("validation substitution after provider acceptance: " +
    reason, async () => {

    const f = fixture({
      env: dedicatedValidationEnv(),
      boundary(s,e) {
        if (s === "send") mutate(e);
      }
    });

    await assert.rejects(
      f.execute(), /ACCOUNTING_REQUIRED/
    );

    assert.equal(f.state.queueStatus, "processing");
    assert.equal(
      f.state.journal.status, "intent_recorded"
    );

    assert.equal(
      f.requests.filter(x => x.stage === "send").length, 1
    );

    assert.equal(
      f.queries.some(q =>
        q.text.includes(
          "UPDATE skipper_campaign_reply_attempts"
        )
      ), false
    );
  });

  test("validation substitution consumes receipt: " +
    reason, async () => {

    const f = fixture({env: dedicatedValidationEnv()});
    const receipt = await f.record();

    mutate(f.env);

    await assert.rejects(f.accept(receipt));

    assert.equal(f.queries.length, 2);
    assert.equal(f.state.queueStatus, "processing");

    Object.assign(f.env, dedicatedValidationEnv());

    await assert.rejects(f.accept(receipt));

    assert.equal(f.queries.length, 2);
  });

  test("validation substitution during accounting: " +
    reason, async () => {

    const f = fixture({
      env: dedicatedValidationEnv(),
      boundary(s,e) {
        if (s === "accept") mutate(e);
      }
    });

    await assert.rejects(
      f.execute(), /ACCOUNTING_REQUIRED/
    );

    assert.equal(f.state.queueStatus, "processing");
    assert.equal(
      f.state.journal.status, "intent_recorded"
    );

    assert.equal(
      f.requests.filter(x => x.stage === "send").length, 1
    );
  });
}
