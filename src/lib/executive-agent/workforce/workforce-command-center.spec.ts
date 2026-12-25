import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(
  new URL(
    "../../../components/executive-admin/ExecutiveAgentCommandCenter.tsx",
    import.meta.url
  ),
  "utf8"
);

const dashboard = readFileSync(
  new URL(
    "../../../components/executive-admin/ExecutiveAgentDashboard.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("SKIPPER visual command center", () => {
  it("mounts only in the Website workspace", () => {
    assert.match(
      dashboard,
      /activeSubjectId === "site_builder" && \(\s*<ExecutiveAgentCommandCenter\s+onSubmitWorkforceDesign=\{submitWorkforceDesign\}\s*\/>\s*\)/
    );
  });

  it("uses the authenticated workforce endpoint", () => {
    assert.match(
      source,
      /\/api\/admin\/executive-agent\/workforce/
    );
  });

  it("does not retrieve intelligence until opened", () => {
    assert.match(source, /if \(!open\) return/);
  });

  it("uses read-only authenticated retrieval", () => {
    assert.match(source, /method: "GET"/);
    assert.match(source, /credentials: "same-origin"/);
    assert.match(source, /cache: "no-store"/);
  });

  it("cancels abandoned retrieval requests", () => {
    assert.match(source, /new AbortController/);
    assert.match(source, /controller\.abort\(\)/);
  });

  it("uses existing agent identities for portraits", () => {
    assert.match(
      source,
      /encodeURIComponent\(agent\.id\)/
    );
  });

  it("provides unavailable portrait fallback", () => {
    assert.match(source, /onError=\{\(\) => setFailed\(true\)\}/);
    assert.match(source, /Portrait unavailable/);
  });

  it("preserves unknown operational counts", () => {
    assert.match(source, /value \?\? "Unknown"/);
  });

  it("does not fabricate restricted town data", () => {
    assert.match(source, /data\.townSourceStatus/);
    assert.match(source, /!data\.town/);
  });

  it("does not introduce mutation requests", () => {
    assert.doesNotMatch(
      source,
      /method:\s*"(POST|PUT|PATCH|DELETE)"/
    );
  });

  it("does not embed credentials or raw storage fields", () => {
    assert.doesNotMatch(
      source,
      /apiKey|blobPath|llmApiKeyEnc|dangerouslySetInnerHTML/
    );
  });
});
