import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const claimId =
  "11111111-1111-4111-8111-111111111111";

const target = {
  memberId: 42,
  claimId,
};

const reservationId =
  "skipper-" + createHash("sha256")
    .update(JSON.stringify([42, "initial"]))
    .digest("hex");

type Options = {
  action?: string;
  workflow?: string;
  affectedRows?: unknown;
  queueStatus?: string;
  inspectionFailure?: boolean;
  updateFailure?: boolean;
  cancelDuringInspection?: boolean;
  cancelDuringUpdate?: boolean;
};

function fixture(options: Options = {}) {
  const controller = new AbortController();
  const events: string[] = [];
  const queries: string[] = [];

  let queueStatus =
    options.queueStatus ?? "review";

  let inspectionCalls = 0;
  let updateCalls = 0;

  const transaction = {
    async execute(query: {
      text: string;
      parameters: unknown[];
    }) {
      updateCalls++;
      events.push("update");

      assert.match(
        query.text,
        /^\s*UPDATE skipper_registration_outreach_queue q\b/
      );

      assert.match(
        query.text,
        /AND q\.status = 'review'/
      );

      assert.match(
        query.text,
        /AND e\.status = 'SENT'/
      );

      assert.match(
        query.text,
        /AND e\.sentAt >= q\.claimedAt/
      );

      assert.match(
        query.text,
        /JSON_VALID\(e\.metadata\)/
      );

      assert.match(
        query.text,
        /BINARY e\.recipientEmail = BINARY m\.email/
      );

      assert.doesNotMatch(
        query.text,
        /UPDATE email_notifications/
      );

      assert.doesNotMatch(
        query.text,
        /UPDATE skipper_commercial_scheduler_lock/
      );

      assert.doesNotMatch(
        query.text,
        /UPDATE skipper_incoming_reply_queue/
      );

      assert.deepEqual(
        Array.from(query.parameters),
        [
          42,
          claimId,
          reservationId,
          reservationId,
          "standing-" + claimId,
          claimId,
        ]
      );

      queries.push(query.text);

      if (options.updateFailure) {
        throw new Error("Synthetic update failure");
      }

      const affectedRows =
        Object.prototype.hasOwnProperty.call(
          options, "affectedRows"
        )
          ? options.affectedRows
          : queueStatus === "review"
            ? 1
            : 0;

      if (affectedRows === 1) {
        queueStatus = "sent";
      }

      if (options.cancelDuringUpdate) {
        controller.abort();
      }

      return [{ affectedRows }, []];
    },
  };

  const filename = join(
    process.cwd(),
    "src/lib/executive-agent",
    "skipper-commercial-registration-recovery.ts"
  );

  const compiled = ts.transpileModule(
    readFileSync(filename, "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    }
  );

  assert.equal(
    compiled.diagnostics?.filter(
      d => d.category === ts.DiagnosticCategory.Error
    ).length ?? 0,
    0
  );

  const module = { exports: {} as any };

  const dependencies: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": { createHash },
    "drizzle-orm": {
      sql(
        strings: TemplateStringsArray,
        ...parameters: unknown[]
      ) {
        return {
          text: strings.join("?"),
          parameters,
        };
      },
    },
    "./skipper-commercial-recovery-evidence": {
      async inspectLockedSkipperRecoveryEvidence(
        suppliedTransaction: unknown,
        suppliedTarget: any,
        signal?: AbortSignal
      ) {
        inspectionCalls++;
        events.push("inspect");

        assert.equal(
          suppliedTransaction,
          transaction
        );

        assert.equal(
          suppliedTarget.workflow,
          "registration_outreach"
        );

        assert.equal(suppliedTarget.memberId, 42);
        assert.equal(suppliedTarget.claimId, claimId);
        assert.equal(signal, controller.signal);

        if (options.inspectionFailure) {
          throw new Error(
            "Synthetic inspection failure"
          );
        }

        if (options.cancelDuringInspection) {
          controller.abort();
        }

        return {
          workflow:
            options.workflow ??
            "registration_outreach",
          decision: {
            action:
              options.action ??
              "finalize_confirmed_delivery",
            reason: "SYNTHETIC_EVIDENCE",
          },
        };
      },
    },
  };

  runInNewContext(
    compiled.outputText,
    {
      module,
      exports: module.exports,
      AbortSignal,
      AbortController,

      require(name: string) {
        if (
          !Object.prototype.hasOwnProperty.call(
            dependencies, name
          )
        ) {
          throw new Error(
            "TEST GUARD: Unexpected dependency " + name
          );
        }

        return dependencies[name];
      },

      fetch() {
        throw new Error(
          "TEST GUARD: Network prohibited"
        );
      },
    },
    { filename }
  );

  async function run(customTarget: unknown = target) {
    return module.exports
      .reconcileConfirmedRegistrationInTransaction(
        transaction,
        customTarget,
        controller.signal
      );
  }

  // Synthetic transaction owner.
  // This tests the caller contract, not actual
  // database-engine rollback behavior.

  async function simulateTransaction(
    auditFailure = false
  ) {
    const before = queueStatus;

    events.push("begin");

    try {
      const result = await run();

      if (
        result.status === "updated_in_transaction"
      ) {
        events.push("audit");

        if (auditFailure) {
          throw new Error(
            "Synthetic audit failure"
          );
        }
      }

      controller.signal.throwIfAborted();

      events.push("commit");

      return result;
    } catch (error) {
      queueStatus = before;
      events.push("rollback");
      throw error;
    }
  }

  return {
    controller,
    events,
    queries,
    run,
    simulateTransaction,

    inspectionCalls: () => inspectionCalls,
    updateCalls: () => updateCalls,
    queueStatus: () => queueStatus,
  };
}

