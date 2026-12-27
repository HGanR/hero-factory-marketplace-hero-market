const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const compiled=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,"../../src/lib/executive-agent/skipper-campaign-reply-draft.ts"),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const FLAGS=["SKIPPER_CAMPAIGN_REPLY_DRAFT_ENABLED","SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED","SKIPPER_LIVE_REPLY_DRAFT_ENABLED"];
function harness(o={}){
 const env={ADMIN_USERNAME:"executive",SKIPPER_COMMERCIAL_AI_API_KEY:"synthetic",SKIPPER_COMMERCIAL_AI_MODEL:"test-model",...Object.fromEntries(FLAGS.map(x=>[x,"true"])),...o.env};
 const controller=new AbortController(),calls=[];
 const boundary=s=>{calls.push(s);o.boundary?.(s,env,controller);};
 const claim=Object.freeze({incomingId:"incoming",claimId:"claim",executionRunId:"run",memberId:101,mailboxKey:"mailbox",agentId:"skipper",commitConfirmed:true,...o.claim});
 const message=Object.freeze({id:"incoming",subject:"Trust education",bodyText:"I would like to learn about trusts.",senderEmail:"client@example.test",providerThreadId:"thread",providerMessageId:"message",internetMessageId:"<message@example.test>",authenticatedDecryptionConfirmed:true,untrustedContent:true,...o.message});
 const recovered=Object.freeze({claimId:"claim",executionRunId:"run",commitConfirmed:true,draftAuthorized:false,transmissionAuthorized:false,content:message,...o.recovered});
 let count=0;
 const deps={
 "server-only":{},
 "./skipper-campaign-reply-content-recovery":{async recoverSkipperCampaignReplyContent(c,s){assert.equal(c,claim);assert.ok(s);boundary(++count===1?"recover":"revalidate");return count===1?recovered:Object.freeze({...recovered,...o.confirmed,content:Object.freeze({...message,...o.changedMessage})});}},
 "./skipper-commercial-reply-draft":{async generateSkipperCommercialReplyDraft(input,invoke){boundary("draft");assert.deepEqual(input,{subject:message.subject,bodyText:message.bodyText});return invoke([{role:"user",content:JSON.stringify(input)}]);}},
 "./skipper-commercial-ai-provider":{isSkipperCommercialProviderConfigured:()=>!o.providerDisabled,async invokeSkipperCommercialAi(messages,signal){boundary("provider");assert.ok(signal);assert.equal(messages.length,1);if(o.providerFailure)throw Error("PROVIDER_FAILURE");return Object.hasOwn(o,"draft")?o.draft:"Thank you for your inquiry.";}},
 "./skipper-correspondence-suppression":{requestsSkipperCorrespondenceSuppression(text){boundary("suppression");assert.equal(text,message.subject+"\n"+message.bodyText);return !!o.optOut;}},
 "./skipper-campaign-reply-mailbox":{createSkipperCampaignReplyMailboxGuard:()=>o.noGuard?null:{assertIdentity(k,a){assert.equal(k,"mailbox");assert.equal(a,"skipper");}}}
 };
 const mod={exports:{}};
 new Function("require","module","exports","process",compiled)(id=>{if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},mod,mod.exports,{env});
 return {calls,run:()=>mod.exports.draftSkipperCampaignReply(claim,controller.signal)};
}
test("draft only after recovery and subsequent revalidation",async()=>{const h=harness();const r=await h.run();assert.equal(r.status,"drafted");assert.equal(r.bodyText,"Thank you for your inquiry.");assert.equal(r.persistedAuthorityRevalidated,true);for(const k of ["replyAuthorized","transmissionAuthorized","notificationAuthorized","delegationAuthorized","automaticRetryAllowed"])assert.equal(r[k],false);assert.ok(Object.isFrozen(r));assert.deepEqual(h.calls,["recover","suppression","draft","provider","revalidate"]);});
test("opt-out never invokes AI",async()=>{const h=harness({optOut:true});const r=await h.run();assert.equal(r.status,"suppression_required");assert.equal(r.transmissionAuthorized,false);assert.deepEqual(h.calls,["recover","suppression"]);});
for(const flag of FLAGS)test("disabled "+flag,async()=>{const h=harness({env:{[flag]:"false"}});await assert.rejects(h.run());assert.deepEqual(h.calls,[]);});
for(const o of [{providerDisabled:true},{noGuard:true},{claim:{commitConfirmed:false}},{recovered:{claimId:"foreign"}},{recovered:{draftAuthorized:true}},{message:{untrustedContent:false}},{message:{id:"foreign"}}])test("reject before provider "+JSON.stringify(o),async()=>{const h=harness(o);await assert.rejects(h.run());assert.equal(h.calls.includes("provider"),false);});
for(const o of [{providerFailure:true},{draft:null},{draft:""},{draft:"\u0000"},{draft:"x".repeat(12001)},{changedMessage:{bodyText:"changed"}},{confirmed:{commitConfirmed:false}},{confirmed:{claimId:"foreign"}}])test("reject invalid draft "+JSON.stringify(o).slice(0,100),async()=>{await assert.rejects(harness(o).run());});
for(const stage of ["recover","draft","provider","revalidate"]){
 test("revocation at "+stage,async()=>{await assert.rejects(harness({boundary(s,e){if(s===stage)e[FLAGS[0]]="false";}}).run());});
 test("cancellation at "+stage,async()=>{await assert.rejects(harness({boundary(s,e,c){if(s===stage)c.abort();}}).run());});
}
for(const key of ["ADMIN_USERNAME","SKIPPER_COMMERCIAL_AI_API_KEY","SKIPPER_COMMERCIAL_AI_MODEL"])test("configuration substitution "+key,async()=>{await assert.rejects(harness({boundary(s,e){if(s==="provider")e[key]="changed";}}).run());});
