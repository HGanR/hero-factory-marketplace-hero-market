import {
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-agent-persistence";

export const WORKFORCE_CREATION_ACTION =
  "createWorkforceAgent" as const;

export const WORKFORCE_CREATION_TARGET =
  "workforce_creation" as const;

export const WORKFORCE_CREATION_COMMAND =
  "Create workforce agent:" as const;

export function validateWorkforceCreationProposal(
  input: {
    prompt: unknown;
    mode: unknown;
    payload: unknown;
    proposedActionCount: unknown;
  }
) {
  if (input.mode !== "write_request") {
    return {
      ok: false as const,
      message:
        "Workforce creation requires explicit write-request mode.",
    };
  }

  if (
    typeof input.prompt !== "string" ||
    input.prompt.length > 16000 ||
    !input.prompt.trim().startsWith(
      WORKFORCE_CREATION_COMMAND
    ) ||
    !input.prompt.trim().slice(
      WORKFORCE_CREATION_COMMAND.length
    ).trim()
  ) {
    return {
      ok: false as const,
      message:
        "Use the explicit Create workforce agent: command.",
    };
  }

  if (input.proposedActionCount !== 1) {
    return {
      ok: false as const,
      message:
        "Workforce creation must be reviewed as a single action.",
    };
  }

  const parsed =
    WorkforceAgentCreationPayloadSchema.safeParse(
      input.payload
    );

  if (!parsed.success) {
    return {
      ok: false as const,
      message:
        "A complete governed agent design is required.",
    };
  }

  return {
    ok: true as const,
    proposedAction: WORKFORCE_CREATION_ACTION,
    targetType: WORKFORCE_CREATION_TARGET,
    targetId: null,
    payload: parsed.data,
    title: `Create governed draft: ${parsed.data.design.name}`,
    operationalAuthority: false as const,
    requiresApproval: true as const,
  };
}