function assertNoTransmission(result: any) {
  assert.equal(result.messagesSent, 0);
  assert.equal(result.automaticRetryAllowed, false);
  assert.equal(result.ownershipReleased, false);
}

test("confirmed registration prepares one queue correction", async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(
    result.status,
    "updated_in_transaction"
  );

  assert.equal(result.affectedRows, 1);
  assert.equal(result.commitConfirmed, false);
  assert.equal(result.auditRequired, true);

  assertNoTransmission(result);

  assert.deepEqual(
    f.events,
    ["inspect", "update"]
  );

  assert.equal(f.queueStatus(), "sent");
  assert.equal(f.queries.length, 1);
});

for (const action of [
  "hold_for_reconciliation",
  "reject_inconsistent_evidence",
]) {
  test("no mutation for " + action, async () => {
    const f = fixture({ action });
    const result = await f.run();

    assert.equal(result.status, "held");
    assert.equal(result.affectedRows, 0);

    assertNoTransmission(result);

    assert.equal(f.updateCalls(), 0);
    assert.equal(f.queueStatus(), "review");
  });
}

test("unexpected workflow cannot authorize update", async () => {
  const f = fixture({
    workflow: "incoming_reply",
  });

  const result = await f.run();

  assert.equal(result.status, "held");
  assert.equal(f.updateCalls(), 0);

  assertNoTransmission(result);
});

for (const affectedRows of [
  0, 2, -1, "1", null, undefined,
]) {
  test(
    "rejects invalid affected row count: " +
      String(affectedRows),
    async () => {
      const f = fixture({ affectedRows });

      await assert.rejects(
        f.run(),
        /Registration recovery conditional update failed/
      );
    }
  );
}

test("processing record cannot be corrected", async () => {
  const f = fixture({
    queueStatus: "processing",
  });

  await assert.rejects(
    f.run(),
    /Registration recovery conditional update failed/
  );

  assert.equal(f.queueStatus(), "processing");
});

test("already sent record cannot be corrected twice", async () => {
  const f = fixture();

  await f.run();

  await assert.rejects(
    f.run(),
    /Registration recovery conditional update failed/
  );

  assert.equal(f.queueStatus(), "sent");
});

for (const invalid of [
  null,
  { ...target, memberId: 0 },
  { ...target, memberId: -1 },
  { ...target, memberId: "42" },
  { ...target, memberId: 1.5 },
  { ...target, claimId: "" },
  { ...target, claimId: "invalid" },
]) {
  test(
    "invalid target fails before inspection: " +
      JSON.stringify(invalid),
    async () => {
      const f = fixture();

      await assert.rejects(
        f.run(invalid),
        /Invalid registration recovery target/
      );

      assert.equal(f.inspectionCalls(), 0);
      assert.equal(f.updateCalls(), 0);
    }
  );
}

test("inspection failure prevents mutation", async () => {
  const f = fixture({
    inspectionFailure: true,
  });

  await assert.rejects(
    f.run(),
    /Synthetic inspection failure/
  );

  assert.equal(f.updateCalls(), 0);
});

test("pre-cancellation prevents all database work", async () => {
  const f = fixture();

  f.controller.abort();

  await assert.rejects(f.run());

  assert.equal(f.inspectionCalls(), 0);
  assert.equal(f.updateCalls(), 0);
});

test("cancellation during inspection prevents update", async () => {
  const f = fixture({
    cancelDuringInspection: true,
  });

  await assert.rejects(f.run());

  assert.equal(f.inspectionCalls(), 1);
  assert.equal(f.updateCalls(), 0);
});

test("synthetic transaction commits only after audit", async () => {
  const f = fixture();

  const result = await f.simulateTransaction();

  assert.deepEqual(
    f.events,
    ["begin", "inspect", "update", "audit", "commit"]
  );

  assert.equal(f.queueStatus(), "sent");
  assert.equal(result.commitConfirmed, false);

  assertNoTransmission(result);
});

test("synthetic audit failure rolls back queue correction", async () => {
  const f = fixture();

  await assert.rejects(
    f.simulateTransaction(true),
    /Synthetic audit failure/
  );

  assert.deepEqual(
    f.events,
    ["begin", "inspect", "update", "audit", "rollback"]
  );

  assert.equal(f.queueStatus(), "review");
});

test("synthetic update failure rolls back transaction", async () => {
  const f = fixture({
    updateFailure: true,
  });

  await assert.rejects(
    f.simulateTransaction(),
    /Synthetic update failure/
  );

  assert.deepEqual(
    f.events,
    ["begin", "inspect", "update", "rollback"]
  );

  assert.equal(f.queueStatus(), "review");
});

test("cancellation after update requires rollback", async () => {
  const f = fixture({
    cancelDuringUpdate: true,
  });

  await assert.rejects(
    f.simulateTransaction()
  );

  assert.deepEqual(
    f.events,
    ["begin", "inspect", "update", "rollback"]
  );

  assert.equal(f.queueStatus(), "review");
});
