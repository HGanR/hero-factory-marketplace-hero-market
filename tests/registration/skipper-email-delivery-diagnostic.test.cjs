"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const root=path.resolve(__dirname,"../..");
const endpoint="src/app/api/admin/executive-agent/email-delivery-diagnostic/route.ts";
const core="src/lib/executive-agent/skipper-email-delivery-diagnostic.ts";
const env={VERCEL_ENV:"production",SKIPPER_EMAIL_DIAGNOSTIC_ENABLED:"true",SKIPPER_EMAIL_DIAGNOSTIC_RECIPIENT:"test@example.com"};
const signal=()=>new AbortController().signal;

function fixture(opt={}){
  const e={...env,...opt.env},events=[],cache=new Map();
  let audit=null,blocks={suppressed:0,bounced:0,contacted:0,...opt.blocks},members={members:1,pending:1,verified:0,...opt.members};
  const sql=(pieces,...values)=>({text:pieces.join("?"),values});
  const db={async execute(q){
    if(q.text.includes("COUNT(DISTINCT"))return [[members]];
    if(q.text.includes("SELECT EXISTS"))return [[blocks]];
    if(q.text.includes("SELECT toolName"))return [audit?[audit]:[]];
    if(q.text.includes("INSERT INTO executive_agent_audit_logs")){
      events.push("intent");
      if(audit||opt.insertFails)throw Error("duplicate");
      audit={toolName:"skipper_email_delivery_diagnostic",outputJson:'{"state":"intent_recorded"}'};
      return [{affectedRows:1}];
    }
    if(q.text.includes("UPDATE executive_agent_audit_logs")){
      events.push("accounting");
      if(opt.updateFails)throw Error("storage");
      audit.outputJson='{"state":"accepted"}';return [{affectedRows:1}];
    }
    throw Error("unexpected SQL");
  }};
  const fetch=async(url,init)=>{
    events.push("send");
    assert.equal(url,"https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const raw=Buffer.from(JSON.parse(init.body).raw,"base64url").toString();
    assert.match(raw,/^From: skipper@example.com\r\nTo: test@example.com\r\nSubject: SKIPPER email delivery test\r\n/);
    if(opt.sendFails)throw Error("timeout");
    return new Response(JSON.stringify({id:"message",threadId:"thread"}));
  };
  function load(file){
    if(cache.has(file))return cache.get(file).exports;
    const mod={exports:{}};cache.set(file,mod);
    const code=ts.transpileModule(fs.readFileSync(path.join(root,file),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    new Function("require","module","exports","process","fetch",code)(dep=>{
      if(dep==="server-only")return {};
      if(dep==="node:crypto")return require(dep);
      if(dep==="drizzle-orm")return {sql};
      if(dep.endsWith("skipper-commercial-db"))return {withSkipperCommercialDb:async fn=>fn(db)};
      if(dep.endsWith("skipper-google-config"))return {getSkipperGoogleConfig:()=>({mailbox:"skipper@example.com",clientId:"c",clientSecret:"s",agentId:"a",redirectUri:"r"})};
      if(dep.endsWith("google-token"))return {getValidSkipperGoogleAccessToken:async()=>{events.push("token");return opt.noToken?null:"synthetic-token";}};
      if(dep.endsWith("skipper-email-verification-store"))return {SKIPPER_EMAIL_CONSENT_VERSION:"v1"};
      if(dep.endsWith("skipper-bounded-json"))return {readSkipperBoundedJson:async r=>r.json()};
      if(dep.endsWith("skipper-email-delivery-diagnostic"))return load(core);
      if(dep.endsWith("require-skipper-correspondence-admin"))return {requireSkipperCorrespondenceAdmin:async()=>opt.unauthorized?null:1};
      if(dep==="next/server")return {NextResponse:{json:(body,init)=>({body,status:init.status,headers:init.headers})}};
      throw Error("unexpected dependency "+dep);
    },mod,mod.exports,{env:e},fetch);
    return mod.exports;
  }
  const api=load(core),route=load(endpoint);
  const send=(recipient="test@example.com",auth=async()=>true)=>api.sendEmailDeliveryDiagnostic(1,recipient,auth,signal());
  function request(body={},origin="https://site.example"){
    const r=new Request("https://site.example/api/diagnostic",{method:"POST",headers:{"content-type":"application/json",origin},body:JSON.stringify(body)});
    r.nextUrl=new URL(r.url);return r;
  }
  return {api,route,events,send,request,inspect:()=>api.inspectEmailDeliveryDiagnostic(signal()),setBlocks:v=>{blocks={...blocks,...v}}};
}
test("test configuration is production and explicitly pinned",()=>{
  for(const x of [{VERCEL_ENV:"preview"},{VERCEL_ENV:undefined},{SKIPPER_EMAIL_DIAGNOSTIC_ENABLED:"false"},{SKIPPER_EMAIL_DIAGNOSTIC_RECIPIENT:"a@example.com,b@example.com"},{SKIPPER_EMAIL_DIAGNOSTIC_RECIPIENT:"a@example.com\r\nBcc:x@y.com"},{SKIPPER_CAMPAIGN_VALIDATION_MODE:"false"}]){
    assert.equal(fixture({env:x}).api.getEmailDiagnosticConfiguration(),null);
  }
});
test("reports consent separately from diagnostic status",async()=>{
  const f=fixture();assert.equal((await f.inspect()).campaignEligible,false);assert.equal((await f.inspect()).testStatus,"not_attempted");assert.deepEqual(f.events,[]);
});
test("valid test consumes exactly one intent and one send",async()=>{
  const f=fixture();assert.equal(await f.send(),"accepted");assert.equal(await f.send(),"blocked");assert.equal((await f.inspect()).testStatus,"accepted");assert.deepEqual(f.events,["token","intent","send","accounting"]);
});
test("alternate recipients never reach token or provider",async()=>{
  const f=fixture();assert.equal(await f.send("other@example.com"),"blocked");assert.deepEqual(f.events,[]);
});
for(const k of ["suppressed","bounced"]){test(k+" blocks test",async()=>{const f=fixture({blocks:{[k]:1}});assert.equal(await f.send(),"blocked");assert.deepEqual(f.events,[]);});}
test("ambiguous member blocks test",async()=>{const f=fixture({members:{members:2}});assert.equal(await f.send(),"blocked");assert.deepEqual(f.events,[]);});
test("mailbox unavailable consumes no intent",async()=>{const f=fixture({noToken:true});assert.equal(await f.send(),"mailbox_unavailable");assert.deepEqual(f.events,["token"]);});
test("authorization revoked before claim prevents send",async()=>{const f=fixture();assert.equal(await f.send("test@example.com",async()=>false),"blocked");assert.deepEqual(f.events,["token"]);});
test("unconfirmed intent prevents send",async()=>{const f=fixture({insertFails:true});assert.equal(await f.send(),"review_required");assert.deepEqual(f.events,["token","intent"]);});
test("uncertain Gmail send never retries",async()=>{const f=fixture({sendFails:true});assert.equal(await f.send(),"review_required");assert.equal(await f.send(),"blocked");assert.equal((await f.inspect()).testStatus,"review_required");assert.deepEqual(f.events,["token","intent","send"]);});
test("unconfirmed accounting never retries",async()=>{const f=fixture({updateFails:true});assert.equal(await f.send(),"review_required");assert.equal(await f.send(),"blocked");assert.deepEqual(f.events,["token","intent","send","accounting"]);});
test("concurrent confirmations allow at most one send",async()=>{const f=fixture();const results=await Promise.all([f.send(),f.send()]);assert.ok(results.includes("accepted"));assert.equal(f.events.filter(x=>x==="send").length,1);});
test("suppression after intent prevents send",async()=>{const f=fixture();let calls=0;assert.equal(await f.send("test@example.com",async()=>{calls++;if(calls===1){return true;}f.setBlocks({suppressed:1});return false;}),"review_required");assert.ok(!f.events.includes("send"));});
test("route rejects cross origin, unauthenticated and incorrect confirmation",async()=>{
  const body={recipient:"test@example.com",confirmation:"I control this test inbox"};
  const f=fixture();assert.equal((await f.route.POST(f.request(body,"https://other.example"))).status,403);
  assert.equal((await f.route.POST(f.request({...body,recipient:"other@example.com"}))).status,400);
  assert.equal((await f.route.POST(f.request({...body,extra:true}))).status,400);
  assert.deepEqual(f.events,[]);
  const unauthorized=fixture({unauthorized:true});assert.equal((await unauthorized.route.POST(unauthorized.request(body))).status,401);assert.deepEqual(unauthorized.events,[]);
});
test("confirmed route triggers exactly one live diagnostic, not campaign",async()=>{const f=fixture();const r=await f.route.POST(f.request({recipient:"test@example.com",confirmation:"I control this test inbox"}));assert.equal(r.status,200);assert.deepEqual(r.body,{status:"accepted"});assert.equal(f.events.filter(x=>x==="send").length,1);});
