"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const SOURCE =
  "src/lib/executive-agent/skipper-campaign-incoming-message-coordinator.ts";

const code = ts.transpileModule(
  fs.readFileSync(SOURCE, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS
    }
  }
).outputText;

const FLAGS = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED"
];

const DENIED = Object.freeze({
  replyAuthorized:false,
  notificationAuthorized:false,
  transmissionAuthorized:false,
  ownershipReleaseAllowed:false
});

const REQUEST =
  "11111111-1111-4111-8111-111111111111";

const GEN =
  "22222222-2222-4222-8222-222222222222";

const RUN =
  "33333333-3333-4333-8333-333333333333";

const RES = "skipper-"+"a".repeat(64);
const OTHER = "skipper-"+"b".repeat(64);

const MAILBOX = "skipper@example.test";
const RECIPIENT = "member@example.test";
const ORIGINAL = "original101";
const INCOMING = "incoming101";
const THREAD = "thread101";

const NOW = 1800000000000;

const freeze = Object.freeze;

const hash = input =>
  crypto.createHash("sha256")
    .update(input,"utf8")
    .digest("hex");

const derive = (mailboxKey,messageId) =>
  hash(JSON.stringify([
    "skipper-campaign-incoming-v1",
    mailboxKey,
    messageId
  ]));

const RECORD_ID = derive(hash(MAILBOX),INCOMING);

const REJECTED =
  /CAMPAIGN_INCOMING_COORDINATION_UNCONFIRMED/;

function harness(options = {}) {
  const env = Object.fromEntries(
    FLAGS.map(flag=>[flag,"true"])
  );

  env.ADMIN_USERNAME = "executive-test";

  const config = {
    clientId:"synthetic-client",
    clientSecret:"synthetic-secret",
    agentId:"isolated-agent",
    mailbox:MAILBOX,
    redirectUri:"https://example.test",
    scopes:["readonly"]
  };

  const controller = new AbortController();
  const events = [];
  const clock = {now:NOW};

  let registration = true;
  let contentSignal;
  let committed = false;

  const scope = freeze({
    status:"selected",
    stage:"incoming_sync",
    campaignRunId:RUN,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    initialAuthorityGeneration:GEN,
    authorizedBy:17,
    authorizedAfter:NOW/1000-60,
    expiresAt:NOW/1000+3600,
    durationHours:1,
    repliesEnabled:true,
    notificationsEnabled:true,
    scopeVerified:true,
    schedulerLockedInTransaction:true,
    incomingReadAuthorized:false,
    commitConfirmed:false,
    ...DENIED,
    ...options.scope
  });

  const thread = freeze({
    reservationId:RES,
    registrationAttemptId:
      "44444444-4444-4444-8444-444444444444",
    registrationClaimId:
      "55555555-5555-4555-8555-555555555555",
    outreachRunId:
      "66666666-6666-4666-8666-666666666666",
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    authorizedBy:17,
    memberId:42,
    recipientEmail:RECIPIENT,
    providerMessageId:ORIGINAL,
    providerThreadId:THREAD,
    providerAcceptedAtMs:NOW-30000,
    ...options.thread
  });

  const threads = options.duplicate
    ? [thread,thread]
    : [thread];

  if (!options.mutableThreads) freeze(threads);

  const page = freeze({
    status:"selected",
    scope,
    threads,
    nextCursor:null,
    mailboxReadAuthorized:false,
    ...DENIED,
    ...options.page
  });

  const selection = {
    campaignRunId:RUN,
    page,
    commitConfirmed:true,
    selectionOnly:true,
    mailboxReadAuthorized:false,
    ...DENIED,
    ...options.selection
  };

  if (!options.mutableSelection) freeze(selection);

  const cursor = options.cursor ?? null;

  const identity = freeze({
    reservationId:RES,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    memberId:42,
    providerMessageId:INCOMING,
    providerThreadId:THREAD,
    senderEmail:RECIPIENT,
    recipientMailbox:MAILBOX,
    internalDateMs:NOW-1000,
    ...options.identity
  });

  const content = freeze({
    campaignRunId:RUN,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    reservationId:RES,
    identity,
    subject:freeze({subject:"private subject fixture"}),
    body:freeze({bodyText:"private body fixture"}),
    providerContentRetrieved:true,
    persistedRevalidationConfirmed:true,
    providerHeadersRetrieved:true,
    untrustedContent:true,
    metadataOnly:false,
    senderIdentityVerified:false,
    cryptographicAuthenticationVerified:false,
    contentReadAuthorized:false,
    ...DENIED,
    ...options.content
  });

  const persisted = freeze({
    id:RECORD_ID,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    incomingRunId:RUN,
    memberId:42,
    providerMessageId:INCOMING,
    persistenceConfirmed:true,
    commitConfirmed:true,
    untrustedContent:true,
    automaticRetryAllowed:false,
    ...DENIED,
    ...options.persist
  });

  const state = {
    env,config,controller,events,clock,selection,
    content,scope,thread,
    disableRegistration(){registration=false;},
    get committed(){return committed;}
  };

  function hit(event) {
    events.push(event);
    options.onEvent?.(event,state);

    if(options.failAt===event)
      throw Error("private provider or database error");
  }

  const deps = {
    "server-only":{},
    "node:crypto":crypto,

    "./skipper-campaign-registration-claim":{
      campaignRegistrationEnabled:()=>registration
    },

    "./skipper-google-config":{
      getSkipperGoogleConfig:()=>config
    },

    "./skipper-correspondence-identity":{
      normalizeCorrespondenceAddress:value=>value
    },

    "./skipper-incoming-message-ownership":{
      deriveSkipperCampaignIncomingId:derive
    },

    "./skipper-campaign-message-content-gateway":{
      async retrieveSkipperCampaignMessageContent(
        s,r,m,c,signal
      ) {
        assert.equal(s,selection);
        assert.equal(r,RES);
        assert.equal(m,INCOMING);
        assert.equal(c,cursor);
        assert.ok(signal);

        contentSignal=signal;

        hit("content");

        return options.contentNull ? null : content;
      }
    },

    "./skipper-campaign-incoming-persistence":{
      async persistSkipperCampaignIncoming(
        s,r,receipt,c,signal
      ) {
        assert.equal(s,selection);
        assert.equal(r,RES);
        assert.equal(receipt,content);
        assert.equal(c,cursor);
        assert.equal(signal,contentSignal);

        // Simulate a commit that may already have occurred.
        committed=true;

        hit("persist");

        return options.persistNull ? null : persisted;
      }
    }
  };

  const module = {exports:{}};

  vm.runInNewContext(code,{
    module,
    exports:module.exports,
    AbortSignal,
    process:{env},

    Date:class extends Date {
      static now(){return clock.now;}
    },

    require(name) {
      assert.ok(
        Object.hasOwn(deps,name),
        "Unexpected import: "+name
      );

      return deps[name];
    }
  },{filename:SOURCE});

  return Object.assign(state,{
    run(args=options.run ?? {}) {
      return module.exports.coordinateSkipperCampaignIncomingMessage(
        Object.hasOwn(args,"selection")
          ? args.selection : selection,
        args.reservationId ?? RES,
        args.candidate ?? INCOMING,
        Object.hasOwn(args,"cursor")
          ? args.cursor : cursor,
        controller.signal
      );
    }
  });
}

