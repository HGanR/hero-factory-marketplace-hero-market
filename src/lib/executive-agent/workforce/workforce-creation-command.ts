import {
  WORKFORCE_CREATION_COMMAND,
  validateWorkforceCreationProposal,
} from "./workforce-creation-proposal";

export function isWorkforceCreationCommand(
  prompt: unknown
): prompt is string {
  return (
    typeof prompt === "string" &&
    prompt.trim().toLowerCase().startsWith(
      WORKFORCE_CREATION_COMMAND.toLowerCase()
    )
  );
}

export function parseWorkforceCreationCommand(
  prompt: unknown,
  mode: unknown
) {
  if (!isWorkforceCreationCommand(prompt)) {
    return {
      recognized: false as const,
    };
  }

  if (
    mode !== "write_request" ||
    prompt.length > 16000
  ) {
    return {
      recognized: true as const,
      ok: false as const,
      message:
        "Workforce creation requires explicit write-request mode and a bounded design.",
    };
  }

  let design: unknown;

  try {
    design = JSON.parse(
      prompt.trim().slice(
        WORKFORCE_CREATION_COMMAND.length
      ).trim()
    );
  } catch {
    return {
      recognized: true as const,
      ok: false as const,
      message:
        "Provide a complete structured agent design before requesting creation.",
    };
  }

  const proposal = validateWorkforceCreationProposal({
    prompt:
      WORKFORCE_CREATION_COMMAND +
      prompt.trim().slice(
        WORKFORCE_CREATION_COMMAND.length
      ),
    mode,
    payload: { design },
    proposedActionCount: 1,
  });

  return {
    recognized: true as const,
    ...proposal,
  };
}
