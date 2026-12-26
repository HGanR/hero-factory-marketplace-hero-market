/** Display-only controls: match an entire utterance, never a clause in an
 * operational instruction. These commands cannot delegate, authorize or write. */
export type WorkforceDisplayCommand = "show" | "hide";

const target = "(?:(?:me|us) )?(?:all of )?(?:(?:my|our|the) )?(?:(?:all|entire|full|complete|current) )*(?:ai )?(?:workforce(?: (?:network|list|roster|display))?|employees?(?: (?:list|network|roster))?|agents?(?: (?:list|network|roster))?)";
const show = new RegExp("^(?:show|display|open|bring up|pull up|pull of|call up|reveal|expand|list|turn on|let me see) " + target + "$");
const hide = new RegExp("^(?:hide|close|dismiss|collapse|retract|turn off|put away) " + target + "$");
const toggle = new RegExp("^(?:turn|toggle|switch) " + target + " (on|off)$");

export function resolveWorkforceDisplayCommand(input: unknown): WorkforceDisplayCommand | null {
  if (typeof input !== "string" || input.length > 240) return null;
  let normalized = input.toLowerCase().replace(/[.,!?;:]/g, " ").replace(/\s+/g, " ").trim();
  normalized = normalized.replace(/^(?:(?:hey|ok|okay) )?skipper +/, "");
  normalized = normalized.replace(/^(?:(?:please|go ahead and|(?:can|could|would|will) you) )+/, "");
  normalized = normalized.replace(/(?: (?:please|for me|on (?:the )?screen|in (?:the )?command center))+$/, "");
  if (show.test(normalized)) return "show";
  if (hide.test(normalized)) return "hide";
  const switched = toggle.exec(normalized);
  return switched ? switched[1] === "on" ? "show" : "hide" : null;
}

export function workforceDisplayAcknowledgement(command: WorkforceDisplayCommand): string {
  return command === "show"
    ? "Opening the workforce view. Your authorized employee registry may take a moment to load."
    : "Hiding the workforce view. No employee or task status has changed.";
}

/** Two balanced side rails; every entry is retained, even when scrolling is necessary. */
export function splitWorkforceRails<T>(entries: readonly T[]): readonly [T[], T[]] {
  const midpoint = Math.ceil(entries.length / 2);
  return [entries.slice(0, midpoint), entries.slice(midpoint)];
}