test("valid coordination invokes content and persistence once",async()=>{
  const h=harness({
    persist:{extraField:"private persistence detail"}
  });

  const r=await h.run();

  assert.deepEqual(h.events,["content","persist"]);
  assert.ok(Object.isFrozen(r));
  assert.equal(r.id,RECORD_ID);
  assert.equal(r.campaignRequestId,REQUEST);
  assert.equal(r.authorityGeneration,GEN);
  assert.equal(r.incomingRunId,RUN);
  assert.equal(r.memberId,42);
  assert.equal(r.providerMessageId,INCOMING);
  assert.equal(r.persistenceConfirmed,true);
  assert.equal(r.commitConfirmed,true);
  assert.equal(r.untrustedContent,true);
  assert.equal(r.automaticRetryAllowed,false);

  for(const key of Object.keys(DENIED))
    assert.equal(r[key],false);

  const serialized=JSON.stringify(r);

  for(const privateValue of [
    "private subject fixture",
    "private body fixture",
    "private persistence detail",
    "synthetic-secret",
    "synthetic-client"
  ]) assert.ok(!serialized.includes(privateValue));
});

test("valid pagination cursor reaches both dependencies",async()=>{
  const h=harness({
    cursor:freeze({
      campaignRequestId:REQUEST,
      authorityGeneration:GEN,
      afterReservationId:OTHER
    })
  });

  assert.equal((await h.run()).commitConfirmed,true);
  assert.deepEqual(h.events,["content","persist"]);
});

