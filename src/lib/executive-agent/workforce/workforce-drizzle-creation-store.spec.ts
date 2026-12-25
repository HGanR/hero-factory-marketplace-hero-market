import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createWorkforceDrizzleCreationStore,
} from "./workforce-drizzle-creation-store";

import {
  persistWorkforceDraftAtomically,
} from "./workforce-atomic-creation";

import { aiAgents } from "@/lib/db/schema";

import {
  skipperWorkforceGovernance,
} from "./workforce-governance-schema";

type Db = Parameters<
  typeof createWorkforceDrizzleCreationStore
>[0];

const context = {
  agentId: "5a1f2026-0000-4000-8000-000000000001",
  adminUserId: 42,
  approvalId: "00000000-0000-4000-8000-000000000002",
};

const payload = {
  design: {
    name: "Studio Receptionist",
    role: "Receptionist",
    purpose: "Assist studio visitors.",
    duties: ["Welcome visitors"],
    runtimeType: "receptionist",
  },
};

function fixture(options: {
  agentAffectedRows?: number;
  governanceAffectedRows?: number;
  failAgent?: boolean;
  failGovernance?: boolean;
  failCommit?: boolean;
} = {}) {
  const events: string[] = [];

  const committed: Array<{
    table: unknown;
    row: unknown;
  }> = [];

  const db = {
    async transaction<T>(
      work: (tx: unknown) => Promise<T>
    ): Promise<T> {
      events.push("begin");

      const staged: typeof committed = [];

      try {
        const result = await work({
          insert(table: unknown) {
            return {
              async values(row: unknown) {
                const isAgent = table === aiAgents;

                assert.ok(
                  isAgent ||
                  table === skipperWorkforceGovernance
                );

                events.push(
                  isAgent
                    ? "insert-agent"
                    : "insert-governance"
                );

                if (
                  (isAgent && options.failAgent) ||
                  (!isAgent && options.failGovernance)
                ) {
                  throw new Error("Insertion failed.");
                }

                const affectedRows = isAgent
                  ? options.agentAffectedRows ?? 1
                  : options.governanceAffectedRows ?? 1;

                if (affectedRows === 1) {
                  staged.push({ table, row });
                }

                return [{ affectedRows }];
              },
            };
          },
        });

        if (options.failCommit) {
          throw new Error("Commit failed.");
        }

        committed.push(...staged);
        events.push("commit");

        return result;
      } catch (error) {
        events.push("rollback");
        throw error;
      }
    },
  } as unknown as Db;

  const store =
    createWorkforceDrizzleCreationStore(db);

  return {
    events,
    committed,
    execute: () =>
      persistWorkforceDraftAtomically(
        store, context, payload
      ),
  };
}

test("uses one database transaction", async () => {
  const f = fixture();

  await f.execute();

  assert.deepEqual(f.events, [
    "begin",
    "insert-agent",
    "insert-governance",
    "commit",
  ]);
});

test("uses existing agent and governance tables", async () => {
  const f = fixture();

  await f.execute();

  assert.equal(f.committed.length, 2);
  assert.equal(f.committed[0].table, aiAgents);
  assert.equal(
    f.committed[1].table,
    skipperWorkforceGovernance
  );
});

test("preserves the committed draft result", async () => {
  const f = fixture();

  const result = await f.execute();

  assert.equal(result.agentId, context.agentId);
  assert.equal(result.lifecycleStatus, "draft");
  assert.equal(result.operationalAuthority, false);
});

test("rejects an unconfirmed agent insertion", async () => {
  const f = fixture({ agentAffectedRows: 0 });

  await assert.rejects(
    f.execute(),
    /agent insertion was not confirmed/
  );

  assert.deepEqual(f.events, [
    "begin",
    "insert-agent",
    "rollback",
  ]);

  assert.equal(f.committed.length, 0);
});

test("rejects an unconfirmed governance insertion", async () => {
  const f = fixture({
    governanceAffectedRows: 0,
  });

  await assert.rejects(
    f.execute(),
    /governance insertion was not confirmed/
  );

  assert.equal(f.committed.length, 0);
  assert.equal(f.events.at(-1), "rollback");
});

test("rejects unexpected agent affected-row counts", async () => {
  const f = fixture({ agentAffectedRows: 2 });

  await assert.rejects(f.execute());

  assert.equal(f.committed.length, 0);
});

test("rejects unexpected governance affected-row counts", async () => {
  const f = fixture({
    governanceAffectedRows: 2,
  });

  await assert.rejects(f.execute());

  assert.equal(f.committed.length, 0);
});

for (const failure of [
  "failAgent",
  "failGovernance",
  "failCommit",
] as const) {
  test(`propagates ${failure} without reporting success`, async () => {
    const f = fixture({ [failure]: true });

    await assert.rejects(f.execute());

    assert.equal(f.committed.length, 0);
    assert.equal(f.events.at(-1), "rollback");
    assert.equal(f.events.includes("commit"), false);
  });
}
