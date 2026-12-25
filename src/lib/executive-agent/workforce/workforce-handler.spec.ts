import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";

import {
  handleWorkforceRequest,
} from "./workforce-handler";

describe("SKIPPER workforce authorization", () => {
  it("rejects unauthenticated requests before database access", async () => {
    let reads = 0;

    const result = await handleWorkforceRequest({
      authorize: async () => null,
      readRegistry: async () => {
        reads++;
        return {};
      },
    });

    assert.equal(result.status, 401);
    assert.equal(reads, 0);
  });

  it("rejects invalid administrator identities", async () => {
    for (const id of [0, -1, 1.5, NaN, Infinity]) {
      let reads = 0;

      const result = await handleWorkforceRequest({
        authorize: async () => id,
        readRegistry: async () => {
          reads++;
          return {};
        },
      });

      assert.equal(result.status, 401);
      assert.equal(reads, 0);
    }
  });

  it("uses authenticated owner scope exclusively", async () => {
    let actualOwner: number | null = null;

    const result = await handleWorkforceRequest({
      authorize: async () => 42,
      readRegistry: async (ownerUserId) => {
        actualOwner = ownerUserId;
        return { agents: [], readOnly: true };
      },
    });

    assert.equal(result.status, 200);
    assert.equal(actualOwner, 42);
  });

  it("returns the authorized workforce registry", async () => {
    const registry = {
      agents: [{ id: "synthetic-agent" }],
      readOnly: true,
    };

    const result = await handleWorkforceRequest({
      authorize: async () => 1,
      readRegistry: async () => registry,
    });

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, registry);
  });

  it("fails closed when authorization throws", async () => {
    let reads = 0;

    const result = await handleWorkforceRequest({
      authorize: async () => {
        throw new Error("synthetic-auth-error");
      },
      readRegistry: async () => {
        reads++;
        return {};
      },
    });

    assert.equal(result.status, 503);
    assert.equal(reads, 0);
  });

  it("does not expose internal database errors", async () => {
    const result = await handleWorkforceRequest({
      authorize: async () => 1,
      readRegistry: async () => {
        throw new Error("synthetic-private-db-error");
      },
    });

    assert.equal(result.status, 503);

    assert.deepEqual(result.body, {
      error: "Workforce intelligence unavailable",
    });
  });
});

const routeSource = readFileSync(
  "src/app/api/admin/executive-agent/workforce/route.ts",
  "utf8"
);

describe("SKIPPER workforce route safeguards", () => {
  it("uses existing executive administrator authentication", () => {
    assert.match(
      routeSource,
      /authorize:\s*\(\)\s*=>\s*getExecutiveAdminUserId\(request\)/
    );
  });

  it("does not accept client-supplied owner identities", () => {
    assert.doesNotMatch(
      routeSource,
      /searchParams|request\.json|request\.formData/
    );
  });

  it("exposes only a read endpoint", () => {
    assert.match(
      routeSource,
      /export async function GET/
    );

    assert.doesNotMatch(
      routeSource,
      /export async function (POST|PUT|PATCH|DELETE)/
    );
  });

  it("prevents shared response caching", () => {
    assert.match(routeSource, /private, no-store/);
    assert.match(routeSource, /force-dynamic/);
  });
});
