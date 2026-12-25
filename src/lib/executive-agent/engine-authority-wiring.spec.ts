import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const service=readFileSync(
  new URL("./engine-runtime-service.ts",import.meta.url),
  "utf8"
);

const core=readFileSync(
  new URL("./engine-runtime-core.ts",import.meta.url),
  "utf8"
);

describe("Engine persisted authority wiring",()=>{
  it("restricts the service to the server",()=>{
    assert.match(service,/import "server-only"/);
  });

  it("retrieves approvals within administrator scope",()=>{
    assert.match(
      service,
      /getExecutiveApprovalById\(db,id,adminUserId\)/
    );
  });

  it("claims the exact reviewed approval",()=>{
    assert.match(
      service,
      /claimPersistedExecutionAuthority\(db,\{\s*adminUserId,\s*reviewedApproval\s*\}/
    );
  });

  it("executes using persisted authority",()=>{
    assert.match(
      service,
      /executeExecutiveAuthorizedAction\(db,\{adminUserId,authority\}\)/
    );
  });

  it("does not use the legacy executor or claim helper",()=>{
    assert.doesNotMatch(
      service,
      /executeExecutiveApprovedAction|claimExecutiveApproval/
    );
  });

  it("preserves an immutable reviewed snapshot",()=>{
    assert.match(core,/Object\.freeze\(\{\.\.\.stored\}\)/);
  });

  it("validates ownership before claiming",()=>{
    assert.ok(
      core.indexOf("await ports.owned(payload)") <
      core.indexOf("await ports.claim(row)")
    );
  });

  it("validates the stored proposal before claiming",()=>{
    assert.ok(
      core.indexOf("sameEngineProposal(row,engine.id,input)") <
      core.indexOf("await ports.claim(row)")
    );
  });

  it("does not dispatch a failed authority claim",()=>{
    assert.match(
      core,
      /if\(authority===null\)return ports\.receipt\(row\.id\)/
    );
  });

  it("finalizes only after authority-based execution",()=>{
    assert.match(
      core,
      /await ports\.execute\(authority\);\s*await ports\.finish\(row\.id,result\.ok\)/
    );
  });

  it("preserves the terminal rejection pathway",()=>{
    assert.match(core,/await ports\.reject\(row\.id\)/);
  });

  it("does not reset uncertain executions",()=>{
    assert.doesNotMatch(
      core,
      /\.status\s*=\s*['"]pending['"]/
    );
  });
});
