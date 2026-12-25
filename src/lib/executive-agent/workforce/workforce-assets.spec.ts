import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  resolveWorkforceAssets,
} from "./workforce-assets";

const profile = {
  agentId: "agent-1",
  userId: 1,
  hasProfileImage: true,
};

const character = {
  agentId: "agent-1",
  userId: 1,
  assetId: "asset-1",
  byteLength: 56000,
  animationNames: ["Idle", "Wave"],
  revision: 1,
};

const base = {
  ownerUserId: 1,
  agentId: "agent-1",
  profiles: [profile],
  characters: [character],
};

describe("SKIPPER visual asset intelligence", () => {
  it("recognizes existing profile images", () => {
    const result = resolveWorkforceAssets(base);
    assert.equal(result.profile.status, "available");
  });

  it("preserves existing GLB asset identity", () => {
    const result = resolveWorkforceAssets(base);
    assert.equal(result.character.assetId, "asset-1");
    assert.equal(result.character.status, "available");
  });

  it("reports existing animation metadata", () => {
    const result = resolveWorkforceAssets(base);
    assert.equal(result.character.animationCount, 2);
    assert.deepEqual(
      result.character.animationNames,
      ["Idle", "Wave"]
    );
  });

  it("supports JSON-encoded animation metadata", () => {
    const result = resolveWorkforceAssets({
      ...base,
      characters: [{
        ...character,
        animationNames: '["Idle","Wave"]',
      }],
    });

    assert.equal(result.character.animationCount, 2);
  });

  it("distinguishes missing assets", () => {
    const result = resolveWorkforceAssets({
      ...base,
      profiles: [],
      characters: [],
    });

    assert.equal(result.profile.status, "missing");
    assert.equal(result.character.status, "missing");
  });

  it("distinguishes unavailable asset sources", () => {
    const result = resolveWorkforceAssets({
      ...base,
      profiles: null,
      characters: null,
    });

    assert.equal(result.profile.status, "unknown");
    assert.equal(result.character.status, "unknown");
    assert.equal(result.character.animationCount, null);
  });

  it("excludes cross-account assets", () => {
    const result = resolveWorkforceAssets({
      ...base,
      profiles: [{ ...profile, userId: 2 }],
      characters: [{ ...character, userId: 2 }],
    });

    assert.equal(result.profile.status, "missing");
    assert.equal(result.character.assetId, null);
  });

  it("excludes assets belonging to other agents", () => {
    const result = resolveWorkforceAssets({
      ...base,
      profiles: [{ ...profile, agentId: "agent-2" }],
      characters: [{ ...character, agentId: "agent-2" }],
    });

    assert.equal(result.profile.status, "missing");
    assert.equal(result.character.status, "missing");
  });

  it("does not expose private asset storage fields", () => {
    const privateProfile = {
      ...profile,
      avatarImageUrl: "synthetic-private-image",
    };

    const privateCharacter = {
      ...character,
      blobPath: "synthetic-private-storage-path",
      apiKey: "synthetic-private-key",
    };

    const result = resolveWorkforceAssets({
      ...base,
      profiles: [privateProfile],
      characters: [privateCharacter],
    });

    const serialized = JSON.stringify(result);

    assert.equal(serialized.includes("synthetic-private"), false);
    assert.equal(serialized.includes("blobPath"), false);
    assert.equal(serialized.includes("apiKey"), false);
  });

  it("handles malformed animation metadata safely", () => {
    const result = resolveWorkforceAssets({
      ...base,
      characters: [{
        ...character,
        animationNames: "invalid-json",
      }],
    });

    assert.equal(result.character.animationCount, null);
    assert.equal(result.character.status, "available");
  });

  it("rejects ambiguous character identities", () => {
    assert.throws(() =>
      resolveWorkforceAssets({
        ...base,
        characters: [character, character],
      })
    );
  });

  it("rejects invalid owner scope", () => {
    assert.throws(() =>
      resolveWorkforceAssets({
        ...base,
        ownerUserId: 0,
      })
    );
  });
});
