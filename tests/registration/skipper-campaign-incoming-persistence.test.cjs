"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");
const ts = require("typescript");

const source = "src/lib/executive-agent/skipper-campaign-incoming-persistence.ts";
const code = ts.transpileModule(fs.readFileSync(source, "utf8"), {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS
  }
}).outputText;

const flags = [
  "SKIPPER_CAMPAIGN_PROVIDER_EXECUTION_ENABLED",
  "SKIPPER_CORRESPONDENCE_SYNC_ENABLED",
  "SKIPPER_CAMPAIGN_THREAD_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_HEADER_GATEWAY_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_CONTENT_GATEWAY_ENABLED",
  "SKIPPER_INCOMING_MESSAGE_OWNERSHIP_ENABLED",
  "SKIPPER_CAMPAIGN_MESSAGE_PERSISTENCE_ENABLED"
];

const denied = Object.freeze({
  replyAuthorized:false,
  notificationAuthorized:false,
  transmissionAuthorized:false,
  ownershipReleaseAllowed:false
});

const fields = [
  "id","mailboxKey","agentId","campaignRequestId",
  "authorityGeneration","incomingRunId",
  "outboundReservationId","registrationAttemptId",
  "authorizedBy","memberId","providerMessageId",
  "providerThreadId","originalProviderMessageId",
  "receivedAtMs","providerAcceptedAtMs","contentEncrypted"
];

const staticFields = {
  encryptionBindingVersion:1,
  contentVersion:1,
  senderAddressMatched:1,
  cryptographicAuthenticationVerified:0,
  untrustedContent:1
};

const allFields = [
  ...fields,...Object.keys(staticFields)
];

const REQUEST = "11111111-1111-4111-8111-111111111111";
const GEN = "22222222-2222-4222-8222-222222222222";
const RUN = "33333333-3333-4333-8333-333333333333";
const ATTEMPT = "44444444-4444-4444-8444-444444444444";
const RESERVATION = "skipper-"+"a".repeat(64);
const MAILBOX = "skipper@example.test";
const CIPHER = "v1."+"a".repeat(16)+"."+"b".repeat(22)+".Y2lwaGVy";

const freeze = Object.freeze;
const hash = s => crypto.createHash("sha256")
  .update(s,"utf8").digest("hex");

const derive = (m,p) => hash(JSON.stringify([
  "skipper-campaign-incoming-v1",m,p
]));

