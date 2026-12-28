const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname,
  "../../src/lib/executive-agent/skipper-campaign-reply-claim-execution.ts"), "utf8"), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}
}).outputText;
const RUN = "11111111-1111-4111-8111-111111111111";
const REQUEST = "22222222-2222-4222-8222-222222222222";
const GENERATION = "33333333-3333-4333-8333-333333333333";
const CLAIM = "44444444-4444-4444-8444-444444444444";
const ID = "a".repeat(64);
const MAILBOX = "b".repeat(64);
const FLAGS = ["CLAIM_EXECUTION","CANDIDATES","QUEUE_PREPARATION","CLAIM","MAILBOX","SCOPE","RECIPIENT","OWNERSHIP"].map(x => "SKIPPER_CAMPAIGN_REPLY_"+x+"_ENABLED");
function harness(options = {}) {
  const env = {ADMIN_USERNAME:"executive", ...Object.fromEntries(FLAGS.map(x=>[x,"true"])), ...options.env};
  const controller = new AbortController();
  const calls = [];
  const boundary = stage => {calls.push(stage); options.boundary?.(stage,env,controller);};
  const identity = {incomingId:ID,memberId:101,mailboxKey:MAILBOX,agentId:"skipper",providerMessageId:"message",providerThreadId:"thread"};
  const authority = {campaignRequestId:REQUEST,authorityGeneration:GENERATION,authorizedBy:1};
  const page = Object.freeze({...authority,campaignRunId:RUN,mailboxKey:MAILBOX,agentId:"skipper",
    candidates:Object.freeze(options.empty?[]:[Object.freeze(identity)]),commitConfirmed:false,
    candidateSelectionVerified:true,mailboxConfigurationBound:true,transmissionAuthorized:false,...options.page});
  const recipient = {incomingId:ID,memberId:101,replyScope:{scope:{...authority,expiresAt:Math.floor(Date.now()/1000)+3600}},
    ownership:{ownership:{...identity}},...options.recipient};
  const prepared = {...authority,incomingId:ID,campaignRunId:RUN,memberId:101,status:"queued",commitConfirmed:false,queueEntryVerified:true,...options.prepared};
  const claim = Object.freeze({...identity,...authority,claimId:CLAIM,executionRunId:RUN,claimWrittenInTransaction:true,
    commitConfirmed:false,transmissionAuthorized:false,decryptionAuthorized:false,draftAuthorized:false,replyAuthorized:false,notificationAuthorized:false,...options.claim});
  const tx = {async execute(query){boundary("readback"); assert.match(query.text,/status = 'processing'/); return [options.rows??[{incomingId:ID}],[]];}};
  const deps = {
    "server-only":{},
    "drizzle-orm":{sql:(strings,...values)=>({text:strings.join("?"),values})},
    "./skipper-authority-generation":{isSkipperAuthorityGeneration:x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x)},
    "./skipper-commercial-db":{async withSkipperCommercialDb(fn){boundary("db");const result=await fn({async transaction(cb){boundary("transaction");return cb(tx);}});boundary("commit");if(options.commitFailure)throw Error("UNCERTAIN_COMMIT");return options.substitute?{...result}:result;}},
    "./skipper-campaign-reply-mailbox":{createSkipperCampaignReplyMailboxGuard:()=>({assertCurrent(){},assertIdentity(m,a){assert.equal(m,MAILBOX);assert.equal(a,"skipper");}})},
    "./skipper-campaign-reply-candidates":{async inspectLockedSkipperCampaignReplyCandidates(t,r){assert.equal(t,tx);assert.equal(r,RUN);boundary("select");return options.noScope?null:page;}},
    "./skipper-campaign-reply-recipient":{async inspectLockedSkipperCampaignReplyRecipient(t,r,i){assert.equal(t,tx);assert.equal(i,ID);boundary("recipient");return options.noRecipient?null:recipient;}},
    "./skipper-campaign-reply-queue-preparation":{async prepareLockedSkipperCampaignReplyQueueEntry(t,r,i){assert.equal(t,tx);assert.equal(i,ID);boundary("prepare");return prepared;}},
    "./skipper-campaign-reply-claim":{async claimLockedSkipperCampaignReply(t,r,i){assert.equal(t,tx);assert.equal(i,ID);boundary("claim");return options.noClaim?null:claim;}}
  };
  const mod={exports:{}};
  new Function("require","module","exports","process",compiled)(id=>{if(id==="./skipper-campaign-database-binding")return require("./skipper-campaign-database-binding-fixture.cjs")(env);if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id];},mod,mod.exports,{env});
  return {calls,page,run:(id=RUN,expected)=>mod.exports.claimSkipperCampaignReply(id,controller.signal,expected)};
}
test("committed claim retains restricted permissions",async()=>{const h=harness();const r=await h.run();assert.equal(r.claimId,CLAIM);assert.equal(r.commitConfirmed,true);assert.equal(r.transmissionAuthorized,false);assert.equal(r.decryptionAuthorized,false);assert.equal(Object.isFrozen(r),true);assert.deepEqual(h.calls,["db","transaction","select","recipient","prepare","claim","readback","commit"]);});
for(const flag of FLAGS)test("disabled "+flag,async()=>{const h=harness({env:{[flag]:"false"}});assert.equal(await h.run(),null);assert.deepEqual(h.calls,[]);});
for(const option of ["empty","noScope","noRecipient","noClaim"])test(option+" produces no committed claim",async()=>{const h=harness({[option]:true});assert.equal(await h.run(),null);assert.equal(h.calls.includes("readback"),false);});
for(const stage of ["select","recipient","prepare","claim","readback","commit"]) {
  test("revocation at "+stage,async()=>{const h=harness({boundary(s,e){if(s===stage)e[FLAGS[0]]="false";}});await assert.rejects(h.run());});
  test("cancellation at "+stage,async()=>{const h=harness({boundary(s,e,c){if(s===stage)c.abort();}});await assert.rejects(h.run());});
}
for(const options of [{rows:[]},{rows:[{incomingId:ID},{incomingId:ID}]},{rows:[{incomingId:"wrong"}]},{substitute:true},{commitFailure:true},{page:{campaignRunId:REQUEST}},{prepared:{status:"sent"}},{claim:{memberId:999}},{claim:{transmissionAuthorized:true}}])test("reject "+JSON.stringify(options),async()=>{await assert.rejects(harness(options).run());});
test("invalid run never opens database",async()=>{const h=harness();await assert.rejects(h.run("invalid"));assert.deepEqual(h.calls,[]);});


