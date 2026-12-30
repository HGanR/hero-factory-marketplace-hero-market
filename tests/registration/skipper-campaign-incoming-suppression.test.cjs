const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),crypto=require("node:crypto");
const dir=path.resolve(__dirname,"../../src/lib/executive-agent");
const cache=new Map();
function loader(env){
  const modules=new Map();
  const sql=(strings,...values)=>({text:strings.join("?").replace(/\s+/g," ").trim(),values});
  const load=name=>{
    if(name==="server-only")return {};
    if(name==="node:crypto")return crypto;
    if(name==="drizzle-orm")return {sql};
    if(name==="./skipper-campaign-registration-claim")return {campaignRegistrationEnabled:()=>env.registration==="true"};
    if(name==="./skipper-commercial-db")return {withSkipperCommercialDb(){throw Error("Unexpected external DB");}};
    if(modules.has(name))return modules.get(name);
    if(!name.startsWith("./skipper-"))throw Error("Unexpected dependency "+name);
    if(!cache.has(name))cache.set(name,ts.transpileModule(fs.readFileSync(path.join(dir,name+".ts"),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
    const m={exports:{}};
    new Function("require","module","exports","process",cache.get(name))(load,m,m.exports,{env});
    modules.set(name,m.exports);return m.exports;
  };
  return load;
}
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const member="person@example.test",mailbox="skipper@example.test",agent="test-skipper";
const restricted={replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false,ownershipReleaseAllowed:false};
const unverified={senderIdentityVerified:false,cryptographicAuthenticationVerified:false};
const gates=["SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED","SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED","SKIPPER_CORRESPONDENCE_SYNC_ENABLED","registration"];
function fixture(o={}){
  const env={...Object.fromEntries(gates.map(k=>[k,"true"])),ADMIN_USERNAME:"synthetic-executive",DATABASE_URL:"synthetic",SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY:"ab".repeat(32)};
  const load=loader(env),now=Date.now();
  const run=id(1),request=id(2),generation=id(3),attempt=id(4),scan=id(5);
  const scope=Object.freeze({status:"selected",stage:"incoming_sync",campaignRunId:run,campaignRequestId:request,authorityGeneration:generation,authorizedBy:7,authorizedAfter:Math.floor(now/1000)-30,expiresAt:Math.floor(now/1000)+300,repliesEnabled:false,notificationsEnabled:false,scopeVerified:true,schedulerLockedInTransaction:true,incomingReadAuthorized:false,commitConfirmed:false,...restricted,...o.scope});
  const thread=Object.freeze({campaignRequestId:request,authorityGeneration:generation,authorizedBy:7,memberId:12,recipientEmail:member,reservationId:"skipper-"+"a".repeat(64),providerThreadId:"thread1",providerMessageId:"original1",providerAcceptedAtMs:now-10000,registrationAttemptId:attempt,...o.thread});
  const key=crypto.createHash("sha256").update(mailbox).digest("hex");
  const owner=load("./skipper-incoming-message-ownership");
  const binding=Object.freeze({id:owner.deriveSkipperCampaignIncomingId(key,"reply1"),mailboxKey:key,agentId:agent,campaignRequestId:request,authorityGeneration:generation,incomingRunId:run,outboundReservationId:"skipper-"+"a".repeat(64),registrationAttemptId:attempt,authorizedBy:7,memberId:12,providerMessageId:"reply1",providerThreadId:"thread1",originalProviderMessageId:"original1",receivedAtMs:now-1000,providerAcceptedAtMs:now-10000});
  const subject=o.subject??"Private question",body=o.body??"Please unsubscribe me from your mailing list.";
  const digest=load("./skipper-campaign-message-subject").deriveSkipperCampaignSubjectDigest(subject);
  const receipt=Object.freeze({campaignRunId:run,campaignRequestId:request,authorityGeneration:generation,reservationId:binding.outboundReservationId,providerContentRetrieved:true,untrustedContent:true,persistedRevalidationConfirmed:true,providerHeadersRetrieved:true,metadataOnly:false,contentReadAuthorized:false,...unverified,...restricted,
    identity:Object.freeze({reservationId:binding.outboundReservationId,campaignRequestId:request,authorityGeneration:generation,memberId:12,providerMessageId:"reply1",providerThreadId:"thread1",internalDateMs:binding.receivedAtMs,senderEmail:member,recipientMailbox:mailbox,internetMessageId:"<private@example.test>",subjectDigest:digest,metadataOnly:true,senderAddressMatched:true,recipientMailboxMatched:true,conversationMatched:true,automatedResponseExcluded:true,contentReadAuthorized:false,...unverified,...restricted}),
    subject:Object.freeze({subject,subjectDigest:digest,subjectDigestVersion:1,subjectBindingConfirmed:true,untrustedContent:true,...unverified,...restricted}),
    body:Object.freeze({bodyText:body,byteLength:Buffer.byteLength(body),contentType:"text/plain",untrustedContent:true,attachmentsProcessed:false,htmlProcessed:false,replyAuthorized:false,notificationAuthorized:false,transmissionAuthorized:false})});
  const cipher=load("./skipper-campaign-incoming-content-envelope").encryptSkipperCampaignIncomingContent(binding,receipt,member,mailbox).contentEncrypted;
  const row={...binding,contentEncrypted:cipher,recipientEmail:member,...o.row};
  const evidence=Object.freeze({persistedCount:1,evidenceCheckedInTransaction:true,persistedEvidenceVerified:true,commitConfirmed:false,mailboxReadAuthorized:false,persistenceAuthorized:false,automaticRetryAllowed:false,...restricted,campaignRunId:run,campaignRequestId:request,authorityGeneration:generation,reservationId:binding.outboundReservationId,providerThreadId:"thread1",scanId:scan,checkpointVersion:2,persistedRecordId:binding.id,providerMessageId:"reply1",receivedAtMs:binding.receivedAtMs,...o.evidence});
  const calls=[],controller=new AbortController();
  let audit;
  const tx={async execute(q){
    let label,result;
    if(q.text.includes("WHERE NOT EXISTS")){label="coverage";assert.match(q.text,/a\.createdAt<=CURRENT_TIMESTAMP/);result=[o.coverageRows??[],[]];}
    else if(q.text.startsWith("SELECT i.id")){label="read";result=[o.rows??[row],[]];assert.match(q.text,/cp\.scanState='running'/);assert.match(q.text,/o\.ownerKind='campaign'/);assert.match(q.text,/j\.status='provider_accepted'/);}
    else if(q.text.startsWith("UPDATE skipper_correspondence_preferences")){label="suppress";assert.deepEqual(q.values,[12,member,scope.expiresAt]);result=[{affectedRows:o.affectedRows??1},[]];}
    else if(q.text.startsWith("SELECT memberId")){label="verify";result=[[{memberId:12,recipientEmail:member,suppressionVerified:o.confirmed??1}],[]];}
    else if(q.text.startsWith("INSERT INTO executive_agent_audit_logs")){label="audit";assert.match(q.text,/UTC_TIMESTAMP\(\)\)$/);const [id,adminUserId,toolName,actionType,targetType,targetId,inputJson,outputJson]=q.values;audit={id,adminUserId,prompt:null,toolName,actionType,targetType,targetId,inputJson,outputJson,approvalStatus:"not_required",recorded:1};result=[{affectedRows:o.inserted??1},[]];}
    else if(q.text.startsWith("SELECT id,adminUserId")){label="audit-read";result=[[{...audit,...o.audit}],[]];}
    else throw Error("Unexpected SQL "+q.text);
    calls.push(label);if(o.onCall)o.onCall(label,env,controller);return result;
  }};
  const service=load("./skipper-campaign-incoming-suppression");
  return {env,calls,controller,scope,run,binding,cipher,service,audit:()=>audit,
    screen:()=>service.screenLockedSkipperCampaignIncomingSuppression(tx,scope,thread,evidence,mailbox,key,agent,controller.signal),
    coverage:(s=scope)=>service.assertLockedSkipperCampaignIncomingSuppressionCoverage(tx,run,s,controller.signal)};
}
for(const [label,subject,body,suppressed] of [
 ["explicit unsubscribe","Question","Unsubscribe please.",true],
 ["standalone stop","Question","STOP",true],
 ["subject opt-out","Do not contact","Thanks for your time.",true],
 ["unicode normalized opt-out","Question","ＵＮＳＵＢＳＣＲＩＢＥ",true],
 ["ordinary question","Question","How much does it cost?",false],
]){
 test(label+" using real authenticated encrypted envelope with no reply/notification grant",async()=>{
  const f=fixture({subject,body}),result=await f.screen();
  assert.equal(result.suppressionPersisted,suppressed);assert.equal(result.screeningRecordedInTransaction,true);
  assert.equal(result.commitConfirmed,false);assert.equal(result.automaticRetryAllowed,false);
  for(const k of Object.keys(restricted))assert.equal(result[k],false);
  assert.deepEqual(f.calls,suppressed?["read","suppress","verify","audit","audit-read"]:["read","audit","audit-read"]);
  const audit=f.audit(),input=JSON.parse(audit.inputJson),output=JSON.parse(audit.outputJson);
  assert.equal(input.incomingId,f.binding.id);assert.equal(input.ciphertextDigest,crypto.createHash("sha256").update(f.cipher).digest("hex"));
  assert.equal(output.result,suppressed?"suppressed":"no_explicit_opt_out");
  assert.doesNotMatch(JSON.stringify(audit),/@example\.test|Unsubscribe please|How much does it cost|Do not contact|ＵＮＳＵＢＳＣＲＩＢＥ/);
  assert.match(audit.id,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
 });
}
for(const gate of gates)test("disabled "+gate+" causes no query",async()=>{
 const f=fixture();f.env[gate]="false";await assert.rejects(f.screen());assert.deepEqual(f.calls,[]);
});
for(const [label,options] of [
 ["wrong persisted sender",{row:{recipientEmail:"other@example.test"}}],
 ["wrong member",{row:{memberId:13}}],
 ["incorrect owner ID",{row:{id:"e".repeat(64)}}],
 ["wrong ciphertext",{row:{contentEncrypted:"v1.invalid"}}],
 ["oversize ciphertext",{row:{contentEncrypted:"x".repeat(350001)}}],
 ["missing persisted row",{rows:[]}],
 ["nonunique persisted row",{rows:[{},{}]}],
 ["unverified evidence",{evidence:{persistedEvidenceVerified:false}}],
 ["wrong authority generation",{evidence:{authorityGeneration:id(99)}}],
 ["unverified scope",{scope:{scopeVerified:false}}],
 ["expired scope",{scope:{expiresAt:1}}],
 ["wrong recipient thread",{thread:{recipientEmail:"other@example.test"}}],
 ["suppression write not confirmed",{affectedRows:0}],
 ["suppression readback not confirmed",{confirmed:0}],
 ["audit duplicate or write unconfirmed",{inserted:0}],
 ["audit readback changed",{audit:{outputJson:"{}"}}],
]){
 test(label+" fails closed",async()=>{const f=fixture(options);await assert.rejects(f.screen());assert.equal(f.calls.includes("audit-read"),label==="audit readback changed");});
}
for(const boundary of ["read","suppress","verify","audit","audit-read"])test("gate drift at "+boundary+" rejects transaction",async()=>{
 const f=fixture({onCall(label,env){if(label===boundary)env.SKIPPER_CAMPAIGN_INCOMING_SUPPRESSION_ENABLED="false";}});
 await assert.rejects(f.screen());assert.equal(f.calls.at(-1),boundary);
});
test("abort before screening cannot query",async()=>{const f=fixture();f.controller.abort();await assert.rejects(f.screen());assert.deepEqual(f.calls,[]);});
test("encryption-key drift before audit rejects transaction",async()=>{const f=fixture({onCall(label,env){if(label==="read")env.SKIPPER_CORRESPONDENCE_ENCRYPTION_KEY="cd".repeat(32);}});await assert.rejects(f.screen());assert.deepEqual(f.calls,["read"]);});
for(const scopeName of ["selected","none"]){
 test("empty global coverage check for "+scopeName+" is restriction-only",async()=>{const f=fixture(),r=await f.coverage(scopeName==="none"?Object.freeze({status:"none"}):f.scope);assert.equal(r.suppressionCoverageVerified,true);assert.equal(r.commitConfirmed,false);assert.equal(r.transmissionAuthorized,false);assert.deepEqual(f.calls,["coverage"]);});
 test("historical unscreened record blocks "+scopeName,async()=>{const f=fixture({coverageRows:[{blocked:1}]});await assert.rejects(f.coverage(scopeName==="none"?Object.freeze({status:"none"}):f.scope));assert.deepEqual(f.calls,["coverage"]);});
}

test("notification-only grant still records an independent suppression",async()=>{
 const f=fixture({scope:{repliesEnabled:false,notificationsEnabled:true}});
 const r=await f.screen();assert.equal(r.suppressionPersisted,true);assert.equal(r.replyAuthorized,false);assert.equal(r.notificationAuthorized,false);
});


// Simulate a half-second boundary with a TIMESTAMP(0) column: the fixture
// requires a whole-second insert and the unchanged immediate readback.
test("whole-second audit insert preserves immediate screening coverage",async()=>{const f=fixture({body:"How much does it cost?"});assert.equal((await f.screen()).suppressionPersisted,false);assert.equal((await f.coverage()).suppressionCoverageVerified,true);assert.deepEqual(f.calls,["read","audit","audit-read","coverage"]);});
