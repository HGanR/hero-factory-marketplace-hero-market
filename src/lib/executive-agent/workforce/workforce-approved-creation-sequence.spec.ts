import test from "node:test";
import assert from "node:assert/strict";

import {
  collectWorkforceApprovedCreationEvidence,
  collectWorkforceCreationEvidence,
} from "./workforce-creation-sequence";

import {
  prepareWorkforceApprovalStatements,
} from "./workforce-approval-statements";

const context = {
  adminUserId: 1,
  agentId: "5a1f2026-0000-4000-8000-000000000001",
  auditId: "5a2f0000-0000-4000-8000-000000000002",
};

const payload = {
  design: {
    name: "Validation Agent",
    role: "Receptionist",
    purpose: "Assist visitors.",
    duties: ["Provide approved information."],
    runtimeType: "receptionist",
  },
};

const approval = {
  id: "5a2f0000-0000-4000-8000-000000000001",
  adminUserId: 1,
  proposedAction: "createWorkforceAgent",
  targetType: "workforce_creation",
  targetId: null,
  payloadJson: JSON.stringify(payload),
  status: "pending",
  executedAt: null,
};

function fixture(options: {
  failAt?: number;
  zeroAt?: number;
  failCommit?: boolean;
  failRollback?: boolean;
  failEnd?: boolean;
} = {}) {

  const events: string[] = [];

  const statements: {
    sql: string;
    parameters: readonly (string | number)[];
  }[] = [];

  const port = {
    async beginTransaction() {
      events.push("begin");
    },

    async execute(
      sql: string,
      parameters: readonly (string | number)[]
    ): Promise<readonly [unknown, unknown]> {

      statements.push({ sql, parameters });

      const index = statements.length;

      events.push(`execute-${index}`);

      if (options.failAt === index) {
        throw new Error("Simulated statement failure");
      }

      return [
        {
          affectedRows:
            options.zeroAt === index ? 0 : 1,
        },
        [],
      ];
    },

    async commit() {
      events.push("commit");

      if (options.failCommit) {
        throw new Error("Commit failure");
      }
    },

    async rollback() {
      events.push("rollback");

      if (options.failRollback) {
        throw new Error("Rollback failure");
      }
    },

    async end() {
      events.push("end");

      if (options.failEnd) {
        throw new Error("Cleanup failure");
      }
    },

    destroy() {
      events.push("destroy");
    },
  };

  return {
    port,
    events,
    statements,

    run(timeout = 5000) {
      return collectWorkforceApprovedCreationEvidence(
        port,
        context,
        approval,
        timeout
      );
    },
  };
}

test("all five statements precede commitment", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.outcome.status, "committed");

  assert.deepEqual(f.events, [
    "begin",
    "execute-1",
    "execute-2",
    "execute-3",
    "execute-4",
    "execute-5",
    "commit",
    "end",
  ]);
});

test("execution uses only the prepared SQL and parameters", async () => {
  const f = fixture();

  await f.run();

  const plan = prepareWorkforceApprovalStatements(
    context,
    approval
  );

  assert.deepEqual(
    f.statements,
    plan.statements.map(s => ({
      sql: s.sql,
      parameters: s.parameters,
    }))
  );
});

for (let index = 1; index <= 5; index++) {

  test(
    `zero affected rows at statement ${index} prevents commit`,
    async () => {
      const f = fixture({ zeroAt: index });

      const result = await f.run();

      assert.equal(result.outcome.status, "rejected");
      assert.equal(f.statements.length, index);
      assert.equal(f.events.includes("commit"), false);
      assert.ok(f.events.includes("rollback"));
      assert.ok(f.events.includes("end"));
    }
  );

  test(
    `exception at statement ${index} prevents commit`,
    async () => {
      const f = fixture({ failAt: index });

      const result = await f.run();

      assert.equal(result.outcome.status, "rejected");
      assert.equal(f.statements.length, index);
      assert.equal(f.events.includes("commit"), false);
      assert.ok(f.events.includes("rollback"));
    }
  );
}

test("invalid approval dispatches no SQL", async () => {
  const f = fixture();

  await assert.rejects(
    collectWorkforceApprovedCreationEvidence(
      f.port,
      context,
      { ...approval, status: "executed" }
    )
  );

  assert.deepEqual(f.events, []);
});

