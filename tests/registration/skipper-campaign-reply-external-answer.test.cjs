const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ts=require("typescript"),crypto=require("node:crypto");
const dir=path.resolve(__dirname,"../../src/lib/executive-agent");
const compile=(n)=>ts.transpileModule(fs.readFileSync(path.join(dir,n+".ts"),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const box="skipper@example.test",person="member@example.test",now=Date.now(),candidate=Object.freeze({incomingId:"a".repeat(64),memberId:42,mailboxKey:"b".repeat(64),agentId:"skipper",providerMessageId:"in1",providerThreadId:"thread1",receivedAtMs:now-2000,providerAcceptedAtMs:now-10000});
const page=Object.freeze({campaignRequestId:"request",authorityGeneration:"generation",authorizedBy:17,mailboxKey:candidate.mailboxKey,agentId:candidate.agentId,candidates:Object.freeze([candidate])});
const message=(id,date,labels,from,to)=>({id,threadId:"thread1",internalDate:String(date),labelIds:labels,payload:{headers:[{name:"From",value:from},{name:"To",value:to}]}});
const incoming=message("in1",candidate.receivedAtMs,["INBOX"],person,box);
const sent=message("sent1",now-1000,["SENT"],box,"Member <"+person+">");
const thread=(...messages)=>({id:"thread1",messages});
function fixture(o={}){
 const loads=new Map(),calls=[],audit={};const ctrl=new AbortController();
 const recipient={incomingId:candidate.incomingId,memberId:candidate.memberId,receivedAtMs:candidate.receivedAtMs,providerAcceptedAtMs:candidate.providerAcceptedAtMs,
   recipientVerified:true,messageOwnershipVerified:true,checkedInTransaction:true,recipientEmail:person,
   ownership:{ownership:{...candidate}},replyScope:{scope:{...page,expiresAt:Math.floor(now/1000)+300}}};
 const tx={async execute(q){calls.push(q.text.startsWith("INSERT")?"insert":"read");if(q.text.startsWith("INSERT")){
   assert.match(q.text,/UTC_TIMESTAMP\(\)\)$/); const [id,adminUserId,targetId,inputJson,outputJson]=q.values;
   Object.assign(audit,{id,adminUserId,targetId,inputJson,outputJson,toolName:"skipper_campaign_external_answer",actionType:"reply_already_answered",targetType:"campaign_incoming_message",prompt:null,approvalStatus:"not_required",recorded:1});
   return [{affectedRows:o.mutation??1}];}return [[{...audit,...o.readback}]];}};
 const fakeFetch=async(url,options)=>{assert.equal(options.method,"GET");assert.equal(options.redirect,"error");const u=new URL(url);calls.push(u.pathname.endsWith("profile")?"profile":"thread");if(u.pathname.endsWith("profile"))return Response.json({emailAddress:o.profile??box});assert.match(u.pathname,/threads\/thread1$/);assert.equal(u.searchParams.get("format"),"metadata");return Response.json(o.thread??thread(incoming,sent));};
 const req=(n)=>{if(n==="server-only")return {};if(n==="node:crypto")return crypto;if(n==="drizzle-orm")return {sql:(s,...values)=>({text:s.join("?").replace(/\s+/g," ").trim(),values})};
   if(n.endsWith("google-token"))return {getValidSkipperGoogleAccessToken:async()=>"synthetic-token"};
   if(n==="./skipper-google-config")return {getSkipperGoogleConfig:()=>({mailbox:box})};
   if(n==="./skipper-campaign-reply-mailbox")return {createSkipperCampaignReplyMailboxGuard:()=>({assertIdentity(m,a){assert.equal(m,candidate.mailboxKey);assert.equal(a,candidate.agentId);}})};
   if(n==="./skipper-campaign-reply-recipient")return {inspectLockedSkipperCampaignReplyRecipient:async()=>o.recipient===null?null:{...recipient,...o.recipient}};
   if(loads.has(n))return loads.get(n);const m={exports:{}};loads.set(n,m.exports);new Function("require","module","exports","fetch",compile(n.slice(2)))(req,m,m.exports,fakeFetch);return m.exports;};
 const m={exports:{}};new Function("require","module","exports","fetch",compile("skipper-campaign-reply-external-answer"))(req,m,m.exports,fakeFetch);
 return {calls,audit,api:m.exports,run:()=>m.exports.retireLockedSkipperExternallyAnsweredReply(tx,"run",page,ctrl.signal,()=>ctrl.signal.throwIfAborted())};
}
test("a later direct SENT reply retires only the verified incoming message, with no provider write",async()=>{const f=fixture();assert.equal(await f.run(),true);assert.deepEqual(f.calls,["profile","thread","insert","read"]);assert.equal(JSON.parse(f.audit.inputJson).incomingId,candidate.incomingId);assert.equal(JSON.parse(f.audit.outputJson).transmissionAuthorized,false);assert.doesNotMatch(JSON.stringify(f.audit),/@example\.test|synthetic-token/);});
for(const [label,t] of [
 ["no later reply",thread(incoming)],["earlier sent",thread(message("old",now-3000,["SENT"],box,person),incoming)],
 ["simultaneous sent",thread(incoming,message("same",candidate.receivedAtMs,["SENT"],box,person))],
 ["wrong recipient",thread(incoming,message("wrong",now-1000,["SENT"],box,"other@example.test"))],
 ["wrong sender",thread(incoming,message("wrong",now-1000,["SENT"],person,person))],
 ["draft",thread(incoming,message("draft",now-1000,["DRAFT"],box,person))],
 ["trash sent",thread(incoming,message("trash",now-1000,["SENT","TRASH"],box,person))],
 ["new inbound only",thread(incoming,message("in2",now-1000,["INBOX"],person,box))],
]){
 test(label+" does not mark answered",async()=>{const f=fixture({thread:t});assert.equal(await f.run(),false);assert.deepEqual(f.calls,["profile","thread"]);});
}
for(const [label,o] of [["wrong mailbox",{profile:"different@example.test"}],["missing incoming",{thread:thread(sent)}],["wrong thread",{thread:{id:"other",messages:[incoming,sent]}}],["duplicate IDs",{thread:thread(incoming,incoming,sent)}],["wrong incoming sender",{thread:thread({...incoming,payload:sent.payload},sent)}],["unconfirmed mutation",{mutation:0}],["unconfirmed readback",{readback:{recorded:0}}],["recipient mismatch",{recipient:{receivedAtMs:1}}]])test(label+" fails closed",async()=>{const f=fixture(o);await assert.rejects(f.run(),/CAMPAIGN_EXTERNAL_ANSWER_UNCONFIRMED/);});
test("ineligible recipient makes no provider request",async()=>{const f=fixture({recipient:null});assert.equal(await f.run(),false);assert.deepEqual(f.calls,[]);});
