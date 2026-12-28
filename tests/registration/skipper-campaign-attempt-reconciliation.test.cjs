const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const runId =
  "55555555-5555-4555-8555-555555555555";

const otherId =
  "44444444-4444-4444-8444-444444444444";

const ownIntent = Object.freeze({
 incomingId:"a".repeat(64),attemptId:"11111111-1111-4111-8111-111111111111",
 claimId:"22222222-2222-4222-8222-222222222222",executionRunId:runId,messageDigest:"b".repeat(64)
});
const owner = Object.freeze({
  lockId: "skipper-commercial",
  ownerId: runId,
  acquiredAt: "2026-12-26 01:00:00"
});

const source = fs.readFileSync(
  path.join(
    __dirname,
    "../../src/lib/executive-agent/",
    "skipper-campaign-attempt-reconciliation.ts"
  ),
  "utf8"
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;

function fixture(options = {}) {
  const queries = [];

  const transaction = {
    async execute(query) {
      const index = queries.length;

      queries.push(query);

      if (options.errorAt === index) {
        throw new Error("Reconciliation storage unavailable");
      }

      options.afterQuery?.(index);

      if (index === 0) {
        return [
          Object.hasOwn(options, "owners")
            ? options.owners
            : [owner]
        ];
      }

      if (options.dispatch && index === 1) {
        return [Object.hasOwn(options,"intentRows")?options.intentRows:[ownIntent]];
      }
      const stage = options.dispatch?index-1:index;
      if (stage === 1) {
        return [
          Object.hasOwn(options, "unresolved")
            ? options.unresolved
            : []
        ];
      }

      if (stage === 2 || stage === 3) {
        const key = stage === 2 ? "replyAttempts" : "orphaned";
        return [Object.hasOwn(options, key) ? options[key] : []];
      }
      throw new Error("Unexpected database query");
    }
  };

  const deps = {
    "server-only": {},

    "drizzle-orm": {
      sql: (strings, ...values) => ({
        text: strings.reduce((acc,part,i)=>acc+part+(i<values.length?(values[i]?.text??"?"):""),""),
        values: values.flatMap(v=>v?.text?v.values:[v])
      })
    },

    "./skipper-authority-generation": {
      isSkipperAuthorityGeneration: value =>
        typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
          .test(value)
    }
  };

  const module = { exports: {} };

  vm.runInNewContext(code, {
    module,
    exports: module.exports,

    require(id) {
      if (!Object.hasOwn(deps, id)) {
        throw new Error("Unexpected dependency: " + id);
      }

      return deps[id];
    }
  });

  return {
    queries,

    dispatch(intent=ownIntent, signal=new AbortController().signal) {
      return module.exports.inspectLockedSkipperCampaignReplyDispatchReconciliation(transaction,runId,intent,signal);
    },
    run(identity = runId, signal) {
      return module.exports
        .inspectLockedSkipperCampaignAttemptReconciliation(
          transaction,
          identity,
          signal
        );
    }
  };
}

test("empty unresolved result returns restricted evidence", async () => {
  const f = fixture();

  const result = await f.run();

  assert.ok(result);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(result.runId, runId);
  assert.equal(result.ownershipVerified, true);
  assert.equal(result.schedulerLockedInTransaction, true);
  assert.equal(result.unresolvedAttemptsPresent, false);
  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.transmissionAuthorized, false);
  assert.equal(f.queries.length, 4);
});

for (const blocked of [1, "1"]) {
  test("unresolved attempt requires hold: " + typeof blocked, async () => {
    const f = fixture({
      unresolved: [{ blocked }]
    });

    const result = await f.run();

    assert.equal(result.unresolvedAttemptsPresent, true);
    assert.equal(result.ownershipReleaseAllowed, false);
    assert.equal(result.automaticRetryAllowed, false);
    assert.equal(result.transmissionAuthorized, false);
  });
}

for (const value of [
  null,
  "",
  true,
  123,
  {},
  [],
  "invalid",
  "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  "00000000-0000-0000-0000-000000000000",
  runId + "\n"
]) {
  test(
    "invalid scheduler identity: " + String(value),
    async () => {
      const f = fixture();

      await assert.rejects(
        () => f.run(value),
        /CAMPAIGN_RECONCILIATION_RUN_INVALID/
      );

      assert.equal(f.queries.length, 0);
    }
  );
}

