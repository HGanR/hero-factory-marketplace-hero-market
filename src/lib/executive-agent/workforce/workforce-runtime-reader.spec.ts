import assert from "node:assert/strict";
import { test } from "node:test";

import {
  readWorkforceRuntimeAuthority,
} from "./workforce-runtime-reader";

import { aiAgents } from "@/lib/db/schema";

import {
  skipperWorkforceGovernance,
} from "./workforce-governance-schema";

type Db = Parameters<
  typeof readWorkforceRuntimeAuthority
>[0];

const identity = {
  agentId: "00000000-0000-4000-8000-000000000001",
  adminUserId: 42,
};

const governance = {
  ...identity,
  creationApprovalId:
    "00000000-0000-4000-8000-000000000002",
  activationApprovalId:
    "00000000-0000-4000-8000-000000000003",
  lifecycleStatus: "active",
  revision: 5,
};

const legacy = {
  agentId: identity.agentId,
  ownerId: identity.adminUserId,
  governance: null,
};

function fixture(
  rows: unknown[],
  unavailable = false
) {
  const events: string[] = [];

  const db = {
    select() {
      events.push("select");

      return {
        from(table: unknown) {
          assert.equal(table, aiAgents);
          events.push("agent-table");

          return {
            leftJoin(table: unknown) {
              assert.equal(
                table,
                skipperWorkforceGovernance
              );

              events.push("governance-table");

              return {
                where() {
                  events.push("where");

                  return {
                    async limit(limit: number) {
                      assert.equal(limit, 2);
                      events.push("limit");

                      if (unavailable) {
                        throw new Error(
                          "Private database error"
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
    },
  } as unknown as Db;

  return {
    db,
    events,
    execute: (scope: unknown = identity) =>
      readWorkforceRuntimeAuthority(db, scope),
  };
}

test("uses one bounded joined lookup", async () => {
  const f = fixture([legacy]);

  await f.execute();

  assert.deepEqual(f.events, [
    "select",
    "agent-table",
    "governance-table",
    "where",
    "limit",
  ]);
});

test("defers confirmed legacy agents to existing policy", async () => {
  const f = fixture([legacy]);

  assert.equal(
    (await f.execute()).decision,
    "defer-to-existing-policy"
  );
});

test("denies missing agent records", async () => {
  const f = fixture([]);

  assert.equal(
    (await f.execute()).decision,
    "deny"
  );
});

test("denies ambiguous agent records", async () => {
  const f = fixture([legacy, legacy]);

  assert.equal(
    (await f.execute()).decision,
    "deny"
  );
});

test("denies mismatched persistent ownership", async () => {
  const f = fixture([
    { ...legacy, ownerId: 43 },
  ]);

  assert.equal(
    (await f.execute()).decision,
    "deny"
  );
});

test("denies mismatched persistent identity", async () => {
  const f = fixture([
    { ...legacy, agentId: "another-agent" },
  ]);

  assert.equal(
    (await f.execute()).decision,
    "deny"
  );
});

test("denies malformed governance", async () => {
  const f = fixture([
    { ...legacy, governance: {} },
  ]);

  assert.equal(
    (await f.execute()).decision,
    "deny"
  );
});

test("denies undefined governance rather than treating it as legacy", async () => {
  const f = fixture([
    { ...legacy, governance: undefined },
  ]);

  assert.equal(
    (await f.execute()).decision,
    "deny"
  );
});

for (const lifecycleStatus of [
  "draft",
  "training",
  "examination",
  "ready",
  "suspended",
  "retired",
]) {
  test(`denies governed ${lifecycleStatus} agent`, async () => {
    const f = fixture([
      {
        ...legacy,
        governance: {
          ...governance,
          lifecycleStatus,
        },
      },
    ]);

    assert.equal(
      (await f.execute()).decision,
      "deny"
    );
  });
}

test("blocks active agents until approval verification exists", async () => {
  const f = fixture([
    { ...legacy, governance },
  ]);

  assert.deepEqual(await f.execute(), {
    decision: "deny",
    reason: "activation-verification-pending",
  });
});

test("denies unavailable database without exposing errors", async () => {
  const f = fixture([], true);

  assert.deepEqual(await f.execute(), {
    decision: "deny",
    reason: "governance-unavailable",
  });
});

test("rejects invalid ownership before database access", async () => {
  const f = fixture([legacy]);

  assert.equal(
    (await f.execute({
      ...identity,
      adminUserId: 0,
    })).decision,
    "deny"
  );

  assert.deepEqual(f.events, []);
});

test("rejects injected authority before database access", async () => {
  const f = fixture([legacy]);

  assert.equal(
    (await f.execute({
      ...identity,
      operationalAuthority: true,
    })).decision,
    "deny"
  );

  assert.deepEqual(f.events, []);
});

test("denies reserved workforce identity without governance", async () => {
  const agentId =
    "5a1f2026-0000-4000-8000-000000000001";

  const f = fixture([
    {
      ...legacy,
      agentId,
      governance: null,
    },
  ]);

  assert.deepEqual(
    await f.execute({
      ...identity,
      agentId,
    }),
    {
      decision: "deny",
      reason: "reserved-identity-governance-missing",
    }
  );
});

test("denies uppercase reserved identity without governance", async () => {
  const agentId =
    "5A1F2026-0000-4000-8000-000000000001";

  const f = fixture([
    {
      ...legacy,
      agentId,
      governance: null,
    },
  ]);

  assert.equal(
    (await f.execute({
      ...identity,
      agentId,
    })).decision,
    "deny"
  );
});

test("rejects malformed reserved identity before database access", async () => {
  const f = fixture([]);

  assert.deepEqual(
    await f.execute({
      ...identity,
      agentId: "5a1f2026-invalid",
    }),
    {
      decision: "deny",
      reason: "invalid-reserved-identity",
    }
  );

  assert.deepEqual(f.events, []);
});

test("rejects padded reserved identity before database access", async () => {
  const f = fixture([]);

  assert.equal(
    (await f.execute({
      ...identity,
      agentId: " 5A1F2026-invalid ",
    })).decision,
    "deny"
  );

  assert.deepEqual(f.events, []);
});

test("reserved active agent still requires persisted approval verification", async () => {
  const agentId =
    "5a1f2026-0000-4000-8000-000000000001";

  const f = fixture([
    {
      ...legacy,
      agentId,
      governance: {
        ...governance,
        agentId,
      },
    },
  ]);

  assert.deepEqual(
    await f.execute({
      ...identity,
      agentId,
    }),
    {
      decision: "deny",
      reason: "activation-verification-pending",
    }
  );
});
