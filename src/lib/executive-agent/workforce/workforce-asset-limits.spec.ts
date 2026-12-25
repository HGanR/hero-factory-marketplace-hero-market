import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("./workforce-asset-reader.ts", import.meta.url),
  "utf8"
);

describe("SKIPPER bounded visual asset retrieval", () => {
  it("declares a finite identity limit", () => {
    assert.match(
      source,
      /const MAX_ASSET_AGENTS = 500/
    );
  });

  it("rejects oversized identity scopes", () => {
    assert.match(
      source,
      /authorizedAgentIds\.length > MAX_ASSET_AGENTS/
    );
  });

  it("rejects invalid asset identities", () => {
    assert.match(source, /id\.trim\(\)\.length === 0/);
    assert.match(source, /id\.length > 36/);
  });

  it("deduplicates authorized identities", () => {
    assert.match(
      source,
      /new Set\(authorizedAgentIds\)/
    );
  });

  it("avoids database retrieval for empty scopes", () => {
    assert.ok(
      source.indexOf("if (agentIds.length === 0)") <
      source.indexOf("const db = await getDb()")
    );
  });

  it("filters profile metadata by owner and agent", () => {
    assert.match(
      source,
      /and\(\s*eq\(aiAgents\.userId, ownerUserId\),\s*inArray\(aiAgents\.id, agentIds\)/
    );
  });

  it("filters character metadata by owner and agent", () => {
    assert.match(
      source,
      /and\(\s*eq\(workforceCharacters\.userId, ownerUserId\),\s*inArray\(workforceCharacters\.agentId, agentIds\)/
    );
  });

  it("bounds both database result sets", () => {
    assert.equal(
      (source.match(
        /\.limit\(agentIds\.length \+ 1\)/g
      ) ?? []).length,
      2
    );
  });

  it("orders both result sets deterministically", () => {
    assert.match(
      source,
      /\.orderBy\(asc\(aiAgents\.id\)\)/
    );

    assert.match(
      source,
      /\.orderBy\(asc\(workforceCharacters\.agentId\)\)/
    );
  });

  it("rejects profile retrieval overflow", () => {
    assert.match(
      source,
      /rows\.length > agentIds\.length/
    );
  });

  it("rejects character retrieval overflow", () => {
    assert.match(
      source,
      /characters\.length > agentIds\.length/
    );
  });

  it("declares a finite animation metadata budget", () => {
    assert.match(
      source,
      /MAX_ANIMATION_METADATA_BYTES = 16384/
    );
  });

  it("bounds animation metadata before database delivery", () => {
    assert.match(
      source,
      /OCTET_LENGTH\(\$\{workforceCharacters\.animationNames\}\)/
    );

    assert.match(source, /ELSE NULL END/);
  });

  it("marks oversized animation sources unavailable", () => {
    assert.match(
      source,
      /characters\.some\(row => row\.animationNames === null\)/
    );
  });

  it("does not retrieve raw image payloads", () => {
    assert.doesNotMatch(
      source,
      /avatarImageUrl:\s*aiAgents\.avatarImageUrl/
    );
  });

  it("does not introduce external requests or mutations", () => {
    assert.doesNotMatch(
      source,
      /fetch\(|\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });
});