function harness(options = {}) {
  const now = Math.floor(Date.now()/1000)*1000;
  const env = Object.fromEntries(flags.map(f=>[f,"true"]));

  env.ADMIN_USERNAME = "executive-test";
  env.DATABASE_URL = "synthetic-validation-database";
  if(options.notifyEnabled)env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED="true";

  const config = {
    clientId:"synthetic-client",
    clientSecret:"synthetic-secret",
    mailbox:MAILBOX,
    agentId:"isolated-agent",
    redirectUri:"https://example.test",
    scopes:["readonly"]
  };

  const controller = new AbortController();
  const events = [];
  const queries = [];
  const selection = freeze({selectionOnly:true});
  const cursor = freeze({fixture:true});

  const scope = freeze({
    stage:"incoming_sync",
    notificationsEnabled:false,
    campaignRunId:RUN,
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    authorizedBy:17,
    authorizedAfter:now/1000-60,
    expiresAt:now/1000+3600,
    ...options.scope
  });

  const thread = freeze({
    campaignRequestId:REQUEST,
    authorityGeneration:GEN,
    authorizedBy:17,
    memberId:42,
    reservationId:RESERVATION,
    registrationAttemptId:ATTEMPT,
    recipientEmail:"member@example.test",
    providerMessageId:"original101",
    providerThreadId:"thread101",
    providerAcceptedAtMs:now-30000,
    ...options.thread
  });

  const authorization = freeze({
    scope,thread,campaignRunId:RUN,
    persistedAuthorizationConfirmed:true,
    conversationLockedInTransaction:true,
    schedulerLockedInTransaction:true,
    persistenceAuthorized:false,
    commitConfirmed:false,
    mailboxReadAuthorized:false,
    ...denied,...options.auth
  });

  const receipt = freeze({
    identity:freeze({
      providerMessageId:"incoming101",
      internalDateMs:now-1000
    }),
    subject:freeze({subject:"private subject fixture"}),
    body:freeze({bodyText:"private body fixture"})
  });

  let pending, committed, binding, pendingNotice, committedNotice;
  let registrationEnabled = true;

  const state = {
    env,config,controller,events,queries,receipt,
    disableRegistration(){registrationEnabled=false;},
    get committed(){return committed;},
    get committedNotice(){return committedNotice;},
    get binding(){return binding;}
  };

  function hit(name) {
    events.push(name);
    if(options.failAt===name)
      throw Error("private database error");
    options.onEvent?.(name,state);
  }

  const tx = {
    async execute(q) {
      queries.push(q);
      const values = q.values;

      if (/INSERT INTO\s+skipper_campaign_incoming_correspondence/.test(q.text)) {
        hit("insert");

        assert.equal(values.length,fields.length);

        pending = Object.assign(
          Object.fromEntries(fields.map((f,i)=>[f,values[i]])),
          staticFields
        );

        return [{
          affectedRows:Object.hasOwn(options,"affectedRows")
            ? options.affectedRows : 1
        }];
      }

      assert.match(q.text,/FROM skipper_campaign_incoming_correspondence/);
      assert.match(q.text,/LIMIT 2\s+FOR UPDATE/);
      assert.deepEqual(values,[pending.id]);

      hit("readback");

      const rows = [{...pending}];
      return [options.rows ? options.rows(rows) : rows];
    }
  };

  const deps = {
    "server-only":{},
    "node:crypto":crypto,

    "drizzle-orm":{
      sql:(strings,...values)=>({
        text:strings.join("?"),values
      })
    },

    "./skipper-campaign-executive-notification":{
      campaignExecutiveNotificationsEnabled:()=>env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED==="true",
      async recordLockedSkipperCampaignExecutiveNotification(t,s,b,signal){
        assert.equal(t,tx);assert.equal(s,scope);assert.equal(b,binding);assert.ok(signal);
        assert.ok(pending);assert.equal(committed,undefined);hit("notice");
        pendingNotice=freeze({incomingId:b.id,adminUserId:b.authorizedBy,notificationRecordedInTransaction:true,
          commitConfirmed:false,notificationAuthorized:false,transmissionAuthorized:false,...options.notice});
        return pendingNotice;
      }
    },
    "./skipper-campaign-registration-claim":{
      campaignRegistrationEnabled:()=>registrationEnabled
    },

    "./skipper-google-config":{
      getSkipperGoogleConfig:()=>config
    },

    "./skipper-correspondence-identity":{
      normalizeCorrespondenceAddress:x=>x
    },

    "./skipper-correspondence-db":{
      async withSkipperCorrespondenceDb(signal,fn) {
        hit("open");

        return fn({
          async transaction(work) {
            hit("begin");

            let result;

            try {
              result=await work(tx);
            } catch(error) {
              pending=undefined;pendingNotice=undefined;
              events.push("rollback");
              throw error;
            }

            hit("commit");
            committed=pending;committedNotice=pendingNotice;

            if(options.replaceCommit)
              return freeze({...result});

            return result;
          }
        });
      }
    },

    "./skipper-campaign-incoming-persistence-authorization":{
      async inspectLockedSkipperCampaignIncomingPersistenceAuthorization(
        db,s,r,c,signal
      ) {
        assert.equal(db,tx);
        assert.equal(s,selection);
        assert.equal(r,RESERVATION);
        assert.equal(c,cursor);
        assert.ok(signal);

        hit("authorization");
        return authorization;
      }
    },

    "./skipper-incoming-message-ownership":{
      deriveSkipperCampaignIncomingId:derive,

      normalizeSkipperIncomingMessageOwnership:x=>freeze({...x}),

      async acquireSkipperIncomingMessageOwnership(db,ownership,signal){
        assert.equal(db,tx);
        assert.ok(signal);

        hit("ownership");

        assert.equal(ownership.ownerKind,"campaign");
        assert.equal(ownership.ownerRecordId,binding.id);
        assert.equal(ownership.mailboxKey,binding.mailboxKey);
        assert.equal(ownership.campaignRequestId,REQUEST);

        return freeze({
          ownership,
          ownershipConfirmedInTransaction:true,
          commitConfirmed:false,
          ...denied,...options.ownership
        });
      }
    },

    "./skipper-campaign-historical-ownership":{
      async assertSkipperCampaignHistoricalOwnership(db,ownership,signal){
        assert.equal(db,tx);
        assert.ok(signal);

        hit("historical");

        return freeze({
          ownership,
          historicalLegacyConflictExcluded:true,
          checkedInTransaction:true,
          commitConfirmed:false,
          persistenceAuthorized:false,
          ...denied,...options.historical
        });
      }
    },

    "./skipper-campaign-incoming-encryption-binding":{
      normalizeSkipperCampaignIncomingBinding(x){
        binding=freeze({...x});
        return binding;
      }
    },

    "./skipper-campaign-incoming-content-envelope":{
      encryptSkipperCampaignIncomingContent(b,r,recipient,mailbox){
        assert.equal(b,binding);
        assert.equal(r,receipt);
        assert.equal(recipient,thread.recipientEmail);
        assert.equal(mailbox,MAILBOX);

        hit("encrypt");

        return freeze({
          id:b.id,
          encryptionBindingVersion:1,
          contentVersion:1,
          senderAddressMatched:true,
          cryptographicAuthenticationVerified:false,
          untrustedContent:true,
          persistenceAuthorized:false,
          commitConfirmed:false,
          contentEncrypted:CIPHER,
          ...denied,...options.encrypted
        });
      }
    }
  };

  const module = {exports:{}};

  vm.runInNewContext(code,{
    module,
    exports:module.exports,
    AbortSignal,Date,
    process:{env},

    require(name){
      if (name === "./skipper-campaign-database-binding")
        return require("./skipper-campaign-database-binding-fixture.cjs")(env);

      assert.ok(Object.hasOwn(deps,name),
        "Unexpected import: "+name);
      return deps[name];
    }

  },{filename:source});

  return Object.assign(state,{
    run(input=receipt){
      return module.exports.persistSkipperCampaignIncoming(
        selection,RESERVATION,input,cursor,controller.signal
      );
    }
  });
}

