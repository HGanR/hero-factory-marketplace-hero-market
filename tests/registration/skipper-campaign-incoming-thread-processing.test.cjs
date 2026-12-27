"use strict";

const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const crypto=require("node:crypto");
const ts=require("typescript");

const SOURCE=
  "src/lib/executive-agent/skipper-campaign-incoming-thread-processing.ts";

const code=ts.transpileModule(
  fs.readFileSync(SOURCE,"utf8"),
  {
    compilerOptions:{
      target:ts.ScriptTarget.ES2022,
      module:ts.ModuleKind.CommonJS
    }
  }
).outputText;

const FLAGS=[
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_COORDINATION_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_DISCOVERY_ENABLED",
  "SKIPPER_CAMPAIGN_INCOMING_THREAD_PROCESSING_ENABLED"
];

const DENIED=Object.freeze({
  replyAuthorized:false,
  notificationAuthorized:false,
  transmissionAuthorized:false,
  ownershipReleaseAllowed:false
});

const REQUEST="11111111-1111-4111-8111-111111111111";
const GEN="22222222-2222-4222-8222-222222222222";
const RUN="33333333-3333-4333-8333-333333333333";

const RES="skipper-"+"a".repeat(64);
const OTHER="skipper-"+"b".repeat(64);

const MAILBOX="skipper@example.test";
const THREAD="thread101";
const ORIGINAL="original101";
const NOW=1800000000000;

const freeze=Object.freeze;

const hash=value=>crypto.createHash("sha256")
  .update(value,"utf8").digest("hex");

const derive=(mailboxKey,messageId)=>
  hash(JSON.stringify([
    "skipper-campaign-incoming-v1",
    mailboxKey,messageId
  ]));

const messageId=index=>
  "incoming"+String(index).padStart(3,"0");

function continuation(index,overrides={}) {
  return freeze({
    campaignRunId:RUN,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    reservationId:RES,
    providerThreadId:THREAD,
    afterProviderMessageId:messageId(index),
    afterInternalDateMs:NOW-20000+index*10,
    ...overrides
  });
}

const REJECTED=
  /CAMPAIGN_INCOMING_THREAD_PROCESSING_UNCONFIRMED/;

