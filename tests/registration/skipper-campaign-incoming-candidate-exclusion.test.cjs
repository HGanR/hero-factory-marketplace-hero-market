"use strict";

const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const SOURCE =
  "src/lib/executive-agent/skipper-campaign-incoming-candidate-exclusion.ts";

const code = ts.transpileModule(
  fs.readFileSync(SOURCE,"utf8"),
  {
    compilerOptions:{
      target:ts.ScriptTarget.ES2022,
      module:ts.ModuleKind.CommonJS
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
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_DISCOVERY_ENABLED"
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
const AGENT = "isolated-agent";
const ORIGINAL = "original101";
const INCOMING = "incoming101";
const THREAD = "thread101";
const NOW = 1800000000000;

const freeze = Object.freeze;

const hash = value =>
  crypto.createHash("sha256")
    .update(value,"utf8")
    .digest("hex");

const derive = (mailboxKey,messageId) =>
  hash(JSON.stringify([
    "skipper-campaign-incoming-v1",
    mailboxKey,messageId
  ]));

const MAILBOX_KEY = hash(MAILBOX);
const RECORD_ID = derive(MAILBOX_KEY,INCOMING);

const CLEAR = {
  ownershipExists:0,
  campaignExists:0,
  historicalLegacyExists:0
};

const REJECTED =
  /CAMPAIGN_INCOMING_CANDIDATE_EVIDENCE_UNCONFIRMED/;

function harness(options={}) {
  const env=Object.fromEntries(
    FLAGS.map(flag=>[flag,"true"])
  );

  env.ADMIN_USERNAME="executive-test";

  const config={
    clientId:"synthetic-client",
    clientSecret:"synthetic-secret",
    agentId:AGENT,
    mailbox:MAILBOX,
    redirectUri:"https://example.test",
    scopes:["readonly"]
  };

  const events=[];
  const queries=[];
  const controller=new AbortController();
  const clock={now:NOW};

  let registration=true;
  let callbackEvidence;

  const scope=freeze({
    status:"selected",
    stage:"incoming_sync",
    campaignRunId:RUN,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    authorizedBy:17,
    authorizedAfter:NOW/1000-60,
    expiresAt:NOW/1000+3600,
    scopeVerified:true,
    schedulerLockedInTransaction:true,
    incomingReadAuthorized:false,
    commitConfirmed:false,
    ...DENIED,
    ...options.scope
  });

  const thread=freeze({
    reservationId:RES,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    authorizedBy:17,
    memberId:42,
    recipientEmail:"member@example.test",
    providerMessageId:ORIGINAL,
    providerThreadId:THREAD,
    providerAcceptedAtMs:NOW-30000,
    ...options.thread
  });

  const page=freeze({
    status:"selected",
    scope,
    threads:freeze([thread]),
    nextCursor:null,
    mailboxReadAuthorized:false,
    ...DENIED,
    ...options.page
  });

  const selection=freeze({
    campaignRunId:RUN,
    page,
    commitConfirmed:true,
    selectionOnly:true,
    mailboxReadAuthorized:false,
    ...DENIED,
    ...options.selection
  });

  const candidate={
    messageId:INCOMING,
    threadId:THREAD,
    internalDateMs:NOW-1000,
    labels:freeze(["INBOX"]),
    ...options.candidate
  };

  if(!options.mutableCandidate)freeze(candidate);

  const candidates=options.duplicate
    ? [candidate,candidate]
    : [candidate];

  if(!options.mutableArray)freeze(candidates);

  const metadata=freeze({
    reservationId:RES,
    providerThreadId:THREAD,
    originalProviderMessageId:ORIGINAL,
    originalMessageVerified:true,
    incomingCandidates:candidates,
    metadataOnly:true,
    senderIdentityVerified:false,
    contentReadAuthorized:false,
    ...DENIED,
    ...options.metadata
  });

  const discovery=freeze({
    campaignRunId:RUN,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    reservationId:RES,
    metadata,
    persistedRevalidationConfirmed:true,
    providerMetadataRetrieved:true,
    metadataOnly:true,
    senderIdentityVerified:false,
    contentReadAuthorized:false,
    ...DENIED,
    ...options.discovery
  });

  const authorization=freeze({
    campaignRunId:RUN,
    scope:freeze({...scope,...options.lockedScope}),
    thread,
    persistedAuthorizationConfirmed:true,
    conversationLockedInTransaction:true,
    schedulerLockedInTransaction:true,
    persistenceAuthorized:false,
    commitConfirmed:false,
    mailboxReadAuthorized:false,
    ...DENIED,
    ...options.auth
  });

  const cursor=options.cursor ?? null;

  const state={
    env,config,events,queries,controller,clock,
    selection,discovery,scope,
    disableRegistration(){registration=false;},
    get callbackEvidence(){return callbackEvidence;}
  };

  function hit(event) {
    events.push(event);
    options.onEvent?.(event,state);

    if(options.failAt===event)
      throw Error("private database error");
  }

  const transaction={
    async execute(query) {
      queries.push(query);
      hit("query");

      if(Object.hasOwn(options,"raw"))
        return options.raw;

      const rows=Object.hasOwn(options,"rows")
        ? options.rows
        : [{...CLEAR,...options.evidence}];

      return [rows];
    }
  };

  const deps={
    "server-only":{},
    "node:crypto":crypto,

    "drizzle-orm":{
      sql:(strings,...values)=>({
        text:strings.join("?"),values
      })
    },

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

    "./skipper-correspondence-db":{
      async withSkipperCorrespondenceDb(signal,run) {
        assert.ok(signal);
        hit("open");

        return run({
          async transaction(work) {
            hit("begin");

            try {
              callbackEvidence=await work(transaction);
            } catch(error) {
              events.push("rollback");
              throw error;
            }

            hit("commit");

            return options.replaceCommit
              ? freeze({...callbackEvidence})
              : callbackEvidence;
          }
        });
      }
    },

    "./skipper-campaign-incoming-persistence-authorization":{
      async inspectLockedSkipperCampaignIncomingPersistenceAuthorization(
        tx,s,r,c,signal
      ) {
        assert.equal(tx,transaction);
        assert.equal(s,selection);
        assert.equal(r,RES);
        assert.equal(c,cursor);
        assert.ok(signal);

        hit("authorization");

        return authorization;
      }
    }
  };

  const module={exports:{}};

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
        "Unexpected dependency: "+name
      );

      return deps[name];
    }

  },{filename:SOURCE});

  return Object.assign(state,{
    run(args=options.run ?? {}) {
      return module.exports.inspectSkipperCampaignIncomingCandidate(
        Object.hasOwn(args,"selection")
          ? args.selection : selection,
        args.reservationId ?? RES,
        args.candidate ?? INCOMING,
        Object.hasOwn(args,"discovery")
          ? args.discovery : discovery,
        Object.hasOwn(args,"cursor")
          ? args.cursor : cursor,
        controller.signal
      );
    }
  });
}

