import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  buildWorkforceAgentInsert,
} from "./workforce-agent-persistence";

import {
  buildInitialWorkforceGovernance,
} from "./workforce-governance-lifecycle";

import {
  persistWorkforceDraftAtomically,
} from "./workforce-atomic-creation";

const ordinary =
  "00000000-0000-4000-8000-000000000001";

const governed =
  "5a1f2026-0000-4000-8000-000000000001";

const approval =
  "00000000-0000-4000-8000-000000000002";

const payload = {
  design: {
    name: "Building Receptionist",
    role: "Receptionist",
    purpose: "Provide approved visitor information.",
    duties: ["Answer approved visitor questions."],
    runtimeType: "receptionist",
  },
};

for (const agentId of [
  ordinary,
  governed.toUpperCase(),
  ` ${governed}`,
  "5a1f2026-invalid",
]) {
  test(`agent persistence rejects ${agentId}`, () => {
    assert.throws(() =>
      buildWorkforceAgentInsert(
        { agentId, adminUserId: 1 },
        payload
      )
    );
  });

  test(`governance creation rejects ${agentId}`, () => {
    assert.throws(() =>
      buildInitialWorkforceGovernance({
        agentId,
        adminUserId: 1,
        creationApprovalId: approval,
      })
    );
  });

  test(`atomic creation rejects ${agentId} before transaction`, async () => {
    let transactions = 0;

    const store = {
      async transaction<T>(): Promise<T> {
        transactions++;
        throw new Error("Unexpected transaction");
      },
    };

    await assert.rejects(() =>
      persistWorkforceDraftAtomically(
        store,
        {
          agentId,
          adminUserId: 1,
          approvalId: approval,
        },
        payload
      )
    );

    assert.equal(transactions, 0);
  });
}

function section(path: string, marker: string) {
  const source = readFileSync(path, "utf8");
  const start = source.indexOf(marker);

  assert.ok(start >= 0);
  return source.slice(start);
}

function precedes(
  source: string,
  first: string,
  second: string
) {
  const a = source.indexOf(first);
  const b = source.indexOf(second);

  assert.ok(a >= 0, `Missing: ${first}`);
  assert.ok(b >= 0, `Missing: ${second}`);
  assert.ok(a < b);
}

test("ordinary AI Agency uses separated allocation", () => {
  const source = section(
    "src/app/api/app/agents/route.ts",
    "export async function POST("
  );

  precedes(
    source,
    "const id = createOrdinaryAgentId();",
    ".insert(aiAgents)"
  );
});

test("specialized executive agents use separated allocation", () => {
  const source = section(
    "src/lib/executive-agent/executive-action-executors.ts",
    "async function runCreateSpecializedAgent("
  );

  precedes(
    source,
    "const id = createOrdinaryAgentId();",
    ".insert(aiAgents)"
  );
});

test("administrative NPC creation rejects reserved identities", () => {
  const source = section(
    "src/app/api/admin/troo-world/npcs/route.ts",
    "export async function POST("
  );

  precedes(
    source,
    "assertOrdinaryCreationIdentity(npcId);",
    ".insert(oasisNpcs)"
  );
});

test("shared NPC creation validates before database access", () => {
  const source = section(
    "src/lib/npc/db.ts",
    "export async function createNpc("
  );

  precedes(
    source,
    "assertOrdinaryCreationIdentity(input.npcId);",
    "await getDb()"
  );
});

test("canonical governed identity remains accepted", () => {
  const row = buildInitialWorkforceGovernance({
    agentId: governed,
    adminUserId: 1,
    creationApprovalId: approval,
  });

  assert.equal(row.agentId, governed);
  assert.equal(row.lifecycleStatus, "draft");
  assert.equal(row.activationApprovalId, null);
});


test("valid governed design passes persistence validation", () => {
  const row = buildWorkforceAgentInsert(
    { agentId: governed, adminUserId: 1 },
    payload
  );

  assert.equal(row.id, governed);
  assert.equal(row.userId, 1);
  assert.equal(row.status, "draft");
});

test("valid governed design reaches atomic transaction", async () => {
  let transactions = 0;
  let agents = 0;
  let governance = 0;

  const store = {
    async transaction<T>(
      work: (tx: {
        insertAgent: (
          row: ReturnType<typeof buildWorkforceAgentInsert>
        ) => Promise<void>;
        insertGovernance: (
          row: ReturnType<typeof buildInitialWorkforceGovernance>
        ) => Promise<void>;
      }) => Promise<T>
    ): Promise<T> {
      transactions++;

      return work({
        async insertAgent(row) {
          assert.equal(row.id, governed);
          assert.equal(row.status, "draft");
          agents++;
        },
        async insertGovernance(row) {
          assert.equal(row.agentId, governed);
          assert.equal(row.lifecycleStatus, "draft");
          governance++;
        },
      });
    },
  };

  const result = await persistWorkforceDraftAtomically(
    store,
    {
      agentId: governed,
      adminUserId: 1,
      approvalId: approval,
    },
    payload
  );

  assert.equal(result.agentId, governed);
  assert.equal(result.operationalAuthority, false);
  assert.equal(transactions, 1);
  assert.equal(agents, 1);
  assert.equal(governance, 1);
});
