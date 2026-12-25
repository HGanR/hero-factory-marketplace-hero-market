import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";

import {
  executeOperationalRollback,
} from "./operational-rollback-engine";

function fixture() {
  let accesses = 0;

  const db = new Proxy({}, {
    get() {
      accesses++;
      throw new Error("Rollback must not access storage.");
    },
  }) as never;

  return {
    db,
    accesses: () => accesses,
  };
}

const input = {
  adminUserId: 11,
  proposedAction: "delegateOperationalTask",
  payloadJson: JSON.stringify({ taskId: "task-1" }),
  executionAuditId: "audit-1",
  rationale: "Security validation",
};

describe("Operational rollback containment", () => {
  for (const action of [
    "delegateOperationalTask",
    "escalateOperationalTask",
    "createTodo",
    "createSpecializedAgent",
    "createSiteBuilderTask",
    "assignFollowUp",
    "sendMemberOutreachEmail",
    "unknownAction",
  ]) {
    it("blocks rollback of " + action, async () => {
      const f = fixture();

      const result = await executeOperationalRollback(
        f.db,
        { ...input, proposedAction: action }
      );

      assert.equal(result.ok, false);
      assert.equal(result.partial, false);
      assert.match(result.message, /temporarily disabled/);
      assert.equal(f.accesses(), 0);
    });
  }

  it("blocks repeated rollback requests", async () => {
    const f = fixture();

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        executeOperationalRollback(f.db, input)
      )
    );

    assert.ok(results.every(result => !result.ok));
    assert.equal(f.accesses(), 0);
  });

  it("blocks malformed execution payloads", async () => {
    const f = fixture();

    const result = await executeOperationalRollback(
      f.db,
      { ...input, payloadJson: "invalid-json" }
    );

    assert.equal(result.ok, false);
    assert.equal(f.accesses(), 0);
  });

  it("blocks requests without valid administrator identity", async () => {
    const f = fixture();

    const result = await executeOperationalRollback(
      f.db,
      { ...input, adminUserId: 0 }
    );

    assert.equal(result.ok, false);
    assert.equal(f.accesses(), 0);
  });

  it("preserves rollback strategy information", async () => {
    const f = fixture();

    const result = await executeOperationalRollback(f.db, input);

    assert.equal(result.rollbackStrategy.kind, "coordination_revert");
    assert.equal(result.ok, false);
  });

  it("contains no operational database mutation", () => {
    const source = readFileSync(
      new URL("./operational-rollback-engine.ts", import.meta.url),
      "utf8"
    );

    assert.doesNotMatch(
      source,
      /\.update\(|\.delete\(|\.insert\(|\.select\(/
    );

    assert.doesNotMatch(source, /revertTaskCoordination/);
  });
});