for(const flag of FLAGS) {
  test("disabled interlock: "+flag,async()=>{
    const h=harness();
    delete h.env[flag];

    assert.equal(await h.run(),null);
    assert.deepEqual(h.events,[]);
  });
}

test("campaign registration disabled",async()=>{
  const h=harness();
  h.disableRegistration();

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,[]);
});

test("missing administrator configuration",async()=>{
  const h=harness();
  delete h.env.ADMIN_USERNAME;

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,[]);
});

test("pre-cancelled request performs no external work",async()=>{
  const h=harness();
  h.controller.abort();

  await assert.rejects(h.run());
  assert.deepEqual(h.events,[]);
});

const preflight = [
  ["missing selection",{run:{selection:null}}],
  ["mutable selection",{mutableSelection:true}],
  ["unconfirmed selection",{selection:{commitConfirmed:false}}],
  ["invalid selection mode",{selection:{selectionOnly:false}}],
  ["mailbox authorization",{selection:{mailboxReadAuthorized:true}}],
  ["reply authorization",{selection:{replyAuthorized:true}}],
  ["disabled page",{page:{status:"disabled"}}],
  ["page transmission",{page:{transmissionAuthorized:true}}],
  ["incorrect stage",{scope:{stage:"incoming_replies"}}],
  ["run substitution",{scope:{campaignRunId:GEN}}],
  ["invalid campaign",{scope:{campaignRequestId:"bad"}}],
  ["invalid generation",{scope:{authorityGeneration:"bad"}}],
  ["unverified scope",{scope:{scopeVerified:false}}],
  ["unlocked scheduler",{scope:{schedulerLockedInTransaction:false}}],
  ["scope read authorization",{scope:{incomingReadAuthorized:true}}],
  ["scope commit assertion",{scope:{commitConfirmed:true}}],
  ["expired scope",{scope:{
    authorizedAfter:NOW/1000-120,
    expiresAt:NOW/1000-1
  }}],
  ["future authority",{scope:{
    authorizedAfter:NOW/1000+60,
    expiresAt:NOW/1000+3600
  }}],
  ["missing target thread",{thread:{reservationId:OTHER}}],
  ["duplicate target thread",{duplicate:true}],
  ["mutable thread array",{mutableThreads:true}],
  ["thread campaign mismatch",{thread:{campaignRequestId:GEN}}],
  ["thread administrator mismatch",{thread:{authorizedBy:18}}],
  ["invalid member",{thread:{memberId:0}}],
  ["original outbound message",{run:{candidate:ORIGINAL}}],
  ["invalid candidate",{run:{candidate:"invalid\n"}}],
  ["invalid reservation",{run:{reservationId:"invalid"}}],
  ["conflicting cursor",{run:{
    cursor:freeze({
      campaignRequestId:GEN,
      authorityGeneration:GEN,
      afterReservationId:OTHER
    })
  }}]
];

for(const [name,options] of preflight) {
  test("preflight rejection: "+name,async()=>{
    const h=harness(options);

    assert.equal(await h.run(),null);
    assert.deepEqual(h.events,[]);
  });
}

test("selection accessor rejected without evaluation",async()=>{
  const h=harness();

  let invoked=false;

  const selection={...h.selection};

  Object.defineProperty(selection,"page",{
    enumerable:true,
    get(){
      invoked=true;
      throw Error("ACCESSOR_EXECUTED");
    }
  });

  freeze(selection);

  assert.equal(await h.run({selection}),null);
  assert.equal(invoked,false);
  assert.deepEqual(h.events,[]);
});

test("null content does not reach persistence",async()=>{
  const h=harness({contentNull:true});

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,["content"]);
  assert.equal(h.committed,false);
});

const contentConflicts = [
  ["campaignRunId",GEN],
  ["campaignRequestId",GEN],
  ["authorityGeneration",REQUEST],
  ["reservationId",OTHER],
  ["providerContentRetrieved",false],
  ["persistedRevalidationConfirmed",false],
  ["providerHeadersRetrieved",false],
  ["untrustedContent",false],
  ["metadataOnly",true],
  ["senderIdentityVerified",true],
  ["cryptographicAuthenticationVerified",true],
  ["contentReadAuthorized",true],
  ["replyAuthorized",true],
  ["notificationAuthorized",true],
  ["transmissionAuthorized",true],
  ["ownershipReleaseAllowed",true],
  ["identity",null],
  ["subject",null],
  ["body",{}]
];