function harness(options={}) {
  const env=Object.fromEntries(
    FLAGS.map(flag=>[flag,"true"])
  );

  env.ADMIN_USERNAME="executive-test";

  const config={
    clientId:"synthetic-client",
    clientSecret:"synthetic-secret",
    agentId:"isolated-agent",
    mailbox:MAILBOX,
    redirectUri:"https://example.test",
    scopes:["readonly"]
  };

  const controller=new AbortController();
  const clock={now:NOW};
  const events=[];

  let registration=true;
  let dependencySignal;
  let possibleCommits=0;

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
    threads:freeze(
      options.duplicateThreads ? [thread,thread] : [thread]
    ),
    nextCursor:null,
    mailboxReadAuthorized:false,
    ...DENIED,
    ...options.page
  });

  const selection=freeze({
    campaignRunId:RUN,
    page,
    selectionOnly:true,
    commitConfirmed:true,
    mailboxReadAuthorized:false,
    ...DENIED,
    ...options.selection
  });

  const candidates=options.candidates ??
    Array.from(
      {length:options.count ?? 7},
      (_,index)=>{
        const candidate={
          messageId:messageId(index+1),
          threadId:THREAD,
          internalDateMs:NOW-20000+(index+1)*10,
          labels:freeze(["INBOX"]),
          ...options.candidate
        };

        return options.mutableCandidate
          ? candidate : freeze(candidate);
      }
    );

  if(options.duplicate && candidates.length>1)
    candidates[1]=candidates[0];

  if(options.reverse)candidates.reverse();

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
    providerMetadataRetrieved:true,
    persistedRevalidationConfirmed:true,
    metadataOnly:true,
    senderIdentityVerified:false,
    contentReadAuthorized:false,
    ...DENIED,
    ...options.discovery
  });

  const conversationCursor=
    options.conversationCursor ?? null;

  const state={
    events,env,config,controller,clock,
    selection,scope,discovery,candidates,
    disableRegistration(){registration=false;},
    get possibleCommits(){return possibleCommits;}
  };

  function hit(event,id) {
    events.push(id?event+":"+id:event);
    options.onEvent?.(event,state,id);

    if(options.failAt===event)
      throw Error("private operation error");
  }

  const deps={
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

    "./skipper-campaign-thread-gateway":{
      async retrieveSkipperCampaignThreadMetadata(
        s,r,c,signal
      ) {
        assert.equal(s,selection);
        assert.equal(r,RES);
        assert.equal(c,conversationCursor);
        assert.ok(signal);

        dependencySignal=signal;
        hit("discovery");

        return options.nullDiscovery ? null : discovery;
      }
    },

    "./skipper-campaign-incoming-candidate-exclusion":{
      async inspectSkipperCampaignIncomingCandidate(
        s,r,id,d,c,signal
      ) {
        assert.equal(s,selection);
        assert.equal(r,RES);
        assert.equal(d,discovery);
        assert.equal(c,conversationCursor);
        assert.equal(signal,dependencySignal);

        hit("inspect",id);

        if(options.nullEvidence)return null;

        const excluded=
          options.excludeAll ||
          options.exclude?.includes(id);

        return freeze({
          campaignRunId:RUN,
          campaignRequestId:REQUEST,
          authorityGeneration:GEN,
          reservationId:RES,
          providerMessageId:id,
          disposition:excluded
            ? "excluded_existing_evidence"
            : "no_existing_evidence",
          checkedInTransaction:true,
          commitConfirmed:true,
          providerContentAuthorized:false,
          persistenceAuthorized:false,
          automaticRetryAllowed:false,
          ...DENIED,
          ...options.evidence
        });
      }
    },

    "./skipper-campaign-incoming-message-coordinator":{
      async coordinateSkipperCampaignIncomingMessage(
        s,r,id,c,signal
      ) {
        assert.equal(s,selection);
        assert.equal(r,RES);
        assert.equal(c,conversationCursor);
        assert.equal(signal,dependencySignal);

        const missing=
          options.nullContentAll ||
          options.nullContent?.includes(id);

        if(!missing)possibleCommits++;

        hit("coordinate",id);

        if(missing)return null;

        return freeze({
          id:derive(hash(MAILBOX),id),
          campaignRequestId:REQUEST,
          authorityGeneration:GEN,
          incomingRunId:RUN,
          memberId:42,
          providerMessageId:id,
          persistenceConfirmed:true,
          commitConfirmed:true,
          untrustedContent:true,
          automaticRetryAllowed:false,
          ...DENIED,
          ...options.result
        });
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
      return module.exports.processSkipperCampaignIncomingThread(
        Object.hasOwn(args,"selection")
          ? args.selection : selection,
        args.reservationId ?? RES,
        Object.hasOwn(args,"conversationCursor")
          ? args.conversationCursor : conversationCursor,
        Object.hasOwn(args,"candidateCursor")
          ? args.candidateCursor : options.cursor ?? null,
        controller.signal
      );
    }
  });
}

test("one confirmed write stops further processing",async()=>{
  const h=harness({
    result:{privateExtra:"private persistence detail"}
  });

  const r=await h.run();

  assert.deepEqual(h.events,[
    "discovery","inspect:incoming001","coordinate:incoming001"
  ]);

  assert.ok(Object.isFrozen(r));
  assert.equal(r.status,"bounded");
  assert.equal(r.discovered,7);
  assert.equal(r.examined,1);
  assert.equal(r.excluded,0);
  assert.equal(r.contentNotConfirmed,0);
  assert.equal(r.persisted,1);
  assert.equal(r.remaining,6);

  assert.equal(
    r.persistedRecordId,
    derive(hash(MAILBOX),"incoming001")
  );

  assert.equal(r.persistenceCommitConfirmed,true);
  assert.equal(r.discoveryConfirmed,true);
  assert.equal(r.nextCursor.afterProviderMessageId,"incoming001");
  assert.equal(r.nextCursor.afterInternalDateMs,NOW-19990);
  assert.ok(Object.isFrozen(r.nextCursor));

  for(const key of [
    ...Object.keys(DENIED),"automaticRetryAllowed"
  ])assert.equal(r[key],false);

  assert.ok(!JSON.stringify(r).includes("private persistence detail"));
  assert.equal(h.possibleCommits,1);
});

