import {
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-agent-persistence";

import {
  WORKFORCE_CREATION_COMMAND,
} from "./workforce-creation-proposal";

export function prepareVisualWorkforceDesign(
  input: {
    name: string;
    role: string;
    purpose: string;
    runtimeType: string;
    dutiesText: string;
  }
) {
  const parsed =
    WorkforceAgentCreationPayloadSchema.safeParse({
      design: {
        name: input.name,
        role: input.role,
        purpose: input.purpose,
        runtimeType: input.runtimeType,
        duties: input.dutiesText
          .split(/\r?\n/)
          .map(duty => duty.trim())
          .filter(Boolean),
      },
    });

  if (!parsed.success) {
    return {
      ok: false as const,
      issues: parsed.error.issues.map(issue => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    };
  }

  const command =
    WORKFORCE_CREATION_COMMAND +
    " " +
    JSON.stringify(parsed.data.design);

  if (command.length > 16000) {
    return {
      ok: false as const,
      issues: [{
        field: "design",
        message: "The complete design exceeds the command limit.",
      }],
    };
  }

  return {
    ok: true as const,
    design: parsed.data.design,
    command,
    initialStatus: "draft" as const,
    operationalAuthority: false as const,
  };
}
