import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const CLAIM = "11111111-1111-4111-8111-111111111111";
const REQUEST = "22222222-2222-4222-8222-222222222222";
const DIGEST = "a".repeat(64);
const INCOMING = "b".repeat(64);

const source = readFileSync(
  "src/lib/executive-agent/skipper-commercial-recovery-coordinator.ts",
  "utf8"
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

function fixture() {
  const events: string[] = [];
  const committed: any[] = [];
  const pending: any[] = [];

  const controller = new AbortController();

  const settings = {
    authorized: true,
    action: "hold_for_reconciliation",
    digest: DIGEST,
    version: 1,
    workflow: "registration_outreach",
    journalRows: 1,
    journalStatus: "inserted_in_transaction",
    failAt: "",
    abortAt: "",
    finalAdministratorId: 42,
    finalExpiry: 2000000000,
  };

  let adminCalls = 0;

  function step(name: string) {
    events.push(name);

    if (settings.abortAt === name) {
      controller.abort(new Error("SYNTHETIC_ABORT"));
    }

    if (settings.failAt === name) {
      throw new Error("SYNTHETIC_FAILURE");
    }
  }

  const transaction = Object.freeze({
    identity: "synthetic-transaction",
  });

  const db = {
    async transaction(run: any) {
      step("transaction");

      try {
        const result = await run(transaction);

        step("commit");

        committed.push(...pending);
        pending.length = 0;

        return result;
      } catch (error) {
        events.push("rollback");
        pending.length = 0;
        throw error;
      }
    },
  };

  const modules: Record<string, any> = {
    "server-only": {},

    "node:crypto": {
      randomUUID: () => REQUEST,
    },

    "./skipper-commercial-recovery-admin": {
      async authorizeSkipperRecoveryAdministrator() {
        step("authorize");

        return {
          authorized: settings.authorized,
          administratorId: settings.authorized ? 42 : null,
        };
      },
    },

    "./skipper-commercial-recovery-admin-transaction": {
      async revalidateSkipperRecoveryAdministratorInTransaction(
        tx: unknown,
        _request: unknown,
        administratorId: number,
        signal: AbortSignal
      ) {
        assert.equal(tx, transaction);
        assert.equal(administratorId, 42);

        signal.throwIfAborted();

        adminCalls++;

        step(adminCalls === 1 ? "initial-admin" : "final-admin");

        return {
          administratorId:
            adminCalls === 1 ? 42 : settings.finalAdministratorId,

          sessionExpiresAt:
            adminCalls === 1 ? 2000000000 : settings.finalExpiry,
        };
      },
    },

    "./skipper-commercial-recovery-evidence": {
      async inspectLockedSkipperRecoveryEvidence(
        tx: unknown,
        target: any,
        signal: AbortSignal
      ) {
        assert.equal(tx, transaction);
        assert.equal(target.claimId, CLAIM);

        signal.throwIfAborted();

        step("evidence");

        return {
          workflow: settings.workflow,
          evidenceDigest: settings.digest,
          evidenceProjectionVersion: settings.version,
          decision: {
            action: settings.action,
          },
        };
      },
    },

    "./skipper-commercial-recovery-journal": {
      async insertSkipperRecoveryJournal(
        tx: unknown,
        entry: unknown,
        signal: AbortSignal
      ) {
        assert.equal(tx, transaction);

        signal.throwIfAborted();

        step("journal");

        pending.push(entry);

        return {
          status: settings.journalStatus,
          affectedRows: settings.journalRows,
        };
      },
    },

    "./skipper-commercial-db": {
      async withSkipperCommercialDb(
        run: any,
        signal: AbortSignal
      ) {
        signal.throwIfAborted();

        step("database");

        return run(db);
      },
    },
  };

  const module = { exports: {} as any };

  const context = createContext({
    module,
    exports: module.exports,
    AbortSignal,
    AbortController,

    require(name: string) {
      if (!Object.hasOwn(modules, name)) {
        throw new Error("UNEXPECTED_DEPENDENCY:" + name);
      }

      return modules[name];
    },

    fetch() {
      throw new Error("NETWORK_PROHIBITED");
    },
  });

  runInContext(compiled, context);

  const request = {
    method: "POST",
    signal: controller.signal,
  };

  function registrationTarget() {
    return runInContext(
      `({
        workflow: "registration_outreach",
        memberId: 42,
        claimId: "${CLAIM}"
      })`,
      context
    );
  }

  function replyTarget() {
    return runInContext(
      `({
        workflow: "incoming_reply",
        incomingId: "${INCOMING}",
        claimId: "${CLAIM}"
      })`,
      context
    );
  }

  return {
    events,
    committed,
    pending,
    settings,
    controller,
    context,
    registrationTarget,
    replyTarget,

    run(target = registrationTarget(), signal?: AbortSignal) {
      return module.exports.coordinateSkipperDeliveryRecovery(
        request,
        target,
        signal
      );
    },
  };
}

function assertProtected(result: any) {
  assert.equal(result.mode, "restricted_journal_only");
  assert.equal(result.commitConfirmed, true);
  assert.equal(result.affectedRows, 0);
  assert.equal(result.journalRows, 1);
  assert.equal(result.mutationAuthorized, false);
  assert.equal(result.queueCorrectionAllowed, false);
  assert.equal(result.ownershipReleased, false);
  assert.equal(result.ownershipReleaseAllowed, false);
  assert.equal(result.transmissionAllowed, false);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.messagesSent, 0);
  assert.equal(
    result.historicalAuthorizationIndependentlyVerified,
    false
  );
}