test("five excluded candidates reach bounded limit",async()=>{
  const h=harness({excludeAll:true});
  const r=await h.run();

  assert.equal(r.examined,5);
  assert.equal(r.excluded,5);
  assert.equal(r.persisted,0);
  assert.equal(r.remaining,2);
  assert.equal(r.status,"bounded");

  assert.equal(
    r.nextCursor.afterProviderMessageId,"incoming005"
  );

  assert.equal(
    h.events.filter(e=>e.startsWith("coordinate:")).length,
    0
  );
});

test("continuation resumes strictly after last examined candidate",async()=>{
  const first=harness({excludeAll:true});
  const a=await first.run();

  const second=harness({excludeAll:true});
  const b=await second.run({
    candidateCursor:a.nextCursor
  });

  assert.deepEqual(second.events,[
    "discovery","inspect:incoming006","inspect:incoming007"
  ]);

  assert.equal(b.examined,2);
  assert.equal(b.excluded,2);
  assert.equal(b.remaining,0);
  assert.equal(b.status,"complete");
  assert.equal(b.nextCursor,null);
});

test("excluded candidate does not prevent later eligible candidate",async()=>{
  const h=harness({
    exclude:["incoming001","incoming002"]
  });

  const r=await h.run();

  assert.equal(r.examined,3);
  assert.equal(r.excluded,2);
  assert.equal(r.persisted,1);
  assert.equal(r.remaining,4);
  assert.equal(r.nextCursor.afterProviderMessageId,"incoming003");
});

test("mixed excluded and unconfirmed candidates preserve accounting",async()=>{
  const h=harness({
    exclude:["incoming001"],
    nullContent:["incoming002"]
  });

  const r=await h.run();

  assert.equal(r.examined,3);
  assert.equal(r.excluded,1);
  assert.equal(r.contentNotConfirmed,1);
  assert.equal(r.persisted,1);
  assert.equal(r.remaining,4);
});

test("null content never counts as persistence",async()=>{
  const h=harness({nullContentAll:true});

  const r=await h.run();

  assert.equal(r.examined,5);
  assert.equal(r.contentNotConfirmed,5);
  assert.equal(r.persisted,0);
  assert.equal(r.persistenceCommitConfirmed,false);
  assert.equal(r.persistedRecordId,null);
  assert.equal(r.remaining,2);
  assert.equal(h.possibleCommits,0);
});

test("scan exhaustion does not imply successful persistence",async()=>{
  const h=harness({
    count:2,
    nullContentAll:true
  });

  const r=await h.run();

  assert.equal(r.status,"complete");
  assert.equal(r.contentNotConfirmed,2);
  assert.equal(r.persisted,0);
  assert.equal(r.persistenceCommitConfirmed,false);
});

test("empty thread completes without persistence attempt",async()=>{
  const h=harness({count:0});
  const r=await h.run();

  assert.deepEqual(h.events,["discovery"]);
  assert.equal(r.status,"complete");
  assert.equal(r.examined,0);
  assert.equal(r.remaining,0);
  assert.equal(r.nextCursor,null);
});

test("single eligible message completes conversation scan",async()=>{
  const h=harness({count:1});
  const r=await h.run();

  assert.equal(r.status,"complete");
  assert.equal(r.persisted,1);
  assert.equal(r.remaining,0);
  assert.equal(r.nextCursor,null);
});

test("cursor on final message yields zero additional work",async()=>{
  const h=harness({cursor:continuation(7)});
  const r=await h.run();

  assert.deepEqual(h.events,["discovery"]);
  assert.equal(r.status,"complete");
  assert.equal(r.examined,0);
  assert.equal(r.remaining,0);
});

test("valid conversation pagination cursor preserved",async()=>{
  const h=harness({
    conversationCursor:freeze({
      campaignRequestId:REQUEST,
      authorityGeneration:GEN,
      afterReservationId:OTHER
    })
  });

  assert.equal((await h.run()).persisted,1);
});

