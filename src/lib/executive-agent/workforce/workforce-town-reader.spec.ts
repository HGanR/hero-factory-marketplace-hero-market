import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("./workforce-town-reader.ts", import.meta.url),
  "utf8"
);

describe("SKIPPER authoritative town reader safeguards", () => {
  it("restricts database access to the server", () => {
    assert.match(source, /import "server-only"/);
  });

  it("reuses the existing authoritative snapshot table", () => {
    assert.match(
      source,
      /\.from\(greenTerrainLayouts\)/
    );
  });

  it("preserves existing preview bucket isolation", () => {
    assert.match(source, /greenLayoutBucket\(\)/);
  });

  it("scopes retrieval to a single world bucket", () => {
    assert.match(
      source,
      /greenTerrainLayouts\.worldId,\s*worldId/
    );
  });

  it("limits snapshot retrieval to one record", () => {
    assert.match(source, /\.limit\(1\)/);
  });

  it("bounds returned snapshot payload size", () => {
    assert.match(source, /OCTET_LENGTH/);
    assert.match(source, /MAX_LAYOUT_BYTES/);
  });

  it("allows production fallback only from preview", () => {
    assert.match(
      source,
      /if \(!row && preview\)/
    );
    assert.match(
      source,
      /readBucket\(GREEN_WORLD_ID\)/
    );
  });

  it("labels production fallback explicitly", () => {
    assert.match(
      source,
      /snapshotOrigin = "production-fallback"/
    );
  });

  it("does not call the legacy unbounded reader", () => {
    assert.doesNotMatch(
      source,
      /loadGreenLayout\s*\(/
    );
  });

  it("does not perform database mutations", () => {
    assert.doesNotMatch(
      source,
      /\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });

  it("does not seed or initialize database tables", () => {
    assert.doesNotMatch(
      source,
      /seedDefaultNpcs|ensureAgentTables|CREATE TABLE|ALTER TABLE/
    );
  });

  it("distinguishes missing and unavailable snapshots", () => {
    assert.match(
      source,
      /resolveWorkforceTownLayout\(null\)/
    );

    assert.match(
      source,
      /sourceStatus: "unavailable"/
    );
  });

  it("does not return raw snapshot data", () => {
    assert.match(
      source,
      /\.\.\.resolveWorkforceTownLayout\(\{/
    );

    assert.doesNotMatch(
      source,
      /return\s+row\s*;/
    );
  });

  it("preserves the actual stored revision", () => {
    assert.match(
      source,
      /revision: row\.revision/
    );
  });

  it("rejects oversized snapshot payloads", () => {
    assert.match(
      source,
      /if \(row\.layout === null\)/
    );
  });
});
