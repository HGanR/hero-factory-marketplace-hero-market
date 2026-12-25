import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  composeExecutiveOrchestratorAnswer,
} from "../executive-orchestrator-answer";

const report = "Registered AI agents: 2.";
const warning = "Correspondence proposal could not be prepared.";

const defaults = {
  reasoningSummary: "Unverified planner summary.",
  insights: [],
  requiresApprovalCount: 0,
  dryRunWriteDetected: false,
};

describe("SKIPPER workforce governance notices", () => {
  it("preserves correspondence warnings alongside workforce reports", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      governanceNotices: [warning],
    });

    assert.match(answer, /Registered AI agents: 2/);
    assert.ok(answer.includes(warning));
    assert.doesNotMatch(answer, /Unverified planner summary/);
  });

  it("preserves warnings when workforce retrieval fails", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport:
        "Workforce intelligence could not be verified.",
      governanceNotices: [warning],
    });

    assert.match(answer, /could not be verified/);
    assert.ok(answer.includes(warning));
  });

  it("preserves governance notices without workforce reports", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      reasoningSummary: "",
      governanceNotices: [warning],
    });

    assert.ok(answer.includes(warning));
  });

  it("deduplicates repeated governance notices", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      governanceNotices: [warning, warning],
    });

    assert.equal(answer.split(warning).length - 1, 1);
  });

  it("ignores blank governance notices", () => {
    assert.equal(
      composeExecutiveOrchestratorAnswer({
        ...defaults,
        groundedWorkforceReport: report,
        governanceNotices: ["", "  "],
      }),
      report
    );
  });

  it("preserves additional readable tool insights", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      insights: [
        {
          title: "getAiRevenueOsStatus",
          detail: "Revenue OS status available.",
        },
      ],
    });

    assert.ok(answer.includes(report));
    assert.match(answer, /Revenue OS status available/);
  });

  it("does not duplicate the workforce report", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      insights: [
        {
          title: "getExecutiveWorkforceIntelligence",
          detail: report,
        },
      ],
    });

    assert.equal(answer, report);
  });

  it("does not append raw JSON tool payloads", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      insights: [
        {
          title: "otherTool",
          detail: '{"internal":"record"}',
        },
      ],
    });

    assert.equal(answer, report);
  });

  it("preserves approval notifications with governance notices", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      governanceNotices: [warning],
      requiresApprovalCount: 1,
    });

    assert.ok(answer.includes(warning));
    assert.match(answer, /1 proposal\(s\) queued/);
  });

  it("preserves dry-run notifications with governance notices", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      governanceNotices: [warning],
      dryRunWriteDetected: true,
    });

    assert.ok(answer.includes(warning));
    assert.match(answer, /Dry run:/);
  });

  it("bounds additional insight lines", () => {
    const answer = composeExecutiveOrchestratorAnswer({
      ...defaults,
      groundedWorkforceReport: report,
      maxInsightLines: 1,
      insights: [
        { title: "one", detail: "First verified detail." },
        { title: "two", detail: "Second verified detail." },
      ],
    });

    assert.match(answer, /First verified detail/);
    assert.doesNotMatch(answer, /Second verified detail/);
  });

  it("connects correspondence issues independently of planner reasoning", () => {
    const source = readFileSync(
      "src/lib/executive-agent/executive-agent-orchestrator.ts",
      "utf8"
    );

    assert.match(
      source,
      /governanceNotices: correspondenceIssues/
    );
  });
});