test("registration hold commits one journal entry", async () => {
  const f = fixture();

  const result = await f.run();

  assertProtected(result);
  assert.equal(result.decision, "held");
  assert.equal(result.requestId, REQUEST);
  assert.equal(result.evidenceDigest, DIGEST);
  assert.equal(f.committed.length, 1);

  const entry = f.committed[0];

  assert.equal(entry.administratorId, 42);
  assert.equal(entry.operation, "registration_reconciliation");
  assert.equal(entry.targetId, "42");
  assert.equal(entry.claimId, CLAIM);
  assert.equal(entry.evidenceDigest, DIGEST);
  assert.equal(entry.affectedRows, 0);

  assert.deepEqual(f.events, [
    "authorize",
    "database",
    "transaction",
    "initial-admin",
    "evidence",
    "journal",
    "final-admin",
    "commit",
  ]);
});

test("incoming reply hold uses correct journal identity", async () => {
  const f = fixture();

  f.settings.workflow = "incoming_reply";

  const result = await f.run(f.replyTarget());

  assertProtected(result);
  assert.equal(result.decision, "held");
  assert.equal(f.committed.length, 1);
  assert.equal(f.committed[0].operation, "incoming_reply_review");
  assert.equal(f.committed[0].targetId, INCOMING);
});

test("inconsistent evidence records rejection only", async () => {
  const f = fixture();

  f.settings.action = "reject_inconsistent_evidence";

  const result = await f.run();

  assertProtected(result);
  assert.equal(result.decision, "rejected");
  assert.equal(result.reasonCode, "RECOVERY_EVIDENCE_REJECTED");
  assert.equal(f.committed.length, 1);
});

test("confirmed delivery cannot authorize queue correction", async () => {
  const f = fixture();

  f.settings.action = "finalize_confirmed_delivery";

  const result = await f.run();

  assertProtected(result);
  assert.equal(result.decision, "held");
  assert.equal(
    result.reasonCode,
    "RECOVERY_CORRECTION_NOT_AUTHORIZED"
  );
});

test("unauthorized administrator never opens transaction", async () => {
  const f = fixture();

  f.settings.authorized = false;

  await assert.rejects(f.run(), /RECOVERY_ADMIN_NOT_AUTHORIZED/);

  assert.deepEqual(f.events, ["authorize"]);
  assert.equal(f.committed.length, 0);
});

for (const invalid of [
  "null",
  "[]",
  "42",
  "({})",
  `({workflow:"scheduler_ownership_review",runId:"${CLAIM}",claimId:"${CLAIM}"})`,
  `({workflow:"registration_outreach",memberId:0,claimId:"${CLAIM}"})`,
  `({workflow:"registration_outreach",memberId:-1,claimId:"${CLAIM}"})`,
  `({workflow:"registration_outreach",memberId:1.5,claimId:"${CLAIM}"})`,
  `({workflow:"registration_outreach",memberId:"42",claimId:"${CLAIM}"})`,
  `({workflow:"registration_outreach",memberId:42,claimId:"invalid"})`,
  `({workflow:"incoming_reply",incomingId:"invalid",claimId:"${CLAIM}"})`,
  `({workflow:"registration_outreach",memberId:42,claimId:"${CLAIM}",decision:"held"})`,
  `({workflow:"registration_outreach",get memberId(){throw Error("GETTER_EXECUTED")},claimId:"${CLAIM}"})`,
]) {
  test("invalid target rejected: " + invalid, async () => {
    const f = fixture();

    const target = runInContext(invalid, f.context);

    await assert.rejects(
      f.run(target),
      /RECOVERY_TARGET_INVALID|RECOVERY_WORKFLOW_UNSUPPORTED/
    );

    assert.equal(f.events.length, 0);
    assert.equal(f.committed.length, 0);
  });
}

