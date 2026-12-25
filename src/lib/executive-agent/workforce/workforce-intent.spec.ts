import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isWorkforceIntelligenceRequest,
} from "./workforce-intent";

import {
  pickExecutiveReadTools,
  resolveExecutiveReadToolKey,
} from "../executive-agent-read-tool-picker";

import {
  buildDeterministicExecutiveIntentPlan,
  filterLlmReadToolsForPolicy,
} from "../executive-agent-intent-plan-pure";

import {
  defaultExecutiveReadScopes,
  type ExecutiveAgentScope,
} from "../executive-agent-policy";

const tool = "getExecutiveWorkforceIntelligence";

describe("SKIPPER workforce natural-language recognition", () => {
  const prompts = [
    "SKIPPER, how many AI agents do we have?",
    "Which agents are assigned to buildings?",
    "Which buildings in Troo Town need an agent?",
    "Show me our agent roster",
    "Which agents are missing their GLB characters?",
    "Which agents have profile images?",
    "Give me a workforce report",
    "List unassigned agents",
    "Who is stationed in the studios?",
    "Show me all NPCs",
    "Which buildings are without agents?",
    "Show the agent & building command center",
    "Give me a Troo Town overview",
    "Show our agent coverage",
    "Which agents have animations?",
  ];

  for (const prompt of prompts) {
    it(`recognizes: ${prompt}`, () => {
      assert.equal(
        isWorkforceIntelligenceRequest(prompt),
        true
      );

      assert.ok(
        pickExecutiveReadTools(prompt, null).includes(tool)
      );
    });
  }

  const unrelated = [
    "Hello SKIPPER",
    "What is today's revenue?",
    "Show pending client accounts",
    "Summarize Bentley campaign outputs",
    "Show website traffic",
    "Show Jarva conversations today",
    "Read the executive inbox",
    "",
  ];

  for (const prompt of unrelated) {
    it(`preserves unrelated routing: ${prompt || "(empty)"}`, () => {
      assert.equal(
        isWorkforceIntelligenceRequest(prompt),
        false
      );

      assert.ok(
        !pickExecutiveReadTools(prompt, null).includes(tool)
      );
    });
  }

  it("supports explicit tool selection", () => {
    assert.equal(resolveExecutiveReadToolKey(tool), tool);

    assert.ok(
      pickExecutiveReadTools("Show details", tool).includes(tool)
    );
  });

  it("permits policy-filtered LLM selection", () => {
    assert.deepEqual(
      filterLlmReadToolsForPolicy(
        [tool],
        new Set<ExecutiveAgentScope>(["read:agents"])
      ),
      [tool]
    );
  });

  it("rejects unauthorized LLM selection", () => {
    assert.deepEqual(
      filterLlmReadToolsForPolicy(
        [tool],
        new Set<ExecutiveAgentScope>(["read:crm"])
      ),
      []
    );
  });

  it("deduplicates explicit and natural-language routing", () => {
    assert.equal(
      pickExecutiveReadTools("Show workforce report", tool)
        .filter((name) => name === tool).length,
      1
    );
  });

  it("preserves deterministic read-only reporting", () => {
    const plan = buildDeterministicExecutiveIntentPlan({
      prompt: "How many AI agents do we have?",
      requestedTool: null,
      dashboardMode: null,
      selectedAgents: null,
      selectedClientId: null,
      granted: new Set(defaultExecutiveReadScopes()),
    });

    assert.ok(plan.readTools.includes(tool));
    assert.deepEqual(plan.proposedActions, []);
  });

  it("preserves permission enforcement in deterministic routing", () => {
    const plan = buildDeterministicExecutiveIntentPlan({
      prompt: "Show workforce report",
      requestedTool: tool,
      dashboardMode: null,
      selectedAgents: null,
      selectedClientId: null,
      granted: new Set<ExecutiveAgentScope>(["read:crm"]),
    });

    assert.ok(!plan.readTools.includes(tool));
  });
});