test("scheduler-pinned page must match before any queue write",async()=>{
 const h=harness({env:{SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED:"true"}});
 const r=await h.run(RUN,h.page);assert.equal(r.commitConfirmed,true);
});
for(const change of [{campaignRequestId:GENERATION},{authorityGeneration:REQUEST},{authorizedBy:2},{mailboxKey:"c".repeat(64)},{hasMore:true},
 {candidates:Object.freeze([])},{candidates:Object.freeze([Object.freeze({incomingId:ID,memberId:999})])}])test("changed scheduler page fails before recipient/queue/claim "+JSON.stringify(change),async()=>{
 const h=harness({env:{SKIPPER_CAMPAIGN_REPLY_STAGE_ENABLED:"true"}});
 await assert.rejects(h.run(RUN,Object.freeze({...h.page,...change})));
 assert.ok(!h.calls.includes("recipient"));assert.ok(!h.calls.includes("prepare"));assert.ok(!h.calls.includes("claim"));
});
test("scheduler integration disabled rejects expected-page claim before database access",async()=>{
 const h=harness();await assert.rejects(h.run(RUN,h.page));assert.deepEqual(h.calls,[]);
});
test("claim refuses database target drift",async()=>{
 const h=harness({env:{DATABASE_URL:"synthetic-a"},boundary(s,e){if(s==="select")e.DATABASE_URL="synthetic-b";}});
 await assert.rejects(h.run());assert.ok(!h.calls.includes("prepare"));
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


test("dedicated validation mode permits verified claim",
async () => {
  const h = harness({env: dedicatedValidationEnv()});
  const r = await h.run();
  assert.equal(r.commitConfirmed, true);
  assert.equal(r.transmissionAuthorized, false);
});

for (const [reason, mutate] of
  Object.entries(validationSubstitutions)) {

  test("validation substitution blocks claim: " +
    reason, async () => {

    const h = harness({
      env: dedicatedValidationEnv(),
      boundary(s,e) {
        if (s === "select") mutate(e);
      }
    });

    await assert.rejects(h.run());
    assert.ok(!h.calls.includes("prepare"));
    assert.ok(!h.calls.includes("claim"));
  });
}
