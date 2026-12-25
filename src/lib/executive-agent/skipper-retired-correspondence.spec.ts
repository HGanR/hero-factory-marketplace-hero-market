
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import ts from "typescript";

const source=readFileSync(
  new URL("./skipper-registration-outreach-delivery.ts",import.meta.url),
  "utf8"
);

const ast=ts.createSourceFile(
  "delivery.ts",source,ts.ScriptTarget.Latest,true
);

function getFunction(name:string){
  const node=ast.statements.find(
    (item):item is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(item) &&
      item.name?.text===name
  );
  assert.ok(node?.body);
  return node;
}

const bridge=getFunction(
  "deliverApprovedSkipperRegistrationOutreach"
);

const body=bridge.body!.getText(ast);

const worker=getFunction(
  "deliverAutomaticSkipperRegistrationOutreach"
).getText(ast);

describe("Retired individual correspondence bridge",()=>{

  it("preserves the compatibility function",()=>{
    assert.ok(bridge);
  });

  it("always returns a blocked result",()=>{
    assert.match(body,/return \{ status: "blocked" as const \}/);
  });

  it("contains no executable function calls",()=>{
    let calls=0;

    function visit(node:ts.Node){
      if(ts.isCallExpression(node)) calls++;
      ts.forEachChild(node,visit);
    }

    visit(bridge.body!);
    assert.equal(calls,0);
  });

  it("does not access the database",()=>{
    assert.doesNotMatch(body,/getDb|\.select\(|\.update\(|\.insert\(/);
  });

  it("does not reserve or transmit correspondence",()=>{
    assert.doesNotMatch(body,/claimSkipper|finalizeSkipper|fetch\(|executeExecutive/);
  });

  it("does not consume or manufacture execution authority",()=>{
    assert.doesNotMatch(body,/claimPersisted|consumePersisted|status: "approved"/);
  });

  it("removes the legacy executor dependency",()=>{
    assert.doesNotMatch(source,/executeExecutiveApprovedAction/);
  });

  it("preserves all three automatic worker activation guards",()=>{
    for(const flag of [
      "SKIPPER_AUTOMATIC_CORRESPONDENCE_ENABLED",
      "SKIPPER_REGISTRATION_OUTREACH_QUEUE_ENABLED",
      "SKIPPER_OUTREACH_SEND_ENABLED"
    ]){
      assert.ok(worker.includes(
        'process.env.'+flag+' !== "true"'
      ));
    }
  });

  it("preserves persisted candidate discovery",()=>{
    assert.match(worker,/listDueSkipperRegistrationOutreach\(true\)/);
  });

  it("preserves standing authorization verification",()=>{
    assert.match(worker,/getActiveSkipperPilotAuthorization\(/);
  });

  it("preserves owned queue claims",()=>{
    assert.match(worker,/acquireSkipperRegistrationClaim\(/);
  });

  it("preserves uncertain transmission reconciliation",()=>{
    assert.match(worker,/reviewOwnedSkipperRegistrationClaim\(/);
  });

  it("preserves the dedicated automatic executor",()=>{
    assert.match(worker,/executeAutomaticSkipperRegistration\(/);
  });

  it("preserves cancellation checkpoints",()=>{
    assert.match(worker,/parentSignal\?\.throwIfAborted\(\)/);
  });
});
