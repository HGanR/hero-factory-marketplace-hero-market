
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

const source=readFileSync(
  new URL("./executive-action-executors.ts",import.meta.url),
  "utf8"
);

const ast=ts.createSourceFile(
  "executor.ts",source,ts.ScriptTarget.Latest,true
);

function exported(node:ts.Node){
  return ts.canHaveModifiers(node) &&
    !!ts.getModifiers(node)?.some(
      modifier=>modifier.kind===ts.SyntaxKind.ExportKeyword
    );
}

const raw=ast.statements.filter(
  (node):node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) &&
    node.name?.text==="executeExecutiveApprovedAction"
);

const registry=ast.statements.find(node=>
  ts.isVariableStatement(node) &&
  node.declarationList.declarations.some(
    declaration=>declaration.name.getText(ast)==="EXECUTIVE_ACTION_EXECUTORS"
  )
);

describe("Private executive execution boundary",()=>{

  it("retains the private raw implementation",()=>{
    assert.equal(raw.length,3);
    assert.equal(raw.filter(node=>node.body).length,1);
  });

  it("does not export any raw executor overload",()=>{
    assert.ok(raw.every(node=>!exported(node)));
  });

  it("does not export the executor registry",()=>{
    assert.ok(registry);
    assert.equal(exported(registry),false);
  });

  it("does not re-export the raw executor or registry",()=>{
    for(const node of ast.statements){
      if(ts.isExportDeclaration(node)){
        assert.doesNotMatch(
          node.getText(ast),
          /executeExecutiveApprovedAction|EXECUTIVE_ACTION_EXECUTORS/
        );
      }
    }
  });

  it("preserves the public authorized gateway",()=>{
    assert.match(
      source,
      /export async function executeExecutiveAuthorizedAction\(/
    );
  });

  it("preserves persisted authority consumption",()=>{
    assert.match(source,/consumePersistedExecutionAuthority\(/);
  });

  it("preserves guarded dispatch",()=>{
    assert.match(
      source,
      /execute: approval =>\s*executeExecutiveApprovedAction/
    );
  });

  it("preserves the separate automatic registration executor",()=>{
    assert.match(
      source,
      /export async function executeAutomaticSkipperRegistration\(/
    );
  });

  it("preserves the automatic registration context",()=>{
    assert.match(source,/automaticRegistration: true/);
  });
});
