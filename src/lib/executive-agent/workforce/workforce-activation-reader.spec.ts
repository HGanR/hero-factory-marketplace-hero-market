import assert from "node:assert/strict";
import { test } from "node:test";

import { MySqlDialect } from "drizzle-orm/mysql-core";

import {
  readWorkforceActivationEvidence,
} from "./workforce-activation-reader";

import {
  WORKFORCE_ACTIVATION_ACTION,
  WORKFORCE_ACTIVATION_TARGET,
} from "./workforce-activation-evidence";

const agentId =
  "5a1f2026-0000-4000-8000-000000000001";

const governance = {
  agentId,
  adminUserId: 1,
  creationApprovalId:
    "00000000-0000-4000-8000-000000000002",
  activationApprovalId:
    "00000000-0000-4000-8000-000000000003",
  lifecycleStatus: "active",
  revision: 5,
};

const approval = {
  id: governance.activationApprovalId,
  adminUserId: 1,
  proposedAction: WORKFORCE_ACTIVATION_ACTION,
  targetType: WORKFORCE_ACTIVATION_TARGET,
  targetId: agentId,
  payloadJson: JSON.stringify({
    agentId,
    expectedRevision: 4,
    activationRevision: 5,
  }),
  status: "executed",
  createdAt: new Date("2026-12-24T12:00:00Z"),
  executedAt: new Date("2026-12-24T12:01:00Z"),
};

function fixture(
  rows: unknown[],
  unavailable = false
) {
  const events: string[] = [];
  const queries: unknown[] = [];
  const dialect = new MySqlDialect();

  const db = {
    select(fields: Record<string, unknown>) {
      events.push("select");

      queries.push(
        dialect.sqlToQuery(fields.payloadJson as never)
      );

      return {
        from() {
          events.push("from");

          return {
            where(condition: unknown) {
              events.push("where");

              queries.push(
                dialect.sqlToQuery(condition as never)
              );

              return {
                async limit(count: number) {
                  events.push(`limit:${count}`);

                  if (unavailable) {
                    throw new Error(
                      "Private database failure"
                    );
                  }

                  return rows;
                },
              };
            },
          };
        },
      };
    },
  };

  return {
    events,
    queries,
    execute(raw: unknown = governance) {
      return readWorkforceActivationEvidence(
        db as never,
        raw
      );
    },
  };
}

test("verifies persisted matching evidence", async () => {
  const f = fixture([approval]);

  assert.deepEqual(await f.execute(), {
    verified: true,
    reason: "activation-evidence-verified",
  });
});

test("uses one bounded approval lookup", async () => {
  const f = fixture([approval]);

  await f.execute();

  assert.deepEqual(f.events, [
    "select",
    "from",
    "where",
    "limit:2",
  ]);
});

test("scopes query to exact approval and owner", async () => {
  const f = fixture([approval]);

  await f.execute();

  const query = f.queries[1] as {
    sql: string;
    params: unknown[];
  };

  assert.match(query.sql, /adminUserId/);
  assert.match(query.sql, /proposedAction/);
  assert.match(query.sql, /targetType/);
  assert.match(query.sql, /targetId/);
  assert.match(query.sql, /status/);

  assert.ok(
    query.params.includes(
      governance.activationApprovalId
    )
  );

  assert.ok(query.params.includes(1));
  assert.ok(query.params.includes(agentId));
  assert.ok(query.params.includes("executed"));

  assert.ok(
    query.params.includes(
      WORKFORCE_ACTIVATION_ACTION
    )
  );

  assert.ok(
    query.params.includes(
      WORKFORCE_ACTIVATION_TARGET
    )
  );
});

test("bounds payload size at database boundary", async () => {
  const f = fixture([approval]);

  await f.execute();

  const query = f.queries[0] as {
    sql: string;
  };

  assert.match(query.sql, /OCTET_LENGTH/i);
  assert.match(query.sql, /4096/);
  assert.match(query.sql, /ELSE NULL/i);
});

test("denies missing approval", async () => {
  const f = fixture([]);

  assert.equal(
    (await f.execute()).verified,
    false
  );
});

test("denies ambiguous approval", async () => {
  const f = fixture([approval, approval]);

  assert.equal(
    (await f.execute()).verified,
    false
  );
});

for (const [name, patch] of [
  ["wrong owner", { adminUserId: 2 }],
  ["wrong action", { proposedAction: "createTodo" }],
  ["wrong target type", { targetType: "platform" }],
  ["wrong target", { targetId: governance.creationApprovalId }],
  ["wrong approval", { id: governance.creationApprovalId }],
  ["pending approval", { status: "pending" }],
  ["unexecuted approval", { executedAt: null }],
  ["oversized payload", { payloadJson: null }],
  ["malformed payload", { payloadJson: "{" }],
  ["stale revision", {
    payloadJson: JSON.stringify({
      agentId,
      expectedRevision: 3,
      activationRevision: 4,
    }),
  }],
] as const) {
  test(`denies ${name}`, async () => {
    const f = fixture([{
      ...approval,
      ...patch,
    }]);

    assert.equal(
      (await f.execute()).verified,
      false
    );
  });
}

test("rejects inactive governance before retrieval", async () => {
  const f = fixture([approval]);

  assert.equal(
    (await f.execute({
      ...governance,
      lifecycleStatus: "draft",
    })).verified,
    false
  );

  assert.deepEqual(f.events, []);
});

test("rejects reused approval before retrieval", async () => {
  const f = fixture([approval]);

  assert.equal(
    (await f.execute({
      ...governance,
      activationApprovalId:
        governance.creationApprovalId,
    })).verified,
    false
  );

  assert.deepEqual(f.events, []);
});

test("rejects injected authority before retrieval", async () => {
  const f = fixture([approval]);

  assert.equal(
    (await f.execute({
      ...governance,
      bypassApproval: true,
    })).verified,
    false
  );

  assert.deepEqual(f.events, []);
});

test("denies unavailable database without leaking errors", async () => {
  const f = fixture([], true);

  assert.deepEqual(await f.execute(), {
    verified: false,
    reason: "activation-evidence-unavailable",
  });
});