for(const ownership of [0,1]) {
  for(const campaign of [0,1]) {
    for(const legacy of [0,1]) {
      test(
        "evidence combination "+ownership+campaign+legacy,
        async()=>{
          const h=harness({
            evidence:{
              ownershipExists:ownership,
              campaignExists:campaign,
              historicalLegacyExists:legacy
            }
          });

          const result=await h.run();

          assert.deepEqual(h.events,[
            "open","begin","authorization","query","commit"
          ]);

          assert.ok(Object.isFrozen(result));

          assert.equal(
            result.disposition,
            ownership||campaign||legacy
              ? "excluded_existing_evidence"
              : "no_existing_evidence"
          );

          assert.equal(result.campaignRunId,RUN);
          assert.equal(result.campaignRequestId,REQUEST);
          assert.equal(result.authorityGeneration,GEN);
          assert.equal(result.reservationId,RES);
          assert.equal(result.providerMessageId,INCOMING);
          assert.equal(result.checkedInTransaction,true);

          assert.equal(
            h.callbackEvidence.commitConfirmed,false
          );

          assert.equal(result.commitConfirmed,true);

          for(const key of [
            ...Object.keys(DENIED),
            "providerContentAuthorized",
            "persistenceAuthorized",
            "automaticRetryAllowed"
          ]) assert.equal(result[key],false);

          assert.equal(h.queries.length,1);
        }
      );
    }
  }
}

test("canonical numeric database strings accepted",async()=>{
  const h=harness({
    evidence:{
      ownershipExists:"0",
      campaignExists:"1",
      historicalLegacyExists:"0"
    }
  });

  assert.equal(
    (await h.run()).disposition,
    "excluded_existing_evidence"
  );
});