for (const [label, owners] of [
  ["missing owner", []],
  ["duplicate owners", [owner, owner]],
  ["null result", null],
  ["undefined result", undefined],
  ["object result", {}]
]) {
  test("reject scheduler result: " + label, async () => {
    const f = fixture({ owners });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_RECONCILIATION_OWNERSHIP_UNAVAILABLE/
    );

    assert.equal(f.queries.length, 1);
  });
}

for (const [label, value] of [
  ["null row", null],
  ["array row", []],
  ["primitive row", 123],
  ["wrong lock", {
    ...owner, lockId: "other"
  }],
  ["wrong owner", {
    ...owner, ownerId: otherId
  }],
  ["unowned scheduler", {
    ...owner, ownerId: null
  }],
  ["missing acquisition time", {
    ...owner, acquiredAt: undefined
  }],
  ["null acquisition time", {
    ...owner, acquiredAt: null
  }]
]) {
  test("reject scheduler evidence: " + label, async () => {
    const f = fixture({
      owners: [value]
    });

    await assert.rejects(
      () => f.run(),
      /CAMPAIGN_RECONCILIATION_OWNERSHIP_MISMATCH/
    );

    assert.equal(f.queries.length, 1);
  });
}

for (const [label, unresolved] of [
  ["null result", null],
  ["undefined result", undefined],
  ["object result", {}],
  ["excess rows", [
    { blocked: 1 },
    { blocked: 1 }
  ]]
]) {
  test(
    "reject unavailable reconciliation result: " + label,
    async () => {
      const f = fixture({ unresolved });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_RECONCILIATION_INSPECTION_UNAVAILABLE/
      );

      assert.equal(f.queries.length, 2);
    }
  );
}

for (const [label, value] of [
  ["null row", null],
  ["array row", []],
  ["primitive row", 1],
  ["missing field", {}],
  ["zero", { blocked: 0 }],
  ["two", { blocked: 2 }],
  ["boolean", { blocked: true }],
  ["null field", { blocked: null }],
  ["malformed string", { blocked: "01" }],
  ["invalid string", { blocked: "blocked" }]
]) {
  test(
    "reject malformed reconciliation evidence: " + label,
    async () => {
      const f = fixture({
        unresolved: [value]
      });

      await assert.rejects(
        () => f.run(),
        /CAMPAIGN_RECONCILIATION_EVIDENCE_INVALID/
      );

      assert.equal(f.queries.length, 2);
    }
  );
}

for (const index of [0, 1, 2, 3]) {
  test("storage failure remains fail-closed: " + index, async () => {
    const f = fixture({ errorAt: index });

    await assert.rejects(
      () => f.run(),
      /Reconciliation storage unavailable/
    );

    assert.equal(f.queries.length, index + 1);
  });
}

test("pre-cancelled inspection performs no queries", async () => {
  const controller = new AbortController();
  controller.abort();

  const f = fixture();

  await assert.rejects(() =>
    f.run(runId, controller.signal)
  );

  assert.equal(f.queries.length, 0);
});

for (const index of [0, 1, 2, 3]) {
  test("cancelled inspection denies evidence: " + index, async () => {
    const controller = new AbortController();

    const f = fixture({
      afterQuery(current) {
        if (current === index) {
          controller.abort();
        }
      }
    });

    await assert.rejects(() =>
      f.run(runId, controller.signal)
    );

    assert.equal(f.queries.length, index + 1);
  });
}

test("scheduler ownership is locked before attempt inspection", async () => {
  const f = fixture();

  await f.run();

  assert.match(
    f.queries[0].text,
    /FROM skipper_commercial_scheduler_lock/
  );

  assert.match(
    f.queries[0].text,
    /LIMIT 2\s+FOR UPDATE\s*$/
  );

  assert.deepEqual(
    f.queries[0].values,
    [runId]
  );

  assert.match(
    f.queries[1].text,
    /FROM skipper_campaign_transmission_attempts j/
  );

  assert.match(
    f.queries[1].text,
    /LIMIT 1\s+FOR UPDATE\s*$/
  );
});

