"use strict";

const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const ts=require("typescript");

const SOURCE=
  "src/lib/executive-agent/skipper-campaign-incoming-scan-checkpoint-policy.ts";

const SCHEMA=
  "scripts/sql/skipper-campaign-incoming-scan-checkpoint-staged.sql";

const code=ts.transpileModule(
  fs.readFileSync(SOURCE,"utf8"),
  {
    compilerOptions:{
      target:ts.ScriptTarget.ES2022,
      module:ts.ModuleKind.CommonJS
    }
  }
).outputText;

const moduleFixture={exports:{}};

vm.runInNewContext(code,{
  module:moduleFixture,
  exports:moduleFixture.exports,

  require(name){
    assert.equal(name,"server-only");
    return {};
  }
},{filename:SOURCE});

const {
  normalizeSkipperCampaignIncomingScanCheckpoint:normalize,
  deriveSkipperCampaignIncomingScanContinuation:derive
}=moduleFixture.exports;

const REQUEST="11111111-1111-4111-8111-111111111111";
const GEN="22222222-2222-4222-8222-222222222222";
const SCAN="33333333-3333-4333-8333-333333333333";
const RUN="44444444-4444-4444-8444-444444444444";
const NEXT_RUN="55555555-5555-4555-8555-555555555555";

const A="skipper-"+"a".repeat(64);
const B="skipper-"+"b".repeat(64);
const C="skipper-"+"c".repeat(64);

const NOW_US=1800000000000000;

function row(overrides={}) {
  return {
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    scanId:SCAN,
    mailboxKey:"a".repeat(64),
    agentId:"isolated-agent",
    authorizedBy:17,
    scanState:"running",
    checkpointVersion:1,
    lastRunId:RUN,
    activeRunId:RUN,
    conversationAfterReservationId:null,
    continuationReservationId:null,
    continuationThreadId:null,
    afterProviderMessageId:null,
    afterInternalDateMs:null,
    attemptReservationId:null,
    attemptThreadId:null,
    completedThreadCount:0,
    examinedCount:0,
    excludedCount:0,
    contentNotConfirmedCount:0,
    persistedCount:0,
    outcomeCode:null,
    scanStartedAtUs:NOW_US-1000,
    scanCompletedAtUs:null,
    updatedAtUs:NOW_US,
    ...overrides
  };
}

function partial(overrides={}) {
  return row({
    conversationAfterReservationId:A,
    continuationReservationId:B,
    continuationThreadId:"thread101",
    afterProviderMessageId:"incoming105",
    afterInternalDateMs:1800000000000,
    completedThreadCount:1,
    examinedCount:5,
    excludedCount:4,
    persistedCount:1,
    ...overrides
  });
}

function ready(overrides={}) {
  return partial({
    scanState:"ready",
    activeRunId:null,
    outcomeCode:"SCAN_BOUNDED",
    ...overrides
  });
}

function complete(overrides={}) {
  return row({
    scanState:"complete",
    activeRunId:null,
    outcomeCode:"SCAN_COMPLETED",
    scanCompletedAtUs:NOW_US,
    ...overrides
  });
}

function review(overrides={}) {
  return row({
    scanState:"review",
    outcomeCode:"SCAN_REVIEW_REQUIRED",
    examinedCount:1,
    contentNotConfirmedCount:1,
    ...overrides
  });
}

for(const [name,make] of [
  ["initial running checkpoint",row],
  ["partial running checkpoint",partial],
  ["resumable checkpoint",ready],
  ["completed checkpoint",complete],
  ["review checkpoint",review]
]) {
  test("valid "+name,()=>{
    const source=make();
    const result=normalize(source);

    assert.ok(result);
    assert.ok(Object.isFrozen(result));
    assert.deepEqual({...result},source);
  });
}

test("canonical numeric database strings are normalized",()=>{
  const numbersAsStrings=Object.fromEntries(
    Object.entries(partial()).map(([k,v])=>[
      k,typeof v==="number"?String(v):v
    ])
  );

  const result=normalize(numbersAsStrings);

  assert.ok(result);
  assert.deepEqual({...result},partial());
});

test("canonical completion timestamp string accepted",()=>{
  const result=normalize(complete({
    scanCompletedAtUs:String(NOW_US)
  }));

  assert.equal(result.scanCompletedAtUs,NOW_US);
});

test("normalization does not retain mutable input",()=>{
  const source=partial();
  const result=normalize(source);

  source.activeRunId=NEXT_RUN;
  source.afterProviderMessageId="substituted";

  assert.equal(result.activeRunId,RUN);
  assert.equal(result.afterProviderMessageId,"incoming105");
});

