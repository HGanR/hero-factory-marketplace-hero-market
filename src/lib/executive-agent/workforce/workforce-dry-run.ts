import {
  parseWorkforceCreationCommand,
} from "./workforce-creation-command";

export function evaluateWorkforceDryRun(input: {
  prompt: string;
  mode: string;
  dryRun?: boolean;
}) {
  if (input.dryRun !== true) {
    return null;
  }

  const parsed = parseWorkforceCreationCommand(
    input.prompt,
    input.mode
  );

  if (!parsed.recognized) {
    return null;
  }

  const base = {
    dryRun: true as const,
    persisted: false as const,
    operationalAuthority: false as const,
    requiresApproval: [],
    recommendedActions: [],
    charts: [],
    suggestedMemoryItems: [],
    plannerMeta: {
      reasoningMode: "deterministic" as const,
      confidence: 1,
      proposedApprovalsCount: 0,
    },
  };

  if (!parsed.ok) {
    return {
      ...base,
      valid: false as const,
      answer:
        "Workforce design rejected. Submit a complete, valid structured design in write-request mode. No approval or agent was created.",
      insights: [],
    };
  }

  const design = parsed.payload.design;

  return {
    ...base,
    valid: true as const,
    design,
    answer: [
      "WORKFORCE DESIGN VALIDATED",
      "",
      `Agent: ${design.name}`,
      `Role: ${design.role}`,
      `Runtime: ${design.runtimeType}`,
      `Purpose: ${design.purpose}`,
      "",
      "Proposed duties:",
      ...design.duties.map(
        (duty, index) => `${index + 1}. ${duty}`
      ),
      "",
      "Initial lifecycle: draft",
      "Operational authority: not granted",
      "Creation requires separate administrator approval.",
      "Building assignment requires separate approval.",
      "Activation requires separate approval.",
      "",
      "Dry-run only. No approval or agent was created.",
    ].join("\n"),
    insights: [{
      title: "Workforce design validation",
      detail:
        "The structured design satisfies the workforce creation schema. Operational competency has not been evaluated.",
    }],
  };
}
