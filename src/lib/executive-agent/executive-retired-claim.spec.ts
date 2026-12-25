import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";

import {
  claimExecutiveApproval,
  transitionPendingExecutiveApproval,
} from "./executive-agent-approvals-store";

function fixture() {
  let accesses = 0;
  const db = new Proxy({}, {
    get() {
      accesses++;
      throw new Error("Unauthorized storage access.");
    },
  }) as never;

  return { db, accesses: () => accesses };
}

describe("Retired executive approval authority", () => {
  it("blocks the legacy claim without database access", async () => {
    const f = fixture();
    assert.equal(
      await claimExecutiveApproval(f.db, "approval-1", 11),
      false
    );
    assert.equal(f.accesses(), 0);
  });

  it("blocks concurrent legacy claims", async () => {
    const f = fixture();

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        claimExecutiveApproval(f.db, "approval-1", 11)
      )
    );

    assert.ok(results.every(result => result === false));
    assert.equal(f.accesses(), 0);
  });

  it("blocks direct pending-to-approved transitions", async () => {
    const f = fixture();

    assert.equal(
      await transitionPendingExecutiveApproval(
        f.db, "approval-1", 11, "approved"
      ),
      false
    );

    assert.equal(f.accesses(), 0);
  });

  for (const status of [
    "pending", "executed", "failed", "unknown"
  ]) {
    it("blocks invalid transition: " + status, async () => {
      const f = fixture();

      assert.equal(
        await transitionPendingExecutiveApproval(
          f.db, "approval-1", 11, status as never
        ),
        false
      );

      assert.equal(f.accesses(), 0);
    });
  }

  for (const owner of [0, -1, NaN, 1.5]) {
    it("blocks invalid rejection owner: " + owner, async () => {
      const f = fixture();

      assert.equal(
        await transitionPendingExecutiveApproval(
          f.db, "approval-1", owner, "rejected"
        ),
        false
      );

      assert.equal(f.accesses(), 0);
    });
  }

  it("blocks empty rejection identity", async () => {
    const f = fixture();

    assert.equal(
      await transitionPendingExecutiveApproval(
        f.db, "", 11, "rejected"
      ),
      false
    );

    assert.equal(f.accesses(), 0);
  });

  it("preserves owner-scoped conditional rejection", () => {
    const source = readFileSync(
      new URL("./executive-agent-approvals-store.ts", import.meta.url),
      "utf8"
    );

    const body = source.slice(
      source.indexOf("export async function transitionPendingExecutiveApproval")
    );

    assert.match(body, /status !== "rejected"/);
    assert.match(body, /\.set\(\{status: "rejected"\}\)/);
    assert.match(body, /eq\(executiveAgentApprovals\.adminUserId,adminUserId\)/);
    assert.match(body, /eq\(executiveAgentApprovals\.status,"pending"\)/);
    assert.match(body, /isNull\(executiveAgentApprovals\.executedAt\)/);
    assert.match(body, /affectedRows === 1/);
  });
});