for(const key of Object.keys(row())) {
  test("missing checkpoint field: "+key,()=>{
    const input=row();
    delete input[key];

    assert.equal(normalize(input),null);
  });
}

for(const value of [
  null,undefined,[],42,true,false,"invalid",{}
]) {
  test("malformed checkpoint: "+String(value),()=>{
    assert.equal(normalize(value),null);
  });
}

test("extra checkpoint property rejected",()=>{
  assert.equal(
    normalize(row({ownershipVerified:true})),
    null
  );
});

test("symbol property rejected",()=>{
  const input=row();
  input[Symbol("unexpected")]=true;

  assert.equal(normalize(input),null);
});

test("hidden property rejected",()=>{
  const input=row();

  Object.defineProperty(input,"scanId",{
    enumerable:false
  });

  assert.equal(normalize(input),null);
});

test("accessor rejected without evaluation",()=>{
  const input=row();
  let invoked=false;

  Object.defineProperty(input,"campaignRequestId",{
    enumerable:true,
    get(){
      invoked=true;
      throw Error("ACCESSOR_EXECUTED");
    }
  });

  assert.equal(normalize(input),null);
  assert.equal(invoked,false);
});

const numericFields=[
  "authorizedBy",
  "checkpointVersion",
  "completedThreadCount",
  "examinedCount",
  "excludedCount",
  "contentNotConfirmedCount",
  "persistedCount",
  "scanStartedAtUs",
  "updatedAtUs",
  "afterInternalDateMs",
  "scanCompletedAtUs"
];

for(const field of numericFields) {
  for(const value of [
    true,false,null,undefined,-1,-0,1.5,
    "01"," 1","1e3","-0",NaN,Infinity,
    Number.MAX_SAFE_INTEGER+1
  ]) {
    test(
      "invalid numeric field "+field+"="+String(value),
      ()=>{
        const input=
          field==="scanCompletedAtUs"
            ? complete()
            : partial();

        input[field]=value;

        assert.equal(normalize(input),null);
      }
    );
  }
}

for(const [field,value] of [
  ["campaignRequestId","invalid"],
  ["authorityGeneration",REQUEST],
  ["scanId",GEN],
  ["lastRunId",SCAN],
  ["activeRunId",NEXT_RUN],
  ["mailboxKey","A".repeat(64)],
  ["agentId","agent with spaces"],
  ["authorizedBy",0],
  ["authorizedBy",2147483648],
  ["checkpointVersion",0],
  ["completedThreadCount",4294967296],
  ["examinedCount",4294967296],
  ["excludedCount",4294967296],
  ["persistedCount",4294967296],
  ["scanState","unknown"],
  ["outcomeCode","INVALID_RUNNING_OUTCOME"],
  ["activeRunId",null],
  ["scanCompletedAtUs",NOW_US],
  ["updatedAtUs",NOW_US-2000],
  ["conversationAfterReservationId","invalid"],
  ["continuationThreadId","thread101"],
  ["attemptReservationId",A],
  ["attemptThreadId","thread101"]
]) {
  test("checkpoint conflict: "+field+"="+String(value),()=>{
    assert.equal(normalize(row({[field]:value})),null);
  });
}

for(const [name,make] of [
  ["ready with unresolved work",()=>ready({
    examinedCount:6,
    contentNotConfirmedCount:1
  })],
  ["ready with active run",()=>ready({
    activeRunId:RUN
  })],
  ["ready with attempt marker",()=>ready({
    attemptReservationId:B,
    attemptThreadId:"thread101"
  })],
  ["review without retained run",()=>review({
    activeRunId:null
  })],
  ["review without outcome",()=>review({
    outcomeCode:null
  })],
  ["completion before scan start",()=>complete({
    scanCompletedAtUs:NOW_US-2000
  })],
  ["completion after update",()=>complete({
    scanCompletedAtUs:NOW_US+1
  })],
  ["completion with unconfirmed content",()=>complete({
    examinedCount:1,
    contentNotConfirmedCount:1
  })],
  ["completion with continuation",()=>complete({
    continuationReservationId:B,
    continuationThreadId:"thread101",
    afterProviderMessageId:"incoming105",
    afterInternalDateMs:1800000000000
  })],
  ["incomplete candidate anchor",()=>partial({
    afterProviderMessageId:null
  })],
  ["equal continuation reservation",()=>partial({
    conversationAfterReservationId:B
  })],
  ["backward continuation reservation",()=>partial({
    conversationAfterReservationId:C
  })],
  ["attempt behind completed conversation",()=>partial({
    attemptReservationId:A,
    attemptThreadId:"thread101"
  })],
  ["attempt reservation conflicts with continuation",()=>partial({
    attemptReservationId:C,
    attemptThreadId:"thread101"
  })],
  ["attempt thread conflicts with continuation",()=>partial({
    attemptReservationId:B,
    attemptThreadId:"other-thread"
  })],
  ["inconsistent processing counts",()=>partial({
    examinedCount:6
  })]
]) {
  test("state invariant: "+name,()=>{
    assert.equal(normalize(make()),null);
  });
}

