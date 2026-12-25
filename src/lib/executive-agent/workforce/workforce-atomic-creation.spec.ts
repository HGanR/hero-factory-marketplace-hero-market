import assert from "node:assert/strict";
import { test } from "node:test";

import {
  persistWorkforceDraftAtomically,
  type WorkforceCreationStore,
  type WorkforceCreationTransaction,
} from "./workforce-atomic-creation";

const context = {
  agentId: "5a1f2026-0000-4000-8000-000000000001",
  adminUserId: 42,
  approvalId: "00000000-0000-4000-8000-000000000002",
};

const payload = {
  design: {
    name: "TROO AI Studios Receptionist",
    role: "Receptionist",
    purpose: "Assist studio visitors.",
    duties: [
      "Welcome visitors",
      "Explain studio services",
    ],
    runtimeType: "receptionist",
  },
};

type AgentRow = Parameters<
  WorkforceCreationTransaction["insertAgent"]
>[0];

type GovernanceRow = Parameters<
  WorkforceCreationTransaction["insertGovernance"]
>[0];

function fixture(
  failAt?: "agent" | "governance" | "commit"
) {
  const agents: AgentRow[] = [];
  const governance: GovernanceRow[] = [];
  const events: string[] = [];

  const store: WorkforceCreationStore = {
    async transaction<T>(
      work: (
        tx: WorkforceCreationTransaction
      ) => Promise<T>
    ): Promise<T> {
      events.push("begin");

      const stagedAgents: AgentRow[] = [];
      const stagedGovernance: GovernanceRow[] = [];

      try {
        const result = await work({
          async insertAgent(row) {
            events.push("insert-agent");

            if (failAt === "agent") {
              throw new Error("Agent insert failed.");
            }

            if (
              agents.some(
                item => item.id === row.id
              )
            ) {
              throw new Error("Duplicate agent.");
            }

            stagedAgents.push(row);
          },

          async insertGovernance(row) {
            events.push("insert-governance");

            if (failAt === "governance") {
              throw new Error("Governance insert failed.");
            }

            if (
              governance.some(
                item =>
                  item.agentId === row.agentId ||
                  item.creationApprovalId ===
                    row.creationApprovalId
              )
            ) {
              throw new Error("Duplicate governance.");
            }

            stagedGovernance.push(row);
          },
        });

        if (failAt === "commit") {
          throw new Error("Commit failed.");
        }

        agents.push(...stagedAgents);
        governance.push(...stagedGovernance);

        events.push("commit");

        return result;
      } catch (error) {
        events.push("rollback");
        throw error;
      }
    },
  };

  return { store, agents, governance, events };
}

test("creates both records in one transaction", async () => {
  const f = fixture();

  await persistWorkforceDraftAtomically(
    f.store, context, payload
  );

  assert.equal(f.agents.length, 1);
  assert.equal(f.governance.length, 1);

  assert.deepEqual(f.events, [
    "begin",
    "insert-agent",
    "insert-governance",
    "commit",
  ]);
});

test("preserves matching persistent identities", async () => {
  const f = fixture();

  await persistWorkforceDraftAtomically(
    f.store, context, payload
  );

  assert.equal(
    f.agents[0].id,
    f.governance[0].agentId
  );

  assert.equal(f.agents[0].id, context.agentId);
});

test("preserves authenticated ownership context", async () => {
  const f = fixture();

  await persistWorkforceDraftAtomically(
    f.store, context, payload
  );

  assert.equal(f.agents[0].userId, 42);
  assert.equal(f.governance[0].adminUserId, 42);
});

test("preserves creation approval identity", async () => {
  const f = fixture();

  await persistWorkforceDraftAtomically(
    f.store, context, payload
  );

  assert.equal(
    f.governance[0].creationApprovalId,
    context.approvalId
  );
});