test("attempt inspection is global across scheduler runs", async () => {
  const f = fixture();

  await f.run();

  assert.equal(f.queries[1].values.length, 0);

  assert.match(
    f.queries[1].text,
    /WHERE NOT EXISTS\s*\(/
  );

  assert.doesNotMatch(
    f.queries[1].text,
    /j\.campaignRunId\s*=\s*\?/
  );
});

const contracts = [
  ["positive acceptance", /j\.status = 'provider_accepted'/],
  ["attempt journal version", /j\.journalVersion = 1/],
  ["campaign metadata version", /j\.campaignMetadataVersion = 2/],
  ["valid administrator", /j\.authorizedBy > 0/],
  ["attempt identifier format", /j\.attemptId REGEXP/],
  ["message digest format", /j\.messageDigest REGEXP/],
  ["deterministic reservation", /SHA2\s*\(/],
  ["attempt acceptance timestamp", /j\.providerAcceptedAt IS NOT NULL/],
  ["attempt chronology", /j\.recordedAt <= j\.providerAcceptedAt/],
  ["acceptance not in future", /j\.providerAcceptedAt <= UTC_TIMESTAMP\(6\)/],
  ["provider message identifier", /j\.providerMessageId REGEXP/],
  ["provider thread identifier", /j\.providerThreadId REGEXP/],
  ["exact queue member", /q\.memberId = j\.memberId/],
  ["exact execution", /BINARY q\.campaignRunId\s*=\s*BINARY j\.campaignRunId/],
  ["exact campaign", /BINARY q\.campaignRequestId\s*=\s*BINARY j\.campaignRequestId/],
  ["exact generation", /BINARY q\.authorityGeneration\s*=\s*BINARY j\.authorityGeneration/],
  ["exact claim", /BINARY q\.claimId\s*=\s*BINARY j\.registrationClaimId/],
  ["exact reservation", /BINARY q\.reservationId\s*=\s*BINARY j\.reservationId/],
  ["completed queue", /q\.status = 'sent'/],
  ["queue completion timestamp", /q\.completedAt IS NOT NULL/],
  ["claim chronology", /q\.claimedAt <= j\.recordedAt/],
  ["snapshot recipient", /BINARY e\.recipientEmail\s*=\s*BINARY r\.recipientEmail/],
  ["confirmed notification", /e\.status = 'SENT'/],
  ["confirmed send timestamp", /e\.sentAt IS NOT NULL/],
  ["delivery chronology", /e\.sentAt <= q\.completedAt/],
  ["delivery acceptance timestamp agreement", /TIMESTAMPDIFF\s*\(/],
  ["valid notification metadata", /JSON_VALID\(e\.metadata\) = 1/],
  ["execution metadata", /\$\.campaignRunId/],
  ["attempt metadata", /\$\.transmissionAttemptId/],
  ["digest metadata", /\$\.messageDigest/],
  ["exact digest", /BINARY j\.messageDigest/],
  ["provider message metadata", /\$\.gmailMessageId/],
  ["provider thread metadata", /\$\.gmailThreadId/],
  ["confirmed reconciliation", /\$\.reconciliationRequired[\s\S]*?= 'false'/],
  ["invalid JSON cannot resolve journal", /ELSE FALSE\s+END/]
];

for (const [label, predicate] of contracts) {
  test("Attempt reconciliation SQL: " + label, async () => {
    const f = fixture();

    await f.run();

    assert.match(
      f.queries[1].text,
      predicate
    );
  });
}

test("historical delivery evidence does not require current active grant", async () => {
  const f = fixture();

  await f.run();

  assert.doesNotMatch(
    f.queries[1].text,
    /a\.expiresAt|a\.revokedAt|member\.isApproved/
  );
});

test("reconciliation inspection performs read-only locking queries", async () => {
  const f = fixture();

  await f.run();

  for (const query of f.queries) {
    const text = query.text.trim();

    assert.match(text, /^SELECT\b/);
    assert.match(text, /FOR UPDATE$/);

    assert.doesNotMatch(
      text.replace(/FOR UPDATE$/, ""),
      /\b(INSERT|UPDATE|DELETE|DROP|ALTER|COMMIT)\b/i
    );
  }
});

test("module cannot independently connect, mutate or transmit", () => {
  assert.doesNotMatch(
    source,
    /withSkipperCommercialDb|fetch\s*\(|messages\/send|INSERT INTO|DELETE FROM/
  );
});

for (const [key,index] of [["replyAttempts",2],["orphaned",3]]) {
  for (const blocked of [1,"1"]) test(key+" holds release "+typeof blocked,async()=>{
    const f=fixture({[key]:[{blocked}]});
    assert.equal((await f.run()).unresolvedAttemptsPresent,true);
    assert.equal(f.queries.length,index+1);
  });
  for (const value of [null,undefined,{},[{blocked:0}],[{}],[{blocked:1},{blocked:1}]]) test(key+" malformed evidence "+JSON.stringify(value),async()=>{
    const f=fixture({[key]:value});
    await assert.rejects(f.run(),/CAMPAIGN_REPLY_ATTEMPT_RECONCILIATION_/);
    assert.equal(f.queries.length,index+1);
  });
}
test("reply journal requires positive historical proof independently of current permission",async()=>{
  const f=fixture();await f.run();
  const sql=f.queries[2].text;
  for(const fragment of ["FROM skipper_campaign_reply_attempts j","WHERE NOT EXISTS","q.status = 'sent'",
    "j.status = 'provider_accepted'","SHA2(r.recipientEmail,256)","SHA2(i.contentEncrypted,256)",
    "BINARY q.claimId = BINARY j.claimId","BINARY q.executionRunId = BINARY j.executionRunId",
    "BINARY i.originalProviderMessageId = BINARY j.originalProviderMessageId",
    "BINARY g.requestFingerprint = BINARY s.requestFingerprint","j.specialistDigest REGEXP",
    "BINARY j.acceptedProviderThreadId = BINARY j.providerThreadId","j.providerAcceptedAt <= q.completedAt",
    "q.updatedAt = q.completedAt"]) assert.ok(sql.includes(fragment),fragment);
  assert.equal(f.queries[2].values.length,0);
  assert.doesNotMatch(sql,/expiresAt|revokedAt|isApproved/);
  assert.match(f.queries[3].text,/q.status = 'sent'[\s\S]*?NOT EXISTS[\s\S]*?j.status = 'provider_accepted'/);
  assert.equal(f.queries[3].values.length,0);
});

test("own intent exclusion only after exact locked journal and queue proof",async()=>{
 const f=fixture({dispatch:true});const r=await f.dispatch();
 assert.equal(r.unresolvedAttemptsPresent,false);assert.equal(r.transmissionAuthorized,false);assert.equal(r.ownershipReleaseAllowed,false);
 assert.equal(f.queries.length,5);
 assert.match(f.queries[1].text,/INNER JOIN skipper_campaign_reply_queue q/);
 assert.match(f.queries[1].text,/j.status = 'intent_recorded'/);
 assert.match(f.queries[1].text,/q.status = 'processing'/);
 assert.match(f.queries[1].text,/LIMIT 2 FOR UPDATE/);
 const q=f.queries[3];
 assert.match(q.text,/AND NOT \([\s\S]*?BINARY j.incomingId = BINARY \?[\s\S]*?BINARY j.attemptId = BINARY \?[\s\S]*?BINARY j.claimId = BINARY \?[\s\S]*?BINARY j.executionRunId = BINARY \?[\s\S]*?BINARY j.messageDigest = BINARY \?/);
 assert.deepEqual(q.values,[ownIntent.incomingId,ownIntent.attemptId,ownIntent.claimId,runId,ownIntent.messageDigest]);
 assert.equal(f.queries[2].values.length,0);assert.equal(f.queries[4].values.length,0);
});
for(const rows of [null,[],[{}],[ownIntent,ownIntent],[{...ownIntent,attemptId:otherId}],[{...ownIntent,messageDigest:"c".repeat(64)}]])test("wrong own intent proof "+JSON.stringify(rows),async()=>{
 const f=fixture({dispatch:true,intentRows:rows});await assert.rejects(f.dispatch(),/CAMPAIGN_REPLY_DISPATCH_INTENT_UNCONFIRMED/);assert.equal(f.queries.length,2);
});
for(const key of ["unresolved","replyAttempts","orphaned"])test("other evidence still holds dispatch: "+key,async()=>{
 const f=fixture({dispatch:true,[key]:[{blocked:1}]});assert.equal((await f.dispatch()).unresolvedAttemptsPresent,true);
});
for(const bad of [null,{},Object.freeze({...ownIntent,claimId:ownIntent.attemptId}),Object.freeze({...ownIntent,executionRunId:otherId}),Object.freeze({...ownIntent,messageDigest:"x"})])test("invalid own intent before DB "+JSON.stringify(bad),async()=>{
 const f=fixture({dispatch:true});await assert.rejects(f.dispatch(bad),/CAMPAIGN_REPLY_DISPATCH_INTENT_INVALID/);assert.equal(f.queries.length,0);
});
