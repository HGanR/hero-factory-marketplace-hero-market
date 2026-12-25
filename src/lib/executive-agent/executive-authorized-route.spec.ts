import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const route = readFileSync(
  "src/app/api/admin/executive-agent/approvals/[id]/approve/route.ts",
  "utf8"
);

const executor = readFileSync(
  new URL("./executive-action-executors.ts", import.meta.url),
  "utf8"
);

const guarded = executor.slice(
  executor.indexOf(
    "export async function executeExecutiveAuthorizedAction"
  )
);

describe("Executive administrator authority gateway", () => {
  it("authenticates the administrator", () => {
    assert.match(route, /await getExecutiveAdminUserId/);
  });

  it("retrieves an owner-scoped approval", () => {
    assert.match(
      route,
      /getExecutiveApprovalById\(db, id, adminUserId\)/
    );
  });

  it("requires a pending approval", () => {
    assert.match(route, /row.status !== "pending"/);
  });

  it("claims the exact reviewed approval", () => {
    assert.match(
      route,
      /claimPersistedExecutionAuthority\(\s*db,\s*\{\s*adminUserId,\s*reviewedApproval:\s*row\s*\}/
    );
  });

  it("rejects unsuccessful authority claims", () => {
    assert.match(
      route,
      /if \(!authority\)[\s\S]*?status: 409/
    );
  });

  it("passes authority rather than a raw approval", () => {
    assert.match(
      route,
      /executeExecutiveAuthorizedAction\(\s*db,\s*\{\s*adminUserId,\s*authority\s*\}/
    );
  });

  it("does not use the legacy executor", () => {
    assert.doesNotMatch(
      route,
      /executeExecutiveApprovedAction/
    );
  });

  it("does not use the old claim helper", () => {
    assert.doesNotMatch(route, /claimExecutiveApproval/);
  });

  it("claims before execution", () => {
    assert.ok(
      route.indexOf(
        "const authority = await claimPersistedExecutionAuthority"
      ) <
      route.indexOf(
        "const exec = await executeExecutiveAuthorizedAction"
      )
    );
  });

  it("finalizes only after execution returns", () => {
    assert.ok(
      route.indexOf(
        "const exec = await executeExecutiveAuthorizedAction"
      ) <
      route.indexOf("await setExecutiveApprovalStatus")
    );
  });

  it("uses the shared guarded execution core", () => {
    assert.match(guarded, /await executeWithAuthority/);
  });

  it("consumes persisted single-use authority", () => {
    assert.match(
      guarded,
      /consumePersistedExecutionAuthority\(\s*db,\s*adminUserId,\s*authority/
    );
  });

  it("dispatches only the consumed approval", () => {
    assert.match(
      guarded,
      /execute: approval =>[\s\S]*?executeExecutiveApprovedAction/
    );
  });

  it("throws on invalid authority before completion", () => {
    assert.match(
      guarded,
      /if \(!result.authorized\)[\s\S]*?throw new Error/
    );
  });

  it("does not reset approvals after execution", () => {
    assert.doesNotMatch(
      guarded,
      /status:\s*"pending"|claimExecutiveApproval/
    );
  });
});