for(const [field,value] of contentConflicts) {
  test("content receipt conflict: "+field,async()=>{
    const h=harness({
      content:{[field]:value}
    });

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,["content"]);
  });
}

const identityConflicts = [
  ["campaignRequestId",GEN],
  ["authorityGeneration",REQUEST],
  ["reservationId",OTHER],
  ["memberId",43],
  ["providerMessageId",ORIGINAL],
  ["providerThreadId","other-thread"],
  ["senderEmail","other@example.test"],
  ["recipientMailbox","other@example.test"],
  ["internalDateMs",NOW-30000],
  ["internalDateMs",NOW+1000],
  ["internalDateMs","1800000000000"]
];

for(const [field,value] of identityConflicts) {
  test("identity conflict: "+field+"="+String(value),async()=>{
    const h=harness({
      identity:{[field]:value}
    });

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,["content"]);
  });
}

const persistenceConflicts = [
  ["id","a".repeat(64)],
  ["campaignRequestId",GEN],
  ["authorityGeneration",REQUEST],
  ["incomingRunId",GEN],
  ["memberId",43],
  ["providerMessageId",ORIGINAL],
  ["persistenceConfirmed",false],
  ["commitConfirmed",false],
  ["untrustedContent",false],
  ["automaticRetryAllowed",true],
  ["replyAuthorized",true],
  ["notificationAuthorized",true],
  ["transmissionAuthorized",true],
  ["ownershipReleaseAllowed",true]
];

for(const [field,value] of persistenceConflicts) {
  test("persistence receipt conflict: "+field,async()=>{
    const h=harness({
      persist:{[field]:value}
    });

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,["content","persist"]);
    assert.equal(h.committed,true);
  });
}

test("null persistence confirmation is uncertain",async()=>{
  const h=harness({persistNull:true});

  await assert.rejects(h.run(),REJECTED);
  assert.deepEqual(h.events,["content","persist"]);
  assert.equal(h.committed,true);
});

for(const event of ["content","persist"]) {
  test("dependency failure is not retried: "+event,async()=>{
    const h=harness({failAt:event});

    await assert.rejects(h.run(),REJECTED);

    assert.deepEqual(
      h.events,
      event==="content"
        ? ["content"] : ["content","persist"]
    );
  });

  test("cancellation checkpoint: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.controller.abort();
      }
    });

    await assert.rejects(h.run(),REJECTED);

    assert.deepEqual(
      h.events,
      event==="content"
        ? ["content"] : ["content","persist"]
    );
  });

  test("configuration drift: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.config.agentId="different-agent";
      }
    });

    await assert.rejects(h.run(),REJECTED);

    assert.deepEqual(
      h.events,
      event==="content"
        ? ["content"] : ["content","persist"]
    );
  });

  test("administrator drift: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.env.ADMIN_USERNAME="other-admin";
      }
    });

    await assert.rejects(h.run(),REJECTED);

    assert.deepEqual(
      h.events,
      event==="content"
        ? ["content"] : ["content","persist"]
    );
  });

  test("authority expires: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.clock.now=s.scope.expiresAt*1000;
      }
    });

    await assert.rejects(h.run(),REJECTED);

    assert.deepEqual(
      h.events,
      event==="content"
        ? ["content"] : ["content","persist"]
    );
  });

  for(const flag of FLAGS) {
    test("interlock drift: "+event+" "+flag,async()=>{
      const h=harness({
        onEvent(e,s){
          if(e===event)s.env[flag]="false";
        }
      });

      await assert.rejects(h.run(),REJECTED);

      assert.deepEqual(
        h.events,
        event==="content"
          ? ["content"] : ["content","persist"]
      );
    });
  }
}

test("coordinator has no direct provider or database calls",()=>{
  const source=fs.readFileSync(SOURCE,"utf8");

  assert.doesNotMatch(source,/fetch\s*\(/);
  assert.doesNotMatch(source,/\.execute\s*\(/);
  assert.doesNotMatch(source,/\.transaction\s*\(/);

  assert.doesNotMatch(
    source,
    /retrieveSkipperCampaignThreadMetadata|retrieveSkipperCampaignMessageHeaders/
  );

  assert.equal(
    [...source.matchAll(
      /await retrieveSkipperCampaignMessageContent\(/g
    )].length,
    1
  );

  assert.equal(
    [...source.matchAll(
      /await persistSkipperCampaignIncoming\(/g
    )].length,
    1
  );
});
