import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("./workforce-reader.ts", import.meta.url),
  "utf8"
);

describe("SKIPPER workforce reader source safeguards", () => {
  it("restricts the reader to the server", () => {
    assert.match(source, /import "server-only"/);
  });

  it("validates the executive owner scope", () => {
    assert.match(source, /Number\.isSafeInteger/);
    assert.match(source, /ownerUserId <= 0/);
  });

  it("scopes agent queries to the owner", () => {
    assert.match(
      source,
      /eq\(aiAgents\.userId,\s*ownerUserId\)/
    );
  });

  it("scopes building bindings to the owner", () => {
    assert.match(
      source,
      /eq\(\s*aiAgentBuildingBindings\.userId,\s*ownerUserId\s*\)/
    );
  });

  it("does not retrieve protected credential fields", () => {
    assert.doesNotMatch(
      source,
      /\.(apiKey|llmApiKeyEnc|systemPrompt|llmEndpoint)\b/
    );
  });

  it("uses explicit database projections", () => {
    assert.doesNotMatch(source, /\.select\(\s*\)/);
    assert.match(source, /\.select\(\{/);
  });

  it("does not contain database mutation calls", () => {
    assert.doesNotMatch(
      source,
      /\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });

  it("does not initialize or migrate database tables", () => {
    assert.doesNotMatch(
      source,
      /ensureAgentTables|CREATE TABLE|ALTER TABLE/
    );
  });

  it("preserves unavailable binding source semantics", () => {
    assert.match(
      source,
      /catch\s*\{[\s\S]*?bindings = null/
    );
  });

  it("delegates normalization to the registry foundation", () => {
    assert.match(
      source,
      /const registry = buildWorkforceRegistry\(\{/
    );
  });
});
