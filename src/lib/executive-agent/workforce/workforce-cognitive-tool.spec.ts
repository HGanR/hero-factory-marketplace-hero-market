import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  canInvokeReadTool,
  isWriteAction,
  defaultExecutiveReadScopes,
  type ExecutiveAgentScope,
} from "../executive-agent-policy";

const name = "getExecutiveWorkforceIntelligence";

const tools = readFileSync(
  "src/lib/executive-agent/executive-agent-tools.ts",
  "utf8"
);

const orchestrator = readFileSync(
  "src/lib/executive-agent/executive-agent-orchestrator.ts",
  "utf8"
);

const implementation = tools.slice(
  tools.indexOf(`export async function ${name}(`)
);

describe("SKIPPER workforce cognitive registration", () => {
  it("permits the existing read:agents scope", () => {
    assert.equal(
      canInvokeReadTool(name, new Set(["read:agents"])),
      true
    );
  });

  it("rejects empty permission scopes", () => {
    assert.equal(
      canInvokeReadTool(name, new Set<ExecutiveAgentScope>()),
      false
    );
  });

  it("rejects unrelated read permissions", () => {
    assert.equal(
      canInvokeReadTool(name, new Set(["read:crm"])),
      false
    );
  });

  it("does not treat write:agents as read authority", () => {
    assert.equal(
      canInvokeReadTool(name, new Set(["write:agents"])),
      false
    );
  });

  it("supports the authenticated executive read policy", () => {
    assert.equal(
      canInvokeReadTool(
        name,
        new Set(defaultExecutiveReadScopes())
      ),
      true
    );
  });

  it("does not register a write action", () => {
    assert.equal(isWriteAction(name), false);
  });

  it("validates authenticated owner identity", () => {
    assert.match(
      implementation,
      /Number\.isSafeInteger\(ctx\.adminUserId\)/
    );
  });

  it("reuses the shared intelligence reader", () => {
    assert.match(
      implementation,
      /readExecutiveWorkforceIntelligence\(\s*ctx\.adminUserId\s*\)/
    );
  });

  it("sanitizes retrieval failures", () => {
    assert.match(
      implementation,
      /throw new Error\("Workforce intelligence unavailable"\)/
    );
  });

  it("registers the existing executive dispatcher", () => {
    assert.match(
      orchestrator,
      /case "getExecutiveWorkforceIntelligence":\s*data = await Tools\.getExecutiveWorkforceIntelligence\(ctx\);/
    );
  });

  it("preserves permission checks before dispatch", () => {
    const guard = orchestrator.indexOf(
      "if (!canInvokeReadTool(name, granted))"
    );

    const dispatch = orchestrator.indexOf(
      'case "getExecutiveWorkforceIntelligence":'
    );

    assert.ok(guard >= 0 && dispatch > guard);
  });

  it("minimizes workforce audit output", () => {
    assert.match(
      orchestrator,
      /workforceDetailsOmitted: true/
    );
  });

  it("introduces no mutation or external request", () => {
    assert.doesNotMatch(
      implementation,
      /\.(insert|update|delete|execute)\s*\(|\bfetch\s*\(/
    );
  });
});