test("exact evidence identities are parameterized",async()=>{
  const h=harness();
  await h.run();

  const query=h.queries[0];

  assert.deepEqual(query.values,[
    MAILBOX_KEY,INCOMING,
    AGENT,INCOMING,
    RECORD_ID,
    RECORD_ID,
    MAILBOX_KEY,INCOMING,
    AGENT,INCOMING,
    INCOMING
  ]);

  assert.match(query.text,/FROM skipper_incoming_message_ownership/);

  assert.match(
    query.text,
    /FROM skipper_campaign_incoming_correspondence/
  );

  assert.match(
    query.text,
    /FROM skipper_incoming_correspondence/
  );

  assert.match(
    query.text,
    /BINARY gmailMessageId\s*=\s*BINARY/
  );

  assert.doesNotMatch(
    query.text,
    /contentEncrypted|bodyEncrypted|INSERT|UPDATE|DELETE/
  );
});

for(const flag of FLAGS) {
  test("disabled interlock: "+flag,async()=>{
    const h=harness();
    delete h.env[flag];

    assert.equal(await h.run(),null);
    assert.deepEqual(h.events,[]);
  });
}

test("registration disabled",async()=>{
  const h=harness();
  h.disableRegistration();

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,[]);
});

test("missing administrator",async()=>{
  const h=harness();
  delete h.env.ADMIN_USERNAME;

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,[]);
});

test("pre-cancellation prevents database access",async()=>{
  const h=harness();
  h.controller.abort();

  await assert.rejects(h.run());
  assert.deepEqual(h.events,[]);
});

const inputs=[
  ["missing selection",{run:{selection:null}}],
  ["unconfirmed selection",{selection:{commitConfirmed:false}}],
  ["selection transmission",{selection:{transmissionAuthorized:true}}],
  ["disabled page",{page:{status:"disabled"}}],
  ["incorrect scope",{scope:{stage:"incoming_replies"}}],
  ["unverified scope",{scope:{scopeVerified:false}}],
  ["unlocked scheduler",{scope:{schedulerLockedInTransaction:false}}],
  ["invalid expiry",{scope:{expiresAt:0}}],
  ["expired scope",{scope:{
    authorizedAfter:NOW/1000-120,
    expiresAt:NOW/1000-1
  }}],
  ["missing discovery",{run:{discovery:null}}],
  ["discovery campaign conflict",{discovery:{campaignRequestId:GEN}}],
  ["discovery generation conflict",{discovery:{authorityGeneration:REQUEST}}],
  ["discovery reservation conflict",{discovery:{reservationId:OTHER}}],
  ["unconfirmed provider evidence",{discovery:{providerMetadataRetrieved:false}}],
  ["unconfirmed revalidation",{discovery:{persistedRevalidationConfirmed:false}}],
  ["content authority",{discovery:{contentReadAuthorized:true}}],
  ["original message unverified",{metadata:{originalMessageVerified:false}}],
  ["metadata transmission authority",{metadata:{transmissionAuthorized:true}}],
  ["missing candidate",{candidate:{messageId:"other101"}}],
  ["duplicate candidates",{duplicate:true}],
  ["mutable candidate",{mutableCandidate:true}],
  ["mutable candidate list",{mutableArray:true}],
  ["wrong candidate thread",{candidate:{threadId:"other-thread"}}],
  ["future candidate",{candidate:{internalDateMs:NOW+1000}}],
  ["invalid timestamp",{candidate:{internalDateMs:"123"}}],
  ["outgoing candidate",{candidate:{labels:freeze(["SENT"])}}],
  ["draft candidate",{candidate:{labels:freeze(["DRAFT"])}}],
  ["spam candidate",{candidate:{labels:freeze(["SPAM"])}}],
  ["trashed candidate",{candidate:{labels:freeze(["TRASH"])}}],
  ["duplicate labels",{candidate:{labels:freeze(["INBOX","INBOX"])}}],
  ["mutable labels",{candidate:{labels:["INBOX"]}}],
  ["invalid reservation",{run:{reservationId:"invalid"}}],
  ["original outbound",{run:{candidate:ORIGINAL}}],
  ["invalid candidate",{run:{candidate:"invalid\n"}}]
];

for(const [name,options] of inputs) {
  test("preflight rejection: "+name,async()=>{
    const h=harness(options);

    assert.equal(await h.run(),null);
    assert.deepEqual(h.events,[]);
  });
}