for(const flag of FLAGS) {
  test("disabled interlock: "+flag,async()=>{
    const h=harness();
    delete h.env[flag];

    assert.equal(await h.run(),null);
    assert.deepEqual(h.events,[]);
  });
}

test("disabled registration prevents discovery",async()=>{
  const h=harness();
  h.disableRegistration();

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,[]);
});

test("missing administrator prevents discovery",async()=>{
  const h=harness();
  delete h.env.ADMIN_USERNAME;

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,[]);
});

test("pre-cancellation prevents discovery",async()=>{
  const h=harness();
  h.controller.abort();

  await assert.rejects(h.run());
  assert.deepEqual(h.events,[]);
});

const preflight=[
  ["missing selection",{run:{selection:null}}],
  ["selection unconfirmed",{selection:{commitConfirmed:false}}],
  ["selection reply authority",{selection:{replyAuthorized:true}}],
  ["disabled page",{page:{status:"disabled"}}],
  ["incorrect stage",{scope:{stage:"incoming_replies"}}],
  ["unverified scope",{scope:{scopeVerified:false}}],
  ["unlocked scheduler",{scope:{schedulerLockedInTransaction:false}}],
  ["scope read authority",{scope:{incomingReadAuthorized:true}}],
  ["expired scope",{scope:{
    authorizedAfter:NOW/1000-120,
    expiresAt:NOW/1000-1
  }}],
  ["future scope",{scope:{
    authorizedAfter:NOW/1000+60,
    expiresAt:NOW/1000+3600
  }}],
  ["duplicate threads",{duplicateThreads:true}],
  ["missing reservation",{thread:{reservationId:OTHER}}],
  ["campaign conflict",{thread:{campaignRequestId:GEN}}],
  ["generation conflict",{thread:{authorityGeneration:REQUEST}}],
  ["invalid member",{thread:{memberId:0}}],
  ["administrator conflict",{thread:{authorizedBy:18}}],
  ["invalid reservation",{run:{reservationId:"invalid"}}],
  ["cursor run mismatch",{cursor:continuation(1,{
    campaignRunId:GEN
  })}],
  ["cursor generation mismatch",{cursor:continuation(1,{
    authorityGeneration:REQUEST
  })}],
  ["cursor thread mismatch",{cursor:continuation(1,{
    providerThreadId:"other-thread"
  })}],
  ["cursor reservation mismatch",{cursor:continuation(1,{
    reservationId:OTHER
  })}],
  ["mutable cursor",{cursor:{...continuation(1)}}]
];

for(const [name,options] of preflight) {
  test("preflight rejection: "+name,async()=>{
    const h=harness(options);

    assert.equal(await h.run(),null);
    assert.deepEqual(h.events,[]);
  });
}

test("missing discovery confirmation returns no processing receipt",async()=>{
  const h=harness({nullDiscovery:true});

  assert.equal(await h.run(),null);
  assert.deepEqual(h.events,["discovery"]);
});

const discoveryConflicts=[
  ["discovery","campaignRunId",GEN],
  ["discovery","campaignRequestId",GEN],
  ["discovery","authorityGeneration",REQUEST],
  ["discovery","reservationId",OTHER],
  ["discovery","providerMetadataRetrieved",false],
  ["discovery","persistedRevalidationConfirmed",false],
  ["discovery","metadataOnly",false],
  ["discovery","contentReadAuthorized",true],
  ["discovery","replyAuthorized",true],
  ["metadata","providerThreadId","other-thread"],
  ["metadata","originalProviderMessageId","other-message"],
  ["metadata","originalMessageVerified",false],
  ["metadata","senderIdentityVerified",true],
  ["metadata","transmissionAuthorized",true],
  ["candidate","messageId",ORIGINAL],
  ["candidate","threadId","other-thread"],
  ["candidate","internalDateMs",NOW+1000],
  ["candidate","internalDateMs",NOW-30000],
  ["candidate","labels",["INBOX"]]
];

for(const [part,field,value] of discoveryConflicts) {
  test("discovery conflict: "+part+"."+field,async()=>{
    const h=harness({[part]:{[field]:value}});

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,["discovery"]);
  });
}