const rejected = /CAMPAIGN_INCOMING_PERSISTENCE_UNCONFIRMED/;

test("one confirmed encrypted write commits with restricted receipt",async()=>{
  const h=harness();
  const r=await h.run();

  assert.deepEqual(h.events,[
    "open","begin","authorization","encrypt","ownership",
    "historical","insert","readback","commit"
  ]);

  assert.ok(Object.isFrozen(r));
  assert.equal(r.id,derive(hash(MAILBOX),"incoming101"));
  assert.equal(r.campaignRequestId,REQUEST);
  assert.equal(r.authorityGeneration,GEN);
  assert.equal(r.incomingRunId,RUN);
  assert.equal(r.memberId,42);
  assert.equal(r.providerMessageId,"incoming101");
  assert.equal(r.persistenceConfirmed,true);
  assert.equal(r.commitConfirmed,true);
  assert.equal(r.untrustedContent,true);

  for(const key of [...Object.keys(denied),"automaticRetryAllowed"])
    assert.equal(r[key],false);

  assert.equal(h.committed.contentEncrypted,CIPHER);
  assert.equal(h.committed.originalProviderMessageId,"original101");
  assert.equal(h.committed.mailboxKey,hash(MAILBOX));
  assert.equal(h.committed.outboundReservationId,RESERVATION);
  assert.equal(h.committed.registrationAttemptId,ATTEMPT);
  assert.equal(h.committed.authorizedBy,17);
  assert.equal(h.committed.providerThreadId,"thread101");

  for(const [k,v] of Object.entries(staticFields))
    assert.equal(h.committed[k],v);

  const serialized=JSON.stringify([h.queries,r]);

  for(const secret of [
    "private subject fixture",
    "private body fixture",
    "synthetic-secret",
    "synthetic-client"
  ]) assert.ok(!serialized.includes(secret));
});