for (const failure of [
  "authorize",
  "database",
  "initial-admin",
  "evidence",
  "journal",
  "final-admin",
  "commit",
]) {
  test("failure prevents committed journal: " + failure, async () => {
    const f = fixture();

    f.settings.failAt = failure;

    await assert.rejects(f.run(), /SYNTHETIC_FAILURE/);

    assert.equal(f.committed.length, 0);
    assert.equal(f.pending.length, 0);

    if (
      failure !== "authorize" &&
      failure !== "database"
    ) {
      assert.ok(f.events.includes("rollback"));
    }
  });
}

for (const stage of [
  "authorize",
  "initial-admin",
  "evidence",
  "journal",
  "final-admin",
]) {
  test("cancellation prevents commit: " + stage, async () => {
    const f = fixture();

    f.settings.abortAt = stage;

    await assert.rejects(f.run(), /SYNTHETIC_ABORT/);

    assert.equal(f.committed.length, 0);
    assert.equal(f.pending.length, 0);
    assert.ok(!f.events.includes("commit"));
  });
}

test("pre-cancelled request performs no work", async () => {
  const f = fixture();

  f.controller.abort(new Error("PRE_CANCELLED"));

  await assert.rejects(f.run(), /PRE_CANCELLED/);

  assert.equal(f.events.length, 0);
});

test("pre-cancelled parent signal performs no work", async () => {
  const f = fixture();

  const parent = new AbortController();

  parent.abort(new Error("PARENT_CANCELLED"));

  await assert.rejects(
    f.run(f.registrationTarget(), parent.signal),
    /PARENT_CANCELLED/
  );

  assert.equal(f.events.length, 0);
});

for (const digest of [
  "",
  "a".repeat(63),
  "A".repeat(64),
  "z".repeat(64),
]) {
  test("invalid evidence digest prevents journal: " + digest, async () => {
    const f = fixture();

    f.settings.digest = digest;

    await assert.rejects(f.run(), /RECOVERY_EVIDENCE_UNCONFIRMED/);

    assert.ok(!f.events.includes("journal"));
    assert.equal(f.committed.length, 0);
  });
}

test("unsupported evidence version prevents journal", async () => {
  const f = fixture();

  f.settings.version = 2;

  await assert.rejects(f.run(), /RECOVERY_EVIDENCE_UNCONFIRMED/);

  assert.ok(!f.events.includes("journal"));
});

test("evidence workflow mismatch prevents journal", async () => {
  const f = fixture();

  f.settings.workflow = "incoming_reply";

  await assert.rejects(f.run(), /RECOVERY_EVIDENCE_UNCONFIRMED/);

  assert.ok(!f.events.includes("journal"));
});

test("unknown policy action prevents journal", async () => {
  const f = fixture();

  f.settings.action = "release_ownership";

  await assert.rejects(f.run(), /RECOVERY_DECISION_UNSUPPORTED/);

  assert.ok(!f.events.includes("journal"));
});

for (const rows of [0, 2, -1]) {
  test("unconfirmed journal row count rolls back: " + rows, async () => {
    const f = fixture();

    f.settings.journalRows = rows;

    await assert.rejects(f.run(), /RECOVERY_JOURNAL_UNCONFIRMED/);

    assert.equal(f.committed.length, 0);
    assert.equal(f.pending.length, 0);
    assert.ok(f.events.includes("rollback"));
  });
}

test("unconfirmed journal status rolls back", async () => {
  const f = fixture();

  f.settings.journalStatus = "unknown";

  await assert.rejects(f.run(), /RECOVERY_JOURNAL_UNCONFIRMED/);

  assert.equal(f.committed.length, 0);
  assert.equal(f.pending.length, 0);
});

test("administrator identity change rolls back journal", async () => {
  const f = fixture();

  f.settings.finalAdministratorId = 43;

  await assert.rejects(f.run(), /RECOVERY_ADMIN_SESSION_CHANGED/);

  assert.equal(f.committed.length, 0);
  assert.equal(f.pending.length, 0);
});

test("administrator expiry change rolls back journal", async () => {
  const f = fixture();

  f.settings.finalExpiry = 2000000001;

  await assert.rejects(f.run(), /RECOVERY_ADMIN_SESSION_CHANGED/);

  assert.equal(f.committed.length, 0);
  assert.equal(f.pending.length, 0);
});
