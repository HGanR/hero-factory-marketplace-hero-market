import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL(
    "./executive-persisted-authority.ts",
    import.meta.url
  ),
  "utf8"
);

describe("Executive persisted execution authority", () => {
  it("restricts the gateway to server-side execution", () => {
    assert.match(source, /import "server-only"/);
  });

  it("maintains a private authority boundary", () => {
    assert.match(
      source,
      /const boundary = createExecutionAuthorityBoundary/
    );

    assert.doesNotMatch(
      source,
      /export const boundary/
    );
  });

  it("snapshots the reviewed approval", () => {
    assert.match(
      source,
      /Object\.freeze\(\{\s*\.\.\.input\.reviewedApproval/
    );
  });

  it("rejects a mismatched reviewed owner", () => {
    assert.match(
      source,
      /reviewed\.adminUserId !== input\.adminUserId/
    );
  });

  it("requires the reviewed approval to be pending", () => {
    assert.match(
      source,
      /reviewed\.status !== "pending"/
    );
  });

  it("retrieves the persisted approval", () => {
    assert.match(
      source,
      /\.select\(\)[\s\S]*?\.from\(executiveAgentApprovals\)/
    );
  });

  it("limits retrieval to one record", () => {
    assert.match(source, /\.limit\(1\)/);
  });

  it("checks persisted approval ownership", () => {
    assert.match(
      source,
      /row\.adminUserId !== reviewed\.adminUserId/
    );
  });

  it("checks the reviewed action against persistence", () => {
    assert.match(
      source,
      /row\.proposedAction !== reviewed\.proposedAction/
    );
  });

  it("checks the reviewed target against persistence", () => {
    assert.match(
      source,
      /row\.targetType !== reviewed\.targetType/
    );

    assert.match(
      source,
      /row\.targetId !== reviewed\.targetId/
    );
  });

  it("rejects a changed reviewed payload", () => {
    assert.match(
      source,
      /row\.payloadJson !== reviewed\.payloadJson/
    );
  });

  it("rejects previously executed records", () => {
    assert.match(
      source,
      /row\.executedAt !== null/
    );

    assert.match(
      source,
      /isNull\(executiveAgentApprovals\.executedAt\)/
    );
  });

  it("uses a conditional pending-state update", () => {
    assert.match(
      source,
      /\.set\(\{ status: "approved" \}\)/
    );

    assert.match(
      source,
      /eq\(executiveAgentApprovals\.status, "pending"\)/
    );
  });

  it("binds the claim to the approval identity", () => {
    assert.match(
      source,
      /eq\(executiveAgentApprovals\.id, approval\.id\)/
    );
  });

  it("uses binary comparison for the action", () => {
    assert.match(
      source,
      /BINARY \$\{executiveAgentApprovals\.proposedAction\}\s*= BINARY \$\{approval\.proposedAction\}/
    );
  });

  it("uses null-safe binary comparison for targets", () => {
    for (const field of ["targetType", "targetId"]) {
      assert.ok(
        source.includes(
          "BINARY ${executiveAgentApprovals." + field + "}"
        )
      );

      assert.ok(
        source.includes(
          "<=> BINARY ${approval." + field + "}"
        )
      );
    }
  });

  it("atomically binds the exact payload", () => {
    assert.match(
      source,
      /BINARY \$\{executiveAgentApprovals\.payloadJson\}\s*= BINARY \$\{approval\.payloadJson\}/
    );
  });

  it("requires exactly one affected row", () => {
    assert.match(
      source,
      /result\.affectedRows === 1/
    );
  });

  it("consumes authority through the private boundary", () => {
    assert.match(
      source,
      /return boundary\.consume\(\{/
    );
  });

  it("does not create approvals or execute actions", () => {
    assert.doesNotMatch(
      source,
      /\.insert\(|executeExecutiveApprovedAction|fetch\(/
    );
  });

  it("does not reset approvals to pending", () => {
    assert.doesNotMatch(
      source,
      /\.set\(\{\s*status:\s*"pending"/
    );
  });
});