test("matching recorded attempt is valid but cannot be resumed",()=>{
  const input=partial({
    attemptReservationId:B,
    attemptThreadId:"thread101"
  });

  assert.ok(normalize(input));
  assert.equal(derive(input,RUN),null);
});

test("initial run reconstructs empty continuation",()=>{
  const result=derive(row(),RUN);

  assert.ok(result);
  assert.ok(Object.isFrozen(result));
  assert.equal(result.scanId,SCAN);
  assert.equal(result.checkpointVersion,1);
  assert.equal(result.campaignRunId,RUN);
  assert.equal(result.conversationCursor,null);
  assert.equal(result.candidateCursor,null);
  assert.equal(result.continuationOnly,true);

  for(const field of [
    "commitConfirmed",
    "mailboxReadAuthorized",
    "persistenceAuthorized",
    "replyAuthorized",
    "notificationAuthorized",
    "transmissionAuthorized",
    "ownershipReleaseAllowed",
    "automaticRetryAllowed"
  ])assert.equal(result[field],false);
});

test("partial checkpoint reconstructs both exact cursors",()=>{
  const result=derive(partial(),RUN);

  assert.ok(result);
  assert.ok(Object.isFrozen(result.conversationCursor));
  assert.ok(Object.isFrozen(result.candidateCursor));

  assert.deepEqual({...result.conversationCursor},{
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    afterReservationId:A
  });

  assert.deepEqual({...result.candidateCursor},{
    campaignRunId:RUN,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    reservationId:B,
    providerThreadId:"thread101",
    afterProviderMessageId:"incoming105",
    afterInternalDateMs:1800000000000
  });
});

test("newly claimed run rebinds cursor to new run only",()=>{
  const input=partial({
    checkpointVersion:5,
    lastRunId:NEXT_RUN,
    activeRunId:NEXT_RUN
  });

  const result=derive(input,NEXT_RUN);

  assert.ok(result);
  assert.equal(result.campaignRunId,NEXT_RUN);
  assert.equal(result.checkpointVersion,5);
  assert.equal(result.candidateCursor.campaignRunId,NEXT_RUN);
  assert.equal(result.scanId,SCAN);

  assert.equal(derive(input,RUN),null);
});

for(const [name,input,runId] of [
  ["ready without new ownership",ready(),RUN],
  ["completed scan",complete(),RUN],
  ["review scan",review(),RUN],
  ["stale run",row(),NEXT_RUN],
  ["invalid requested run",row(),"invalid"],
  ["unconfirmed content",row({
    examinedCount:1,
    contentNotConfirmedCount:1
  }),RUN],
  ["unresolved attempt",row({
    attemptReservationId:B,
    attemptThreadId:"thread101"
  }),RUN]
]) {
  test("continuation prohibited: "+name,()=>{
    assert.equal(derive(input,runId),null);
  });
}

test("staged schema contains required scope and ownership constraints",()=>{
  const schema=fs.readFileSync(SCHEMA,"utf8");

  assert.match(schema,/CREATE TABLE skipper_campaign_incoming_scan_checkpoints/);

  assert.match(
    schema,
    /PRIMARY KEY\s*\(\s*campaignRequestId,\s*authorityGeneration/
  );

  assert.match(
    schema,
    /UNIQUE KEY uq_skipper_campaign_scan_active_run\s*\(\s*activeRunId/
  );

  assert.match(
    schema,
    /activeRunId = lastRunId/
  );

  assert.match(
    schema,
    /conversationAfterReservationId\s*<\s*continuationReservationId/
  );

  assert.match(
    schema,
    /conversationAfterReservationId\s*<\s*attemptReservationId/
  );

  assert.match(
    schema,
    /attemptReservationId = continuationReservationId/
  );

  assert.match(schema,/contentNotConfirmedCount = 0/);

  assert.doesNotMatch(
    schema,
    /^\s*(DROP|ALTER|DELETE|UPDATE|INSERT|TRUNCATE|REPLACE)\s/gm
  );
});

test("checkpoint policy cannot perform execution operations",()=>{
  const source=fs.readFileSync(SOURCE,"utf8");

  assert.doesNotMatch(
    source,
    /fetch\(|\.execute\(|\.transaction\(|withSkipper.*Db|process\.env/
  );
});
