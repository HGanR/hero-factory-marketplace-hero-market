const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const {createHash}=require("node:crypto");
const compiled=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/skipper-campaign-reply-content-recovery.ts"),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const RUN="11111111-1111-4111-8111-111111111111", REQUEST="22222222-2222-4222-8222-222222222222", GENERATION="33333333-3333-4333-8333-333333333333", CLAIM="44444444-4444-4444-8444-444444444444";
const ID="a".repeat(64), MAIL="skipper@example.test", KEY=createHash("sha256").update(MAIL).digest("hex");
const FLAGS=["CONTENT_RECOVERY","CLAIM_EXECUTION","MAILBOX","SCOPE","RECIPIENT","OWNERSHIP"].map(x=>"SKIPPER_CAMPAIGN_REPLY_"+x+"_ENABLED");
function harness(o={}){
 const env={ADMIN_USERNAME:"executive",...Object.fromEntries(FLAGS.map(x=>[x,"true"])),...o.env};
 const controller=new AbortController(),calls=[];
 const boundary=s=>{calls.push(s);o.boundary?.(s,env,controller);};
 const identity={mailboxKey:KEY,agentId:"skipper",providerMessageId:"message",providerThreadId:"thread",campaignRequestId:REQUEST};
 const claim=Object.freeze({...identity,incomingId:ID,executionRunId:RUN,claimId:CLAIM,authorityGeneration:GENERATION,authorizedBy:1,memberId:101,commitConfirmed:true,claimWrittenInTransaction:true,transmissionAuthorized:false,...o.claim});
 const now=Date.now(), times={receivedAtMs:now-1000,providerAcceptedAtMs:now-2000};
 const scope=Object.freeze({stage:"incoming_replies",repliesEnabled:true,campaignRunId:RUN,campaignRequestId:REQUEST,authorityGeneration:GENERATION,authorizedBy:1,expiresAt:Math.floor(now/1000)+3600,fingerprintVersion:2,specialistConsultationEnabled:false,...o.scope});
 const recipient=Object.freeze({...times,incomingId:ID,memberId:101,recipientEmail:"client@example.test",recipientVerified:true,messageOwnershipVerified:true,commitConfirmed:false,replyScope:{scope},ownership:{ownership:{...identity,ownerRecordId:ID,ownerKind:"campaign",...o.owner}},...o.recipient});
 const row={...identity,...times,id:ID,authorityGeneration:GENERATION,authorizedBy:1,memberId:101,incomingRunId:RUN,outboundReservationId:"skipper-"+"c".repeat(64),registrationAttemptId:CLAIM,originalProviderMessageId:"original",contentEncrypted:"synthetic",...o.row};
 const content=Object.freeze({...times,id:ID,providerMessageId:"message",providerThreadId:"thread",senderEmail:"client@example.test",recipientMailbox:MAIL,authenticatedDecryptionConfirmed:true,untrustedContent:true,replyAuthorized:false,transmissionAuthorized:false,notificationAuthorized:false,bodyText:"synthetic message",...o.content});
 const tx={async execute(q){boundary("read");assert.match(q.text,/q.status = 'processing'/);assert.ok(q.values.includes(CLAIM));return [o.rows??[row],[]];}};
 const deps={
 "server-only":{},"node:crypto":require("node:crypto"),
 "drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})},
 "./skipper-commercial-db":{async withSkipperCommercialDb(fn){boundary("db");const r=await fn({transaction:cb=>cb(tx)});boundary("commit");if(o.commitFailure)throw Error("UNCERTAIN_COMMIT");return o.substitute?{...r}:r;}},
 "./skipper-authority-generation":{isSkipperAuthorityGeneration:x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x)},
 "./skipper-campaign-reply-mailbox":{createSkipperCampaignReplyMailboxGuard:()=>({assertIdentity(k,a){assert.equal(k,KEY);assert.equal(a,"skipper");}})},
 "./skipper-google-config":{getSkipperGoogleConfig:()=>({mailbox:MAIL})},
 "./skipper-campaign-reply-recipient":{async inspectLockedSkipperCampaignReplyRecipient(t,r,i){assert.equal(t,tx);assert.equal(r,RUN);assert.equal(i,ID);boundary("recipient");return o.noRecipient?null:recipient;}},
 "./skipper-campaign-attempt-reconciliation":{async inspectLockedSkipperCampaignAttemptReconciliation(){boundary("reconcile");return Object.freeze({runId:RUN,ownershipVerified:true,schedulerLockedInTransaction:true,unresolvedAttemptsPresent:false,transmissionAuthorized:false,...o.reconciliation});}},
 "./skipper-campaign-incoming-encryption-binding":{normalizeSkipperCampaignIncomingBinding:x=>Object.freeze(x)},
 "./skipper-campaign-incoming-content-envelope":{decryptSkipperCampaignIncomingContent(b,c,s,m){boundary("decrypt");assert.equal(b.id,ID);assert.equal(c,"synthetic");assert.equal(s,"client@example.test");assert.equal(m,MAIL);if(o.decryptFailure)throw Error("INVALID_CIPHERTEXT");return content;}},
 "./skipper-campaign-reply-grant-evidence":{async inspectLockedSkipperCampaignReplyGrant(t,s){assert.equal(t,tx);assert.equal(s,scope);boundary("grant");if(o.grantFailure)throw Error("INVALID_GRANT");return Object.freeze({requestFingerprint:"f".repeat(64),specialistConsultationRequired:s.specialistConsultationEnabled,grantVerified:true,transmissionAuthorized:false});}},
 "./skipper-database-integer":{parseSkipperDatabaseInteger:Number}
 };
 const mod={exports:{}};
 new Function("require","module","exports","process",compiled)(id=>{if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},mod,mod.exports,{env});
 return {calls,run:()=>mod.exports.recoverSkipperCampaignReplyContent(claim,controller.signal)};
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
