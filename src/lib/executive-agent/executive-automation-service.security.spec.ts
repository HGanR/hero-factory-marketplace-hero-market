import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { validateApprovalGate } from "@/lib/executive-agent/approval-gated-execution";
import { claimExecutiveApproval } from "@/lib/executive-agent/executive-agent-approvals-store";

const __dirname = dirname(fileURLToPath(import.meta.url));
const serviceSource = readFileSync(join(__dirname, "executive-automation-service.ts"), "utf8");
const storeSource = readFileSync(join(__dirname, "executive-agent-approvals-store.ts"), "utf8");
const approveRouteSource = readFileSync(
  join(__dirname, "../../app/api/admin/executive-agent/approvals/[id]/approve/route.ts"),
  "utf8",
);

describe("governed automation approval execution security", () => {
  it("rejects execution by an administrator who does not own the approval", () => {
    const result = validateApprovalGate({
      approvalId: "approval-1",
      status: "pending",
      proposedAction: "createTodo",
      adminUserId: 22,
      approvalOwnerAdminUserId: 11,
      humanConfirmed: true,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "FORBIDDEN");
      assert.equal(result.httpStatus, 403);
    }
  });

  it("allows only one concurrent claimant against the atomic pending-state update", async () => {
    let status: "pending" | "approved" = "pending";
    const db = {
      update: () => ({
        set: () => ({
          where: async () => {
            // Simulates the database's atomic UPDATE ... WHERE status = 'pending'.
            if (status !== "pending") return [{ affectedRows: 0 }];
            status = "approved";
            return [{ affectedRows: 1 }];
          },
        }),
      }),
    } as never;

    const results = await Promise.all([
      claimExecutiveApproval(db, "approval-1", 11),
      claimExecutiveApproval(db, "approval-1", 11),
    ]);

    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(results.filter((result) => !result).length, 1);
    assert.equal(status, "approved");
  });

  it("rejects a repeated execution after the approval has been claimed", () => {
    const result = validateApprovalGate({
      approvalId: "approval-1",
      status: "approved",
      proposedAction: "createTodo",
      adminUserId: 11,
      approvalOwnerAdminUserId: 11,
      humanConfirmed: true,
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "INVALID_STATE");
      assert.equal(result.httpStatus, 409);
    }
  });

  it("claims only pending approvals with one conditional database update", () => {
    assert.match(storeSource, /claimExecutiveApproval[\s\S]*?transitionPendingExecutiveApproval/);
    assert.match(
      storeSource,
      /eq\(executiveAgentApprovals\.status,\s*"pending"\)[\s\S]*?affectedRows\s*===\s*1/,
    );
    assert.match(serviceSource, /claimPersistedExecutionAuthority\(db,\s*\{\s*adminUserId:\s*input\.adminUserId,\s*reviewedApproval:\s*row,/);
  });

  it("returns conflict when another request already claimed the approval", () => {
    const claimIndex = serviceSource.indexOf("const authority = await claimPersistedExecutionAuthority");
    const conflictIndex = serviceSource.indexOf('httpStatus: 409', claimIndex);
    const executeIndex = serviceSource.indexOf("executeExecutiveAuthorizedAction", claimIndex);
    assert.ok(claimIndex >= 0);
    assert.ok(conflictIndex > claimIndex);
    assert.ok(executeIndex > conflictIndex);
    assert.match(serviceSource.slice(claimIndex, executeIndex), /if \(!authority\)/);
    assert.match(serviceSource.slice(claimIndex, executeIndex), /code: "INVALID_STATE"/);
  });

  it("records unexpected executor exceptions as failed after claim", () => {
    const claimIndex = serviceSource.indexOf("const authority = await claimPersistedExecutionAuthority");
    const catchIndex = serviceSource.indexOf("catch (error)", claimIndex);
    const failedIndex = serviceSource.indexOf('status: "failed"', catchIndex);
    const terminalUpdateIndex = serviceSource.indexOf(
      'exec.ok ? "executed" : "failed"',
      failedIndex,
    );
    assert.ok(claimIndex >= 0 && catchIndex > claimIndex);
    assert.ok(failedIndex > catchIndex);
    assert.ok(terminalUpdateIndex > failedIndex);
  });

  it("never resets a claimed approval to pending in the governed execution service", () => {
    assert.doesNotMatch(serviceSource, /setExecutiveApprovalStatus\([\s\S]{0,180}?"pending"/);
    assert.match(serviceSource, /claimPersistedExecutionAuthority/);
  });

  it("requires the approval API to claim the exact persisted approval", () => {
    assert.match(approveRouteSource, /claimPersistedExecutionAuthority\(\s*db,\s*\{\s*adminUserId,\s*reviewedApproval:\s*row\s*\}/);
    assert.match(approveRouteSource, /already claimed[\s\S]{0,100}409/);
  });

  it("validates policy and human confirmation before consuming the approval", () => {
    const prepareIndex = serviceSource.indexOf("prepareGovernedAutomationExecution({");
    const claimIndex = serviceSource.indexOf("claimPersistedExecutionAuthority(db, {");
    assert.ok(prepareIndex >= 0 && claimIndex > prepareIndex);
    assert.match(serviceSource.slice(prepareIndex, claimIndex), /humanConfirmed: input\.humanConfirmed/);
    assert.match(serviceSource.slice(prepareIndex, claimIndex), /if \(!prepared\.ok\)/);
  });
});


describe("governed automation persisted authority wiring",()=>{

  it("preserves an immutable reviewed approval",()=>{
    assert.match(
      serviceSource,
      /Object\.freeze\(\{\s*\.\.\.stored\s*\}\)/
    );
  });

  it("uses an owner-scoped approval lookup",()=>{
    assert.match(
      serviceSource,
      /getExecutiveApprovalById\(db, input\.approvalId, input\.adminUserId\)/
    );
  });

  it("claims the exact reviewed approval",()=>{
    assert.match(
      serviceSource,
      /claimPersistedExecutionAuthority\(db,\s*\{\s*adminUserId:\s*input\.adminUserId,\s*reviewedApproval:\s*row,/
    );
  });

  it("dispatches only the issued authority",()=>{
    assert.match(
      serviceSource,
      /executeExecutiveAuthorizedAction\(db,\s*\{\s*adminUserId:\s*input\.adminUserId,\s*authority,/
    );
  });

  it("does not construct a synthetic approved record",()=>{
    assert.doesNotMatch(
      serviceSource,
      /approval:\s*\{\s*\.\.\.row/
    );
  });

  it("removes the legacy execution dependencies",()=>{
    assert.doesNotMatch(
      serviceSource,
      /executeExecutiveApprovedAction|claimExecutiveApproval/
    );
  });

  it("returns before execution when authority is unavailable",()=>{
    const claim=serviceSource.indexOf(
      "const authority = await claimPersistedExecutionAuthority"
    );
    const blocked=serviceSource.indexOf(
      "if (!authority)",claim
    );
    const dispatch=serviceSource.indexOf(
      "exec = await executeExecutiveAuthorizedAction",claim
    );
    assert.ok(claim>=0);
    assert.ok(blocked>claim);
    assert.ok(dispatch>blocked);
    assert.match(
      serviceSource.slice(blocked,dispatch),
      /return\s*\{[\s\S]*?httpStatus:\s*409/
    );
  });

  it("preserves terminal completion after dispatch",()=>{
    const dispatch=serviceSource.indexOf(
      "exec = await executeExecutiveAuthorizedAction"
    );
    const finish=serviceSource.indexOf(
      "await setExecutiveApprovalStatus",dispatch
    );
    assert.ok(dispatch>=0 && finish>dispatch);
    assert.match(
      serviceSource.slice(finish),
      /exec\.ok \? "executed" : "failed"/
    );
  });

  it("preserves policy denial auditing",()=>{
    assert.match(
      serviceSource,
      /actionType:\s*"automation_policy_denied"/
    );
  });

  it("preserves execution auditing",()=>{
    assert.match(
      serviceSource,
      /actionType:\s*"automation_executed"/
    );
  });

  it("preserves the existing rollback pathway",()=>{
    assert.match(
      serviceSource,
      /await executeOperationalRollback\(db,/
    );
  });

  it("preserves read-only monitoring semantics",()=>{
    assert.match(serviceSource,/monitoringOnly:\s*true/);
    assert.match(serviceSource,/noAutonomousExecution:\s*true/);
  });
});