test("creates only draft lifecycle records", async () => {
  const f = fixture();

  const result =
    await persistWorkforceDraftAtomically(
      f.store, context, payload
    );

  assert.equal(f.agents[0].status, "draft");
  assert.equal(
    f.governance[0].lifecycleStatus,
    "draft"
  );

  assert.equal(result.lifecycleStatus, "draft");
  assert.equal(result.revision, 1);
});

test("does not grant operational authority", async () => {
  const f = fixture();

  const result =
    await persistWorkforceDraftAtomically(
      f.store, context, payload
    );

  assert.equal(result.operationalAuthority, false);
  assert.equal(
    result.activationRequiresSeparateApproval,
    true
  );

  assert.equal(
    f.governance[0].activationApprovalId,
    null
  );

  assert.deepEqual(
    JSON.parse(f.agents[0].toolsJson).permissions,
    []
  );
});

for (const failure of [
  "agent", "governance", "commit",
] as const) {
  test(`propagates ${failure} failure for rollback`, async () => {
    const f = fixture(failure);

    await assert.rejects(
      persistWorkforceDraftAtomically(
        f.store, context, payload
      )
    );

    assert.equal(f.agents.length, 0);
    assert.equal(f.governance.length, 0);
    assert.equal(f.events.at(-1), "rollback");
    assert.equal(f.events.includes("commit"), false);
  });
}

test("rejects duplicate agent creation", async () => {
  const f = fixture();

  await persistWorkforceDraftAtomically(
    f.store, context, payload
  );

  await assert.rejects(
    persistWorkforceDraftAtomically(
      f.store, context, payload
    ),
    /Duplicate agent/
  );

  assert.equal(f.agents.length, 1);
  assert.equal(f.governance.length, 1);
});

test("rejects reuse of a creation approval", async () => {
  const f = fixture();

  await persistWorkforceDraftAtomically(
    f.store, context, payload
  );

  await assert.rejects(
    persistWorkforceDraftAtomically(
      f.store,
      {
        ...context,
        agentId:
          "5a1f2026-0000-4000-8000-000000000003",
      },
      payload
    ),
    /Duplicate governance/
  );

  assert.equal(f.agents.length, 1);
  assert.equal(f.governance.length, 1);
});

for (const owner of [
  0, -1, 1.5, NaN, Infinity, 2147483648,
]) {
  test(`rejects invalid owner: ${String(owner)}`, async () => {
    const f = fixture();

    await assert.rejects(
      persistWorkforceDraftAtomically(
        f.store,
        { ...context, adminUserId: owner },
        payload
      )
    );

    assert.deepEqual(f.events, []);
  });
}

test("rejects malformed approval before transaction", async () => {
  const f = fixture();

  await assert.rejects(
    persistWorkforceDraftAtomically(
      f.store,
      { ...context, approvalId: "invalid" },
      payload
    )
  );

  assert.deepEqual(f.events, []);
});

test("rejects identical agent and approval IDs", async () => {
  const f = fixture();

  await assert.rejects(
    persistWorkforceDraftAtomically(
      f.store,
      {
        ...context,
        approvalId: context.agentId,
      },
      payload
    )
  );

  assert.deepEqual(f.events, []);
});

test("rejects unauthorized creation fields", async () => {
  const f = fixture();

  await assert.rejects(
    persistWorkforceDraftAtomically(
      f.store,
      context,
      {
        ...payload,
        status: "active",
        permissions: ["write:agents"],
      }
    )
  );

  assert.deepEqual(f.events, []);
});

test("rejects executive runtime escalation", async () => {
  const f = fixture();

  await assert.rejects(
    persistWorkforceDraftAtomically(
      f.store,
      context,
      {
        design: {
          ...payload.design,
          runtimeType: "executive_admin",
        },
      }
    )
  );

  assert.deepEqual(f.events, []);
});

test("rejects injected execution authority", async () => {
  const f = fixture();

  await assert.rejects(
    persistWorkforceDraftAtomically(
      f.store,
      {
        ...context,
        operationalAuthority: true,
      },
      payload
    )
  );

  assert.deepEqual(f.events, []);
});
