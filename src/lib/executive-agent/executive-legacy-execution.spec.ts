import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

const src = readFileSync(
  new URL("./executive-agent-orchestrator.ts", import.meta.url),
  "utf8"
);

const ast = ts.createSourceFile(
  "executive-agent-orchestrator.ts",
  src,
  ts.ScriptTarget.Latest,
  true
);

const fn = ast.statements.find(
  n => ts.isFunctionDeclaration(n) &&
    n.name?.text === "executeApprovedTodoFromPayload"
);

assert.ok(fn && ts.isFunctionDeclaration(fn) && fn.body);

const body = fn.body.getText(ast);

describe("Retired synthetic executive execution", () => {
  it("preserves the compatibility function", () => {
    assert.ok(fn);
  });

  it("fails closed", () => {
    assert.match(body, /ok:\s*false/);
  });

  it("requires a persisted individual approval", () => {
    assert.match(body, /persisted, individually approved action/);
  });

  it("does not construct synthetic approvals", () => {
    assert.doesNotMatch(body, /legacy-inline|status:\s*"approved"/);
  });

  it("does not invoke the action executor", () => {
    assert.doesNotMatch(src, /executeExecutiveApprovedAction/);
  });

  it("does not claim or create approvals", () => {
    assert.doesNotMatch(body, /claimExecutiveApproval|insertExecutiveApproval/);
  });

  it("does not mutate the database", () => {
    assert.doesNotMatch(body, /\.(insert|update|delete|execute)\s*\(/);
  });

  it("does not perform external requests", () => {
    assert.doesNotMatch(body, /\bfetch\s*\(/);
  });

  it("contains no executable function calls", () => {
    function visit(node: ts.Node) {
      assert.equal(ts.isCallExpression(node), false);
      ts.forEachChild(node, visit);
    }

    visit(fn.body!);
  });
});
