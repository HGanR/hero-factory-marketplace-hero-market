import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL(
    "./workforce-town-assignment-reader.ts",
    import.meta.url
  ),
  "utf8"
);

describe("SKIPPER authorized town assignment reader", () => {
  it("restricts database access to the server", () => {
    assert.match(source, /import "server-only"/);
  });

  it("validates the executive owner identity", () => {
    assert.match(
      source,
      /Number\.isSafeInteger\(ownerUserId\)/
    );
    assert.match(source, /ownerUserId <= 0/);
  });

  it("restricts NPC discovery to the owner", () => {
    assert.match(
      source,
      /eq\(oasisNpcs\.ownerId, ownerUserId\)/
    );
  });

  it("restricts NPC discovery to Troo Town", () => {
    assert.match(
      source,
      /eq\(oasisNpcs\.worldId, GREEN_WORLD_ID\)/
    );
  });

  it("reuses the existing assignment table", () => {
    assert.match(
      source,
      /"green_terrain_agent_assignments"/
    );
  });

  it("restricts assignments to the authoritative world", () => {
    assert.match(
      source,
      /townAssignments\.worldId,\s*GREEN_WORLD_ID/
    );
  });

  it("reuses registered placement identities", () => {
    assert.match(
      source,
      /\.from\(trooWorldPlacements\)/
    );
    assert.match(
      source,
      /trooWorldPlacements\.worldId,\s*GREEN_WORLD_ID/
    );
  });

  it("bounds NPC retrieval", () => {
    assert.match(source, /\.limit\(MAX_NPCS \+ 1\)/);
  });

  it("bounds assignment retrieval", () => {
    assert.match(
      source,
      /\.limit\(MAX_ASSIGNMENTS \+ 1\)/
    );
  });

  it("bounds placement retrieval", () => {
    assert.match(
      source,
      /\.limit\(MAX_PLACEMENTS \+ 1\)/
    );
  });

  it("does not report truncated sources as complete", () => {
    assert.match(source, /rows\.length <= MAX_NPCS/);
    assert.match(source, /rows\.length <= MAX_ASSIGNMENTS/);
    assert.match(source, /rows\.length <= MAX_PLACEMENTS/);
  });

  it("preserves deterministic retrieval ordering", () => {
    assert.equal(
      (source.match(/\.orderBy\(/g) ?? []).length,
      3
    );
  });

  it("reuses the authoritative snapshot reader", () => {
    assert.match(
      source,
      /await readExecutiveTownSnapshot\(\)/
    );
  });

  it("preserves unavailable snapshot semantics", () => {
    assert.match(
      source,
      /snapshot\.sourceStatus === "available"/
    );
  });

  it("delegates assignment resolution", () => {
    assert.match(source, /resolveTownAssignments\(\{/);
  });

  it("requires registered placements for eligibility", () => {
    assert.match(
      source,
      /placementRegistration === "registered"/
    );
  });

  it("does not claim eligibility for preview layouts", () => {
    assert.match(
      source,
      /snapshot\.snapshotOrigin === "preview"/
    );
  });

  it("does not retrieve protected NPC fields", () => {
    assert.doesNotMatch(
      source,
      /systemPrompt|personalityJson|apiKey|telegramBotToken/
    );
  });

  it("does not perform database mutations", () => {
    assert.doesNotMatch(
      source,
      /\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });

  it("does not seed agents or initialize tables", () => {
    assert.doesNotMatch(
      source,
      /seedDefaultNpcs|ensureAgentTables|CREATE TABLE|ALTER TABLE/
    );
  });

  it("does not invoke chat or correspondence endpoints", () => {
    assert.doesNotMatch(
      source,
      /fetch\(|npcChatPost|sendEmail|sendMessage/
    );
  });

  it("declares the restricted NPC access scope", () => {
    assert.match(
      source,
      /accessScope: "owner-scoped-npcs"/
    );
  });
});
