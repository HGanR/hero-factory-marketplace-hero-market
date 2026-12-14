export function isSkipperEmailRequest(prompt: string): boolean {
  return /\b(?:compose|prepare|draft|send|write)\b/i.test(prompt) &&
    /\b(?:email|e-mail)\b/i.test(prompt);
}

export function filterSkipperCorrespondenceActions<
  T extends { action: string }
>(prompt: string, actions: T[]): T[] {
  const emailRequested = isSkipperEmailRequest(prompt);

  const filtered = actions.filter(action =>
    emailRequested
      ? action.action === "sendMemberOutreachEmail"
      : action.action !== "sendMemberOutreachEmail"
  );

  return emailRequested && filtered.length !== 1
    ? []
    : filtered;
}
