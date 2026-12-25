import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("./workforce-reader.ts", import.meta.url),
  "utf8"
);

describe("SKIPPER bounded workforce retrieval", () => {
  it("declares a finite agent retrieval limit", () => {
    assert.match(
      source,
      /const MAX_WORKFORCE_AGENTS = 500/
    );
  });

  it("declares a finite building binding limit", () => {
    assert.match(
      source,
      /const MAX_WORKFORCE_BINDINGS = 2000/
    );
  });

  it("retrieves one additional agent to detect overflow", () => {
    assert.match(
      source,
      /\.limit\(MAX_WORKFORCE_AGENTS \+ 1\)/
    );
  });

  it("retrieves one additional binding to detect overflow", () => {
    assert.match(
      source,
      /\.limit\(MAX_WORKFORCE_BINDINGS \+ 1\)/
    );
  });

  it("uses deterministic agent ordering", () => {
    assert.match(
      source,
      /\.orderBy\(asc\(aiAgents\.id\)\)/
    );
  });

  it("uses deterministic binding ordering", () => {
    assert.match(
      source,
      /\.orderBy\(asc\(aiAgentBuildingBindings\.id\)\)/
    );
  });

  it("rejects oversized agent inventories", () => {
    assert.match(
      source,
      /if \(agents\.length > MAX_WORKFORCE_AGENTS\)\s*\{\s*throw new Error/
    );
  });

  it("marks oversized binding inventories unavailable", () => {
    assert.match(
      source,
      /if \(bindings\.length > MAX_WORKFORCE_BINDINGS\)\s*\{\s*bindings = null/
    );
  });

  it("preserves owner-scoped agent retrieval", () => {
    assert.match(
      source,
      /eq\(aiAgents\.userId, ownerUserId\)/
    );
  });

  it("preserves owner-scoped binding retrieval", () => {
    assert.match(
      source,
      /eq\(\s*aiAgentBuildingBindings\.userId,\s*ownerUserId\s*\)/
    );
  });

  it("does not introduce database mutations", () => {
    assert.doesNotMatch(
      source,
      /\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });

  it("checks agent overflow before visual asset retrieval", () => {
    assert.ok(
      source.indexOf(
        "if (agents.length > MAX_WORKFORCE_AGENTS)"
      ) <
      source.indexOf(
        "const visualAssets = await readWorkforceAssetMetadata"
      )
    );
  });
});
