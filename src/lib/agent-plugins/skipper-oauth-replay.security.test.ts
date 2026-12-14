import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { MySqlDialect } from "drizzle-orm/mysql-core";

const require = createRequire(process.cwd() + "/package.json");
const Module = require("node:module");
const originalLoad = Module._load;

const stored = new Set<string>();
let unavailable = false;
const dialect = new MySqlDialect();

const fakeDb = {
  async execute(query: any) {
    if (unavailable) throw new Error("Storage unavailable");

    const compiled = dialect.sqlToQuery(query);

    assert.match(compiled.sql, /INSERT INTO skipper_oauth_consumed_states/);
    assert.equal(compiled.params.length, 1);

    const hash = String(compiled.params[0]);

    assert.match(hash, /^[a-f0-9]{64}$/);

    if (stored.has(hash)) {
      throw new Error("Duplicate primary key");
    }

    stored.add(hash);
  },
};

Module._load = function(request: string, ...args: any[]) {
  if (request === "@/lib/db") {
    return { getDb: async () => fakeDb };
  }

  return originalLoad.call(this, request, ...args);
};

const { consumeSkipperOAuthState } = require(
  process.cwd() +
  "/src/lib/agent-plugins/skipper-oauth-replay.ts"
);

Module._load = originalLoad;

describe("SKIPPER persistent OAuth replay protection", () => {
  it("accepts a previously unused state", async () => {
    assert.equal(await consumeSkipperOAuthState("state-one"), true);
  });

  it("stores only the SHA-256 fingerprint", async () => {
    const expected = createHash("sha256")
      .update("state-one")
      .digest("hex");

    assert.equal(stored.has(expected), true);
    assert.equal(stored.has("state-one"), false);
  });

  it("rejects a previously consumed state", async () => {
    assert.equal(await consumeSkipperOAuthState("state-one"), false);
  });

  it("accepts a different authorization state", async () => {
    assert.equal(await consumeSkipperOAuthState("state-two"), true);
  });

  it("allows only one concurrent identical claim", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        consumeSkipperOAuthState("concurrent-state")
      )
    );

    assert.equal(results.filter(Boolean).length, 1);
  });

  it("fails closed when storage is unavailable", async () => {
    unavailable = true;

    try {
      assert.equal(
        await consumeSkipperOAuthState("unavailable-state"),
        false
      );
    } finally {
      unavailable = false;
    }
  });

  it("requires a database primary key", () => {
    const source = readFileSync(
      "drizzle/skipper-oauth-replay-staged.sql",
      "utf8"
    );

    assert.match(source, /PRIMARY KEY\s*\(stateHash\)/i);
  });

  it("consumes state before Google token exchange", () => {
    const source = readFileSync(
      "src/app/api/agent-plugins/oauth/google/callback/route.ts",
      "utf8"
    );

    const consume = source.indexOf(
      "await consumeSkipperOAuthState(stateRaw)"
    );

    const exchange = source.indexOf(
      'await fetch("https://oauth2.googleapis.com/token"'
    );

    assert.ok(consume >= 0);
    assert.ok(exchange > consume);
  });
});