test("foreign owner dispatches no SQL", async () => {
  const f = fixture();

  await assert.rejects(
    collectWorkforceApprovedCreationEvidence(
      f.port,
      context,
      { ...approval, adminUserId: 2 }
    )
  );

  assert.deepEqual(f.events, []);
});

test("commit uncertainty requires reconciliation", async () => {
  const f = fixture({ failCommit: true });

  const result = await f.run();

  assert.equal(result.outcome.status, "indeterminate");
  assert.equal(result.outcome.committed, null);
  assert.equal(result.outcome.reconciliationRequired, true);
  assert.equal(result.outcome.automaticRetryAllowed, false);
  assert.equal(f.events.includes("rollback"), false);
  assert.ok(f.events.includes("destroy"));
});

test("audit failure with failed rollback remains uncertain", async () => {
  const f = fixture({
    failAt: 5,
    failRollback: true,
  });

  const result = await f.run();

  assert.equal(result.outcome.status, "indeterminate");
  assert.equal(f.events.includes("commit"), false);
  assert.ok(f.events.includes("destroy"));
});

test("cleanup failure preserves acknowledged commitment", async () => {
  const f = fixture({ failEnd: true });

  const result = await f.run();

  assert.equal(
    result.outcome.status,
    "committed-cleanup-failed"
  );

  assert.equal(result.outcome.committed, true);
});

test("execution port cannot be reused across creation paths", async () => {
  const f = fixture();

  await f.run();

  await assert.rejects(
    collectWorkforceCreationEvidence(
      f.port,
      {
        agentId: context.agentId,
        adminUserId: context.adminUserId,
        approvalId: approval.id,
      },
      payload
    )
  );

  assert.equal(
    f.events.filter(e => e === "begin").length,
    1
  );
});

test("ordinary creation port cannot later execute approval path", async () => {
  const f = fixture();

  await collectWorkforceCreationEvidence(
    f.port,
    {
      agentId: context.agentId,
      adminUserId: context.adminUserId,
      approvalId: approval.id,
    },
    payload
  );

  await assert.rejects(f.run());

  assert.equal(
    f.events.filter(e => e === "begin").length,
    1
  );
});

test("concurrent approval execution has one local port owner", async () => {
  const f = fixture();

  const results = await Promise.allSettled(
    Array.from({ length: 20 }, () => f.run())
  );

  assert.equal(
    results.filter(r => r.status === "fulfilled").length,
    1
  );

  assert.equal(f.statements.length, 5);
});

for (let index = 1; index <= 5; index++) {

  test(
    `late response at statement ${index} cannot continue execution`,
    async () => {

      const f = fixture();

      const original = f.port.execute.bind(f.port);

      let dispatches = 0;

      let resolve!: (
        value: readonly [unknown, unknown]
      ) => void;

      const pending = new Promise<
        readonly [unknown, unknown]
      >(yes => {
        resolve = yes;
      });

      f.port.execute = async (sql, parameters) => {
        dispatches++;

        if (dispatches === index) {
          f.events.push("stalled");
          return pending;
        }

        return original(sql, parameters);
      };

      const result = await f.run(20);

      assert.equal(
        result.outcome.status,
        "indeterminate"
      );

      assert.equal(dispatches, index);
      assert.ok(f.events.includes("destroy"));

      resolve([{ affectedRows: 1 }, []]);

      await new Promise<void>(yes => {
        setImmediate(yes);
      });

      assert.equal(dispatches, index);
      assert.equal(f.events.includes("commit"), false);
      assert.equal(f.events.includes("rollback"), false);
    }
  );
}

test("successful execution evidence grants no authority", async () => {
  const f = fixture();

  const result = await f.run();

  assert.equal(result.operationalAuthority, false);
  assert.equal(result.credentialIssuanceAuthorized, false);
  assert.equal(result.activationRequiresSeparateApproval, true);
  assert.equal(result.outcome.automaticRetryAllowed, false);
  assert.ok(Object.isFrozen(result));
});

test("reviewed payload is snapshotted before execution", async () => {
  const f = fixture();

  const mutableApproval = { ...approval };

  const pending =
    collectWorkforceApprovedCreationEvidence(
      f.port,
      context,
      mutableApproval
    );

  mutableApproval.payloadJson = "{}";

  await pending;

  assert.equal(
    f.statements[0].parameters[2],
    approval.payloadJson
  );

  assert.equal(
    f.statements[3].parameters[2],
    approval.payloadJson
  );
});