for(const [part,field,value] of [
  ["auth","persistedAuthorizationConfirmed",false],
  ["auth","conversationLockedInTransaction",false],
  ["auth","schedulerLockedInTransaction",false],
  ["auth","persistenceAuthorized",true],
  ["auth","commitConfirmed",true],
  ["auth","mailboxReadAuthorized",true],
  ["auth","replyAuthorized",true],
  ["auth","campaignRunId",GEN],
  ["lockedScope","campaignRunId",GEN],
  ["lockedScope","campaignRequestId",GEN],
  ["lockedScope","authorityGeneration",REQUEST],
  ["lockedScope","authorizedBy",18],
  ["lockedScope","expiresAt",NOW/1000+7200],
  ["thread","reservationId",OTHER],
  ["thread","providerThreadId","other-thread"],
  ["thread","providerMessageId","other-message"],
  ["thread","providerAcceptedAtMs",NOW-500]
]) {
  test("locked evidence conflict: "+part+"."+field,async()=>{
    const h=harness({
      [part]:{[field]:value}
    });

    await assert.rejects(h.run(),REJECTED);

    assert.ok(!h.events.includes("query"));
    assert.ok(!h.events.includes("commit"));
  });
}

for(const field of Object.keys(CLEAR)) {
  for(const value of [
    undefined,null,true,false,2,-1,"00","01","true",1.5
  ]) {
    test("malformed evidence: "+field+"="+String(value),async()=>{
      const h=harness({
        evidence:{[field]:value}
      });

      await assert.rejects(h.run(),REJECTED);

      assert.deepEqual(h.events,[
        "open","begin","authorization","query","rollback"
      ]);
    });
  }
}

for(const rows of [
  [],
  [CLEAR,CLEAR],
  null,
  undefined,
  [{}],
  [null],
  "invalid"
]) {
  test("ambiguous evidence rows: "+String(rows),async()=>{
    const h=harness({rows});

    await assert.rejects(h.run(),REJECTED);
    assert.ok(!h.events.includes("commit"));
  });
}

test("accessor evidence rejected without evaluation",async()=>{
  let invoked=false;

  const row={...CLEAR};

  Object.defineProperty(row,"ownershipExists",{
    enumerable:true,
    get(){
      invoked=true;
      throw Error("ACCESSOR_EXECUTED");
    }
  });

  const h=harness({rows:[row]});

  await assert.rejects(h.run(),REJECTED);
  assert.equal(invoked,false);
});

test("substituted transaction return remains unconfirmed",async()=>{
  const h=harness({replaceCommit:true});

  await assert.rejects(h.run(),REJECTED);
  assert.equal(h.callbackEvidence.commitConfirmed,false);
});

for(const event of ["authorization","query","commit"]) {
  test("database failure: "+event,async()=>{
    const h=harness({failAt:event});

    await assert.rejects(h.run(),REJECTED);

    assert.equal(
      h.events.filter(e=>e==="open").length,1
    );
  });

  test("cancellation: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.controller.abort();
      }
    });

    await assert.rejects(h.run(),REJECTED);

    if(event!=="commit")
      assert.ok(!h.events.includes("commit"));
  });

  test("configuration drift: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.config.agentId="other-agent";
      }
    });

    await assert.rejects(h.run(),REJECTED);
  });

  test("scope expiration: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.clock.now=s.scope.expiresAt*1000;
      }
    });

    await assert.rejects(h.run(),REJECTED);
  });

  for(const flag of FLAGS) {
    test("flag drift: "+event+" "+flag,async()=>{
      const h=harness({
        onEvent(e,s){
          if(e===event)s.env[flag]="false";
        }
      });

      await assert.rejects(h.run(),REJECTED);
    });
  }
}

test("candidate gate has no provider or mutation capability",()=>{
  const source=fs.readFileSync(SOURCE,"utf8");

  assert.doesNotMatch(
    source,
    /fetch\s*\(|acquireSkipperIncomingMessageOwnership|contentEncrypted|bodyEncrypted/
  );

  assert.doesNotMatch(
    source,
    /^\s*(INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP|TRUNCATE)\s/gm
  );

  assert.equal(
    [...source.matchAll(/await transaction.execute\(sql/g)].length,
    1
  );
});