for(const flag of flags) test("disabled flag: "+flag,async()=>{
  const h=harness();
  delete h.env[flag];
  await assert.rejects(h.run(),rejected);
  assert.deepEqual(h.events,[]);
});

test("disabled campaign registration rejects before database",async()=>{
  const h=harness();
  h.disableRegistration();
  await assert.rejects(h.run(),rejected);
  assert.deepEqual(h.events,[]);
});

test("pre-cancelled operation performs no database work",async()=>{
  const h=harness();
  h.controller.abort();
  await assert.rejects(h.run());
  assert.deepEqual(h.events,[]);
});

test("mutable receipt rejected before database",async()=>{
  const h=harness();
  await assert.rejects(h.run({...h.receipt}),rejected);
  assert.deepEqual(h.events,[]);
});

for(const [part,field,value] of [
  ["auth","persistedAuthorizationConfirmed",false],
  ["auth","conversationLockedInTransaction",false],
  ["auth","schedulerLockedInTransaction",false],
  ["auth","persistenceAuthorized",true],
  ["auth","commitConfirmed",true],
  ["auth","mailboxReadAuthorized",true],
  ["auth","replyAuthorized",true],
  ["scope","stage","registration_outreach"],
  ["scope","authorizedAfter",Number.MAX_SAFE_INTEGER],
  ["scope","expiresAt",0],
  ["thread","campaignRequestId",GEN],
  ["thread","authorityGeneration",REQUEST],
  ["thread","authorizedBy",18],
  ["thread","reservationId","other"],
  ["encrypted","persistenceAuthorized",true],
  ["encrypted","contentEncrypted","plaintext"],
  ["encrypted","cryptographicAuthenticationVerified",true],
  ["ownership","ownershipConfirmedInTransaction",false],
  ["ownership","ownershipReleaseAllowed",true],
  ["historical","historicalLegacyConflictExcluded",false],
  ["historical","checkedInTransaction",false],
  ["historical","transmissionAuthorized",true]
]) test("reject "+part+"."+field,async()=>{
  const h=harness({[part]:{[field]:value}});
  await assert.rejects(h.run(),rejected);
  assert.ok(!h.events.includes("insert"));
  assert.ok(!h.events.includes("commit"));
});

for(const count of [0,2,-1,"1",undefined,null,true])
  test("ambiguous insert: "+String(count),async()=>{
    const h=harness({affectedRows:count});
    await assert.rejects(h.run(),rejected);
    assert.ok(!h.events.includes("readback"));
    assert.equal(h.committed,undefined);
  });

for(const field of allFields)
  test("reject substituted readback: "+field,async()=>{
    const h=harness({
      rows:([r])=>[{...r,[field]:"substituted"}]
    });
    await assert.rejects(h.run(),rejected);
    assert.ok(h.events.includes("rollback"));
    assert.equal(h.committed,undefined);
  });

for(const rows of [()=>[],r=>[...r,...r],()=>null])
  test("reject ambiguous readback",async()=>{
    const h=harness({rows});
    await assert.rejects(h.run(),rejected);
    assert.equal(h.committed,undefined);
  });

test("canonical numeric readback strings accepted",async()=>{
  const h=harness({
    rows:([r])=>[Object.fromEntries(
      Object.entries(r).map(([k,v])=>[
        k,typeof v==="number"?String(v):v
      ])
    )]
  });

  assert.equal((await h.run()).commitConfirmed,true);
});

