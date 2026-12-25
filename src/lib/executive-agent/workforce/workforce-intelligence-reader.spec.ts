import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL("./workforce-intelligence-reader.ts", import.meta.url),
  "utf8"
);

const route = readFileSync(
  new URL(
    "../../../app/api/admin/executive-agent/workforce/route.ts",
    import.meta.url
  ),
  "utf8"
);

describe("SKIPPER authenticated intelligence integration", () => {
  it("restricts the shared reader to the server", () => {
    assert.match(source, /import "server-only"/);
  });

  it("reuses the existing workforce reader", () => {
    assert.match(
      source,
      /readWorkforce: readExecutiveWorkforceRegistry/
    );
  });

  it("reuses the existing town assignment reader", () => {
    assert.match(
      source,
      /readTown: readExecutiveTownAssignments/
    );
  });

  it("uses the server-controlled deployment environment", () => {
    assert.match(
      source,
      /environment: process\.env\.VERCEL_ENV/
    );
  });

  it("preserves the authenticated owner identity", () => {
    assert.match(
      source,
      /collectWorkforceIntelligence\(ownerUserId,/
    );
  });

  it("exports a shared response type", () => {
    assert.match(
      source,
      /export type ExecutiveWorkforceIntelligence/
    );
  });

  it("connects the shared reader to the API", () => {
    assert.match(
      route,
      /readRegistry: readExecutiveWorkforceIntelligence/
    );
  });

  it("preserves executive administrator authorization", () => {
    assert.match(
      route,
      /authorize: \(\) => getExecutiveAdminUserId\(request\)/
    );
  });

  it("does not accept client-supplied owner scope", () => {
    assert.doesNotMatch(
      route,
      /searchParams|request\.json\(|request\.formData\(/
    );
  });

  it("preserves private response caching", () => {
    assert.match(
      route,
      /private, no-store, max-age=0/
    );
  });

  it("does not introduce mutation endpoints", () => {
    assert.doesNotMatch(
      route,
      /export async function (POST|PUT|PATCH|DELETE)/
    );
  });

  it("does not introduce database writes or external requests", () => {
    assert.doesNotMatch(
      source,
      /fetch\(|\.(insert|update|delete|execute|transaction)\s*\(/
    );
  });
});
