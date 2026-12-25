import {
  parseWorkforceCreationCommand,
} from "./workforce-creation-command";

export function prepareWorkforceStudioSubmission(
  command: unknown
) {
  if (
    typeof command !== "string" ||
    command.length > 16000
  ) return null;

  const parsed = parseWorkforceCreationCommand(
    command,
    "write_request"
  );

  if (!parsed.recognized || !parsed.ok) {
    return null;
  }

  return {
    prompt: command,
    mode: "write_request" as const,
    dryRun: true as const,
  };
}

export type WorkforceStudioSubmit =
  (command: string) => Promise<string>;