for(const event of [
  "authorization","encrypt","ownership",
  "historical","insert","readback","commit"
]) {
  test("storage/dependency failure: "+event,async()=>{
    const h=harness({failAt:event});
    await assert.rejects(h.run(),rejected);
    assert.equal(h.events.filter(e=>e==="open").length,1);
  });

  test("cancellation: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.controller.abort();
      }
    });
    await assert.rejects(h.run(),rejected);

    if(event!=="commit")
      assert.ok(!h.events.includes("commit"));
  });
}

for(const event of [
  "authorization","ownership","historical",
  "insert","readback","commit"
]) {
  test("flag drift: "+event,async()=>{
    const h=harness({
      onEvent(e,s){
        if(e===event)s.env[flags[6]]="false";
      }
    });

    await assert.rejects(h.run(),rejected);

    if(event!=="commit")
      assert.ok(!h.events.includes("commit"));
  });
}

test("different transaction return cannot confirm commit",async()=>{
  const h=harness({replaceCommit:true});

  await assert.rejects(h.run(),rejected);

  // Unconfirmed outcome is not proof of rollback.
  assert.ok(h.committed);
});

test("configuration drift aborts before insert",async()=>{
  const h=harness({
    onEvent(e,s){
      if(e==="ownership")s.config.agentId="another-agent";
    }
  });

  await assert.rejects(h.run(),rejected);
  assert.ok(!h.events.includes("insert"));
});

test("approved notice and encrypted response commit together even with replies disabled",async()=>{
 const h=harness({notifyEnabled:true,scope:{notificationsEnabled:true,repliesEnabled:false}});
 const r=await h.run();assert.ok(r.commitConfirmed);assert.equal(r.notificationAuthorized,false);
 assert.equal(h.committedNotice.incomingId,h.committed.id);assert.equal(h.committedNotice.adminUserId,17);
 assert.ok(h.events.indexOf("readback")<h.events.indexOf("notice"));assert.ok(h.events.indexOf("notice")<h.events.indexOf("commit"));
});
test("notification gate cannot silently discard expressly requested notice",async()=>{
 const h=harness({scope:{notificationsEnabled:true}});
 await assert.rejects(h.run(),rejected);assert.equal(h.committed,undefined);assert.ok(!h.events.includes("insert"));
});
test("enabled feature alone cannot create a notice without grant permission",async()=>{
 const h=harness({notifyEnabled:true});await h.run();assert.equal(h.committedNotice,undefined);assert.ok(!h.events.includes("notice"));
});
for(const notice of [{incomingId:"wrong"},{adminUserId:99},{commitConfirmed:true},{notificationAuthorized:true},{transmissionAuthorized:true},{notificationRecordedInTransaction:false}]){
 test("substituted notice rolls back encrypted response "+JSON.stringify(notice),async()=>{
  const h=harness({notifyEnabled:true,scope:{notificationsEnabled:true},notice});
  await assert.rejects(h.run(),rejected);assert.equal(h.committed,undefined);assert.equal(h.committedNotice,undefined);
 });
}
for(const reason of ["failure","cancel","flag","database"])test("notice boundary "+reason+" holds response and notice together",async()=>{
 const h=harness({notifyEnabled:true,scope:{notificationsEnabled:true},
  onEvent(e,s){if(e!=="notice")return;if(reason==="failure")throw Error("notice failed");if(reason==="cancel")s.controller.abort();
   if(reason==="flag")s.env.SKIPPER_CAMPAIGN_EXECUTIVE_NOTIFICATION_ENABLED="false";if(reason==="database")s.env.DATABASE_URL="other";}});
 await assert.rejects(h.run(),rejected);assert.equal(h.committed,undefined);assert.equal(h.committedNotice,undefined);
});
for(const value of [undefined,null,0,1,"true"])test("invalid notification scope bit "+String(value),async()=>{
 const h=harness({scope:{notificationsEnabled:value}});await assert.rejects(h.run(),rejected);assert.equal(h.committed,undefined);
});
