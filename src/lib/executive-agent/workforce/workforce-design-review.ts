import {
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-agent-persistence";

export function parseWorkforceDesignReview(
  payloadJson: unknown
) {
  if (
    typeof payloadJson !== "string" ||
    payloadJson.length === 0 ||
    payloadJson.length > 100000
  ) return null;

  try {
    const parsed =
      WorkforceAgentCreationPayloadSchema.safeParse(
        JSON.parse(payloadJson)
      );

    if (!parsed.success) return null;

    return {
      design: parsed.data.design,
      initialStatus: "draft" as const,
      operationalAuthority: false as const,
      activationRequiresSeparateApproval: true as const,
      buildingAssignmentRequiresSeparateApproval: true as const,
    };
  } catch {
    return null;
  }
}
