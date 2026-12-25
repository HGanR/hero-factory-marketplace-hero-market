import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  composeExecutiveOrchestratorAnswer,
} from "../executive-orchestrator-answer";

const report =
  "Owner-scoped workforce report.\n" +
  "Registered AI agents: 2.\n" +
  "Agents with building bindings: 1.";

const defaults = {
  reasoningSummary: "There may be 500 agents.",
  insights: [],
  requiresApprovalCount: 0,
  dryRunWriteDetected: false,
};

const source = readFileSync(
  "src/lib/executive-agent/executive-agent-orchestrator.ts",
  "utf8"
);

describe("SKIPPER grounded conversational workforce reporting", () => {
  it("prioritizes retrieved intelligence over planner speculation", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
    });

    assert.equal(answer, report);
    assert.doesNotMatch(answer, /500 agents/);
  });

  it("preserves the complete workforce report", () => {
    const longReport = report + "\n" + "Verified record. ".repeat(100);

    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: longReport,
    });

    assert.equal(answer, longReport.trim());
  });

  it("preserves report line breaks", () => {
    assert.match(
      composeExecutiveOrchestratorAnswer({
        ...defaults,
        groundedWorkforceReport: report,
      }),
      /report\.\nRegistered AI agents/
    );
  });

  it("preserves existing non-workforce reasoning", () => {
    assert.equal(
      composeExecutiveOrchestratorAnswer({
        ...defaults,
        reasoningSummary: "Revenue analysis is ready.",
      }),
      "Revenue analysis is ready."
    );
  });

  it("preserves ordinary insight fallback", () => {
    assert.equal(
      composeExecutiveOrchestratorAnswer({
        ...defaults,
        reasoningSummary: "",
        insights: [
          { title: "Revenue", detail: "Revenue data available." },
        ],
      }),
      "Revenue data available."
    );
  });

  it("preserves queued approval notifications", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      requiresApprovalCount: 2,
    });

    assert.match(answer, /Registered AI agents: 2/);
    assert.match(answer, /2 proposal\(s\) queued/);
  });

  it("preserves dry-run notifications", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      dryRunWriteDetected: true,
    });

    assert.match(answer, /Dry run:/);
  });

  it("does not replace retrieval failures with speculation", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport:
        "Workforce intelligence could not be verified.",
    });

    assert.equal(
      answer,
      "Workforce intelligence could not be verified."
    );
  });

  it("connects the shared report formatter", () => {
    assert.match(
      source,
      /formatWorkforceReport\(\s*workforceData,\s*input\.prompt/
    );
  });

  it("recognizes workforce requests before retrieval", () => {
    assert.match(
      source,
      /isWorkforceIntelligenceRequest\(input\.prompt\)/
    );
  });

  it("requires authenticated owner-scoped report data", () => {
    assert.match(
      source,
      /workforceData\.accessScope !== "authenticated-owner"/
    );
  });

  it("requires read-only report data", () => {
    assert.match(
      source,
      /workforceData\?\.readOnly !== true/
    );
  });

  it("does not attach raw workforce records to the new insight", () => {
    assert.match(
      source,
      /title: r\.name,\s*detail: groundedWorkforceReport,\s*\}\);/
    );
  });

  it("passes grounded reports into the existing answer composer", () => {
    assert.match(
      source,
      /composeExecutiveOrchestratorAnswer\(\{\s*groundedWorkforceReport,/
    );
  });

  it("preserves the existing permission check", () => {
    assert.match(
      source,
      /if \(!canInvokeReadTool\(name, granted\)\)/
    );
  });
});
