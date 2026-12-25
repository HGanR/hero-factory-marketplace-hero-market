import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  decodeWorkforcePortrait,
  handleWorkforcePortrait,
  isValidPortraitAgentId,
  MAX_PORTRAIT_BYTES,
} from "./workforce-portrait";

// Signature fixtures, not complete renderable images.
const jpeg = Buffer.from([
  255, 216, 255, 224, 255, 217,
]);

const png = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10,
]);

const webp = Buffer.alloc(16);
webp.write("RIFF", 0);
webp.writeUInt32LE(8, 4);
webp.write("WEBP", 8);

function uri(mime: string, bytes: Buffer) {
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

const valid = uri("image/jpeg", jpeg);

describe("SKIPPER portrait payload protection", () => {
  it("accepts a matching JPEG signature", () => {
    assert.equal(
      decodeWorkforcePortrait(valid)?.mimeType,
      "image/jpeg"
    );
  });

  it("accepts a matching PNG signature", () => {
    assert.equal(
      decodeWorkforcePortrait(uri("image/png", png))?.mimeType,
      "image/png"
    );
  });

  it("accepts a matching WebP container signature", () => {
    assert.equal(
      decodeWorkforcePortrait(uri("image/webp", webp))?.mimeType,
      "image/webp"
    );
  });

  it("rejects mismatched image signatures", () => {
    assert.equal(
      decodeWorkforcePortrait(uri("image/png", jpeg)),
      null
    );
  });

  it("rejects external URLs", () => {
    assert.equal(
      decodeWorkforcePortrait("https://example.com/image.jpg"),
      null
    );
  });

  it("rejects SVG payloads", () => {
    assert.equal(
      decodeWorkforcePortrait(
        uri("image/svg+xml", Buffer.from("<svg/>"))
      ),
      null
    );
  });

  it("rejects HTML payloads", () => {
    assert.equal(
      decodeWorkforcePortrait(
        uri("text/html", Buffer.from("<html/>"))
      ),
      null
    );
  });

  it("rejects malformed base64", () => {
    assert.equal(
      decodeWorkforcePortrait("data:image/jpeg;base64,%%%="),
      null
    );
  });

  it("rejects noncanonical base64", () => {
    assert.equal(
      decodeWorkforcePortrait("data:image/jpeg;base64,/9j"),
      null
    );
  });

  it("rejects oversized payloads", () => {
    assert.equal(
      decodeWorkforcePortrait(
        uri("image/jpeg", Buffer.alloc(MAX_PORTRAIT_BYTES + 1))
      ),
      null
    );
  });

  it("rejects missing images", () => {
    assert.equal(decodeWorkforcePortrait(null), null);
  });

  it("rejects invalid agent identifiers", () => {
    for (const value of [
      null, "", "../agent", "a/b", "a".repeat(37)
    ]) {
      assert.equal(isValidPortraitAgentId(value), false);
    }
  });
});

describe("SKIPPER portrait authorization", () => {
  it("rejects unauthorized requests before retrieval", async () => {
    let calls = 0;

    const result = await handleWorkforcePortrait("agent-1", {
      authorize: async () => null,
      readPortrait: async () => {
        calls++;
        return valid;
      },
    });

    assert.equal(result.status, 401);
    assert.equal(calls, 0);
  });

  it("rejects invalid authenticated identities", async () => {
    const result = await handleWorkforcePortrait("agent-1", {
      authorize: async () => -1,
      readPortrait: async () => {
        throw new Error("Unexpected retrieval");
      },
    });

    assert.equal(result.status, 401);
  });

  it("rejects invalid agent IDs before retrieval", async () => {
    const result = await handleWorkforcePortrait("../agent", {
      authorize: async () => 42,
      readPortrait: async () => {
        throw new Error("Unexpected retrieval");
      },
    });

    assert.equal(result.status, 400);
  });

  it("uses authenticated owner scope", async () => {
    const result = await handleWorkforcePortrait("agent-1", {
      authorize: async () => 42,
      readPortrait: async (owner, agent) => {
        assert.equal(owner, 42);
        assert.equal(agent, "agent-1");
        return valid;
      },
    });

    assert.equal(result.status, 200);
  });

  it("does not disclose missing or inaccessible portraits", async () => {
    const result = await handleWorkforcePortrait("agent-1", {
      authorize: async () => 42,
      readPortrait: async () => null,
    });

    assert.deepEqual(result, {
      status: 404,
      portrait: null,
    });
  });

  it("sanitizes internal database failures", async () => {
    const result = await handleWorkforcePortrait("agent-1", {
      authorize: async () => 42,
      readPortrait: async () => {
        throw new Error("Private database information");
      },
    });

    assert.deepEqual(result, {
      status: 503,
      portrait: null,
    });
  });
});

describe("SKIPPER portrait endpoint safeguards", () => {
  const reader = readFileSync(
    new URL("./workforce-portrait-reader.ts", import.meta.url),
    "utf8"
  );

  const route = readFileSync(
    new URL(
      "../../../app/api/admin/executive-agent/workforce/portrait/route.ts",
      import.meta.url
    ),
    "utf8"
  );

  it("restricts retrieval by owner and agent", () => {
    assert.match(reader, /eq\(aiAgents\.userId, ownerUserId\)/);
    assert.match(reader, /eq\(aiAgents\.id, agentId\)/);
  });

  it("bounds image payloads before database delivery", () => {
    assert.match(reader, /OCTET_LENGTH/);
    assert.match(reader, /MAX_PORTRAIT_DATA_URI_LENGTH/);
    assert.match(reader, /\.limit\(1\)/);
  });

  it("uses existing executive authentication", () => {
    assert.match(route, /getExecutiveAdminUserId\(request\)/);
  });

  it("prevents shared caching and MIME sniffing", () => {
    assert.match(route, /private, no-store/);
    assert.match(route, /nosniff/);
  });

  it("prevents cross-origin resource embedding", () => {
    assert.match(route, /"Cross-Origin-Resource-Policy": "same-origin"/);
  });

  it("does not retrieve external URLs or mutate data", () => {
    assert.doesNotMatch(
      reader + route,
      /fetch\(|\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });
});