for(const [name,options] of [
  ["duplicate candidates",{duplicate:true}],
  ["unordered candidates",{reverse:true}],
  ["mutable candidates",{mutableCandidate:true}],
  ["mutable candidate array",{mutableArray:true}],
  ["oversized thread",{count:251}],
  ["missing continuation anchor",{cursor:continuation(8)}],
  ["changed continuation timestamp",{cursor:continuation(1,{
    afterInternalDateMs:NOW-19000
  })}]
]) {
  test("reject "+name,async()=>{
    const h=harness(options);

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,["discovery"]);
  });
}

for(const [field,value] of [
  ["campaignRunId",GEN],
  ["campaignRequestId",GEN],
  ["authorityGeneration",REQUEST],
  ["reservationId",OTHER],
  ["providerMessageId","wrong-message"],
  ["checkedInTransaction",false],
  ["commitConfirmed",false],
  ["providerContentAuthorized",true],
  ["persistenceAuthorized",true],
  ["automaticRetryAllowed",true],
  ["replyAuthorized",true],
  ["notificationAuthorized",true],
  ["transmissionAuthorized",true],
  ["ownershipReleaseAllowed",true],
  ["disposition","unknown"]
]) {
  test("candidate evidence conflict: "+field,async()=>{
    const h=harness({
      evidence:{[field]:value}
    });

    await assert.rejects(h.run(),REJECTED);

    assert.deepEqual(h.events,[
      "discovery","inspect:incoming001"
    ]);
  });
}

test("null candidate evidence fails closed",async()=>{
  const h=harness({nullEvidence:true});

  await assert.rejects(h.run(),REJECTED);

  assert.deepEqual(h.events,[
    "discovery","inspect:incoming001"
  ]);
});

for(const [field,value] of [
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
]) {
  test("persistence confirmation conflict: "+field,async()=>{
    const h=harness({
      result:{[field]:value}
    });

    await assert.rejects(h.run(),REJECTED);

    assert.deepEqual(h.events,[
      "discovery","inspect:incoming001","coordinate:incoming001"
    ]);

    assert.equal(h.possibleCommits,1);
  });
}

for(const event of ["discovery","inspect","coordinate"]) {
  function expectedEvents() {
    return event==="discovery"
      ? ["discovery"]
      : event==="inspect"
        ? ["discovery","inspect:incoming001"]
        : [
            "discovery",
            "inspect:incoming001",
            "coordinate:incoming001"
          ];
  }

  test("dependency failure stops without retry: "+event,async()=>{
    const h=harness({failAt:event});

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,expectedEvents());
  });

  test("cancellation stops processing: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.controller.abort();
      }
    });

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,expectedEvents());
  });

  test("configuration drift stops processing: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.config.agentId="another-agent";
      }
    });

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,expectedEvents());
  });

  test("administrator drift: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.env.ADMIN_USERNAME="another-admin";
      }
    });

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,expectedEvents());
  });

  test("authority expires: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.clock.now=s.scope.expiresAt*1000;
      }
    });

    await assert.rejects(h.run(),REJECTED);
    assert.deepEqual(h.events,expectedEvents());
  });

  for(const flag of FLAGS) {
    test("interlock drift: "+event+" "+flag,async()=>{
      const h=harness({
        onEvent(e,s){
          if(e===event)s.env[flag]="false";
        }
      });

      await assert.rejects(h.run(),REJECTED);
      assert.deepEqual(h.events,expectedEvents());
    });
  }
}

test("thread processing cannot bypass guarded components",()=>{
  const source=fs.readFileSync(SOURCE,"utf8");

  assert.doesNotMatch(
    source,
    /fetch\s*\(|\.execute\s*\(|\.transaction\s*\(/
  );

  assert.doesNotMatch(
    source,
    /retrieveSkipperCampaignMessageHeaders|retrieveSkipperCampaignMessageContent|persistSkipperCampaignIncoming\(/
  );

  assert.match(
    source,
    /MAX_EXAMINED_PER_INVOCATION = 5/
  );

  assert.match(source,/persisted === 0/);
});
