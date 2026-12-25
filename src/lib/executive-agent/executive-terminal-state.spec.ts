import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  setExecutiveApprovalStatus,
  transitionPendingExecutiveApproval,
} from "./executive-agent-approvals-store";

function fixture(affectedRows = 1) {
  let writes = 0;
  let values: Record<string, unknown> = {};

  const db = {
    update() {
      writes++;
      return {
        set(input: Record<string, unknown>) {
          values = input;
          return {
            async where() {
              return [{ affectedRows }];
            },
          };
        },
      };
    },
  } as never;

  return {
    db,
    writes: () => writes,
    values: () => values,
  };
}

describe("Executive terminal approval states", () => {
  it("records successful execution with a timestamp", async () => {
    const f = fixture();

    await setExecutiveApprovalStatus(
      f.db, "approval-1", 11, "executed"
    );

    assert.equal(f.writes(), 1);
    assert.equal(f.values().status, "executed");
    assert.ok(f.values().executedAt instanceof Date);
  });

  it("records failed execution with a timestamp", async () => {
    const f = fixture();

    await setExecutiveApprovalStatus(
      f.db, "approval-1", 11, "failed"
    );

    assert.equal(f.values().status, "failed");
    assert.ok(f.values().executedAt instanceof Date);
  });

  for (const status of [
    "pending", "approved", "rejected"
  ] as const) {
    it(`rejects unrestricted transition to ${status}`, async () => {
      const f = fixture();

      await assert.rejects(
        () => setExecutiveApprovalStatus(
          f.db, "approval-1", 11, status
        ),
        /Invalid terminal approval transition/
      );

      assert.equal(f.writes(), 0);
    });
  }

  it("rejects invalid administrator identity", async () => {
    const f = fixture();

    await assert.rejects(() =>
      setExecutiveApprovalStatus(
        f.db, "approval-1", 0, "executed"
      )
    );

    assert.equal(f.writes(), 0);
  });

  it("rejects an empty approval identity", async () => {
    const f = fixture();

    await assert.rejects(() =>
      setExecutiveApprovalStatus(
        f.db, "", 11, "executed"
      )
    );

    assert.equal(f.writes(), 0);
  });

  it("rejects a missing completion timestamp", async () => {
    const f = fixture();

    await assert.rejects(() =>
      setExecutiveApprovalStatus(
        f.db, "approval-1", 11, "executed",
        { executedAt: null }
      )
    );

    assert.equal(f.writes(), 0);
  });

  it("rejects an invalid completion timestamp", async () => {
    const f = fixture();

    await assert.rejects(() =>
      setExecutiveApprovalStatus(
        f.db, "approval-1", 11, "executed",
        { executedAt: new Date(NaN) }
      )
    );

    assert.equal(f.writes(), 0);
  });

  it("reports completion conflicts without retrying", async () => {
    const f = fixture(0);

    await assert.rejects(
      () => setExecutiveApprovalStatus(
        f.db, "approval-1", 11, "executed"
      ),
      /Do not retry execution/
    );

    assert.equal(f.writes(), 1);
  });

  it("rejects unexpected multi-row completion", async () => {
    const f = fixture(2);

    await assert.rejects(() =>
      setExecutiveApprovalStatus(
        f.db, "approval-1", 11, "failed"
      )
    );

    assert.equal(f.writes(), 1);
  });

  it("preserves the pending rejection pathway", async () => {
    const f = fixture();

    assert.equal(
      await transitionPendingExecutiveApproval(
        f.db, "approval-1", 11, "rejected"
      ),
      true
    );

    assert.equal(f.values().status, "rejected");
  });

  it("rejects a pending transition conflict", async () => {
    const f = fixture(0);

    assert.equal(
      await transitionPendingExecutiveApproval(
        f.db, "approval-1", 11, "approved"
      ),
      false
    );
  });

  it("binds completion to the approved state and owner", () => {
    const src = readFileSync(
      new URL(
        "./executive-agent-approvals-store.ts",
        import.meta.url
      ),
      "utf8"
    );

    const body = src.slice(
      src.indexOf("export async function setExecutiveApprovalStatus"),
      src.indexOf("/** A pending action may be claimed")
    );

    assert.match(
      body,
      /eq\(executiveAgentApprovals\.id, id\)/
    );

    assert.match(
      body,
      /eq\(executiveAgentApprovals\.adminUserId, adminUserId\)/
    );

    assert.match(
      body,
      /eq\(executiveAgentApprovals\.status, "approved"\)/
    );

    assert.match(
      body,
      /isNull\(executiveAgentApprovals\.executedAt\)/
    );
  });

  it("excludes completed rows from pending claims", () => {
    const src = readFileSync(
      new URL(
        "./executive-agent-approvals-store.ts",
        import.meta.url
      ),
      "utf8"
    );

    const body = src.slice(
      src.indexOf(
        "export async function transitionPendingExecutiveApproval"
      )
    );

    assert.match(
      body,
      /eq\(executiveAgentApprovals\.status,"pending"\)/
    );

    assert.match(
      body,
      /isNull\(executiveAgentApprovals\.executedAt\)/
    );
  });
});
