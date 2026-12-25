import { z } from "zod";

export const WORKFORCE_AGENT_DESIGN_VERSION = "1.0.0";

export const WORKFORCE_AGENT_RUNTIME_TYPES = [
  "general",
  "receptionist",
  "concierge",
] as const;

const safeText = (max: number) =>
  z.string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      value => !/[\x00-\x1f\x7f]/.test(value),
      "Control characters are not permitted."
    );

export const WorkforceAgentDesignSchema = z.object({
  name: safeText(120).refine(
    value => value.toUpperCase() !== "SKIPPER",
    "Reserved executive identity."
  ),
  role: safeText(120),
  purpose: safeText(255),
  duties: z.array(safeText(500)).min(1).max(20),
  runtimeType: z.enum(
    WORKFORCE_AGENT_RUNTIME_TYPES
  ).default("general"),
}).strict();

export type WorkforceAgentDesign = z.infer<
  typeof WorkforceAgentDesignSchema
>;

export function buildWorkforceAgentDraft(
  raw: unknown
) {
  const design = WorkforceAgentDesignSchema.parse(raw);

  return {
    version: WORKFORCE_AGENT_DESIGN_VERSION,
    name: design.name,
    description: design.purpose,
    role: design.role,
    agentRuntimeType: design.runtimeType,
    status: "draft" as const,
    systemPrompt: [
      `Role: ${design.role}`,
      `Purpose: ${design.purpose}`,
      "",
      "Assigned responsibilities:",
      ...design.duties.map(
        (duty, index) => `${index + 1}. ${duty}`
      ),
      "",
      "Governance:",
      "Do not claim executive authority.",
      "Do not claim access to unassigned knowledge.",
      "Do not perform unauthorized external actions.",
      "Escalate unresolved requests for human review.",
      "Operational activation requires separate approval.",
    ].join("\n"),
    permissions: [] as string[],
    knowledgeSources: [] as string[],
    requiresApproval: true as const,
    activationRequiresSeparateApproval: true as const,
    buildingAssignmentRequiresSeparateApproval: true as const,
  };
}
