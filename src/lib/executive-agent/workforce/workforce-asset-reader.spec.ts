import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("./workforce-asset-reader.ts", import.meta.url),
  "utf8"
);

const registryReader = readFileSync(
  new URL("./workforce-reader.ts", import.meta.url),
  "utf8"
);

describe("SKIPPER visual asset reader safeguards", () => {
  it("is restricted to the server", () => {
    assert.match(source, /import "server-only"/);
  });

  it("reuses the existing character table", () => {
    assert.match(source, /"ai_agent_characters"/);
  });

  it("validates owner identity", () => {
    assert.match(source, /Number\.isSafeInteger/);
    assert.match(source, /ownerUserId <= 0/);
  });

  it("restricts profile discovery to the owner", () => {
    assert.match(
      source,
      /eq\(aiAgents\.userId,\s*ownerUserId\)/
    );
  });

  it("restricts character discovery to the owner", () => {
    assert.match(
      source,
      /eq\(workforceCharacters\.userId,\s*ownerUserId\)/
    );
  });

  it("does not retrieve raw profile image payloads", () => {
    assert.doesNotMatch(
      source,
      /avatarImageUrl:\s*aiAgents\.avatarImageUrl/
    );

    assert.match(source, /CHAR_LENGTH/);
  });

  it("excludes private character storage fields", () => {
    assert.doesNotMatch(
      source,
      /\b(blobPath|sha256|apiKey|llmApiKeyEnc)\b/
    );
  });

  it("does not perform database mutations", () => {
    assert.doesNotMatch(
      source,
      /\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });

  it("does not execute schema initialization", () => {
    assert.doesNotMatch(
      source,
      /CREATE TABLE|ALTER TABLE|ensureAgentTables/
    );
  });

  it("preserves unavailable source semantics", () => {
    assert.match(source, /catch\s*\{\s*profiles = null/);
    assert.match(source, /catch\s*\{\s*characters = null/);
  });

  it("resolves only supplied authorized agent identities", () => {
    assert.match(
      source,
      /return agentIds\.map\(\(agentId\)/
    );
  });

  it("connects asset intelligence to the existing registry", () => {
    assert.match(
      registryReader,
      /await readWorkforceAssetMetadata\(/
    );

    assert.match(
      registryReader,
      /registry\.agents\.map\(\(agent\) => agent\.id\)/
    );

    assert.match(
      registryReader,
      /\.\.\.registry,\s*visualAssets/
    );
  });
});
