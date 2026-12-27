/**
 * Deterministic executive correspondence command boundary.
 * A recognized request never falls through to the general model planner.
 * A campaign proposal is not execution authority.
 */
export type SkipperConversationCommand =
  | { kind: "status" }
  | { kind: "clarify"; answer: string; audience?: "pending_accounts"; reason?: "specialist_scope_required" }
  | { kind: "grant"; audience: "pending_accounts" | "future_enrollments"; durationHours: number; replies: boolean; notify: boolean; specialistConsultation?: true }
  | { kind: "control"; action: "suspend" | "revoke"; workflows: readonly ("registration_outreach" | "incoming_reply")[] };

const correspondence = /\b(?:outreach|reach[ -]?out|correspondence|emails?|incoming repl(?:y|ies)|registration(?:s)?|pending accounts?|registered participants?)\b/;
const campaign = /\b(?:outreach|reach[ -]?out|correspondence|emails?)\b/;
const pending = /\b(?:pending (?:registered )?(?:accounts?|participants?|registrations?|members?)|(?:already|previously) registered (?:accounts?|participants?|members?)|existing (?:registered )?(?:accounts?|participants?|members?))\b/;
const future = /\b(?:newly enrolled registrations|future enrollments|new enrollments|newly enrolled participants)\b/;
const explicit = /\b(?:i authorize you|i am authorizing you|i'm authorizing you|i hereby authorize you|i grant you authority)\b/;

export function parseSkipperConversationCommand(input: string): SkipperConversationCommand | null {
  if (typeof input !== "string" || input.length > 16000) return null;
  const text = input.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()
    .replace(/^(?:hey\s+)?skipper\b[,!:.\s-]*/, "");
  if (!correspondence.test(text) && !future.test(text)) return null;

  // Only explicit imperative stop commands. A question, quoted instruction,
  // hypothetical, or message from another person is not a permission change.
  const control = text.match(/^(?:please )?(suspend|pause|revoke|stop) (?:all |the )?(standing correspondence|correspondence|outreach|registration outreach|incoming replies|incoming correspondence)(?: authority)?[.!]?$/);
  if (control) {
    const action = control[1] === "revoke" ? "revoke" : "suspend";
    const workflows = /incoming/.test(control[2]) ? ["incoming_reply"] as const
      : /outreach/.test(control[2]) ? ["registration_outreach"] as const
      : ["registration_outreach", "incoming_reply"] as const;
    return { kind: "control", action, workflows };
  }

  const status = /\b(?:status|briefing|report|progress|how many|how much time|how long|responses received|who responded|who has responded|time remaining|authorization remaining)\b/.test(text);
  if (status && (campaign.test(text) || /\b(?:incoming repl(?:y|ies)|responded|responses? received)\b/.test(text)) && !explicit.test(text) && !/\b(?:initiate|start|launch|grant|authorize|resume|extend|renew)\b/.test(text)) {
    return { kind: "status" };
  }

  const timed = /\b(?:hours?|hrs?|days?|authorization|authorizing|authorize|authority|campaign)\b/.test(text);
  const asksCampaign = (campaign.test(text) || ((pending.test(text) || future.test(text)) && /\bcontact\b/.test(text))) && (pending.test(text) || future.test(text) || timed);
  if (!asksCampaign) {
    // Ambiguous control or authorization must not fall through to an LLM write proposal.
    if (campaign.test(text) && /\b(?:suspend|pause|revoke|stop|extend|renew|resume|authorize|authorization|authority)\b/.test(text)) {
      return { kind: "clarify", answer: "Specify registration outreach or incoming correspondence, and the exact action. No authority has changed." };
    }
    return null;
  }
  if (/[“”"\x60]/.test(text) || /\b(?:if|hypothetical|example|pretend|simulate|test|do not|don't|never|not|would|could|someone|said|quoted|unless|cancel)\b/.test(text) || text.includes("?")) {
    return { kind: "clarify", answer: "This sounds conditional, quoted, or hypothetical. No campaign or authority has been activated." };
  }

  if (!explicit.test(text)) {
    return { kind: "clarify", answer: "Please state your explicit authorization and the duration, for example: I authorize you to conduct outreach to pending accounts for the next 72 hours. No authority has changed." };
  }

  if (pending.test(text) === future.test(text)) {
    return { kind: "clarify", answer: "Specify either existing pending accounts or newly enrolled registrations. No authority has changed." };
  }
  const durations = [...text.matchAll(/\b(\d{1,4}|seventy[ -]two)\s*(hours?|hrs?|days?)\b/g)];
  if (durations.length !== 1 || /(?:\d+\.\d+|\bminus\s+\d+|-\s*\d+)\s*(?:hours?|hrs?|days?)\b/.test(text)) {
    return { kind: "clarify", answer: "Specify exactly one whole-number duration in hours or days. No authority has changed." };
  }
  const value = /^seventy/.test(durations[0][1]) ? 72 : Number(durations[0][1]);
  const durationHours = value * (durations[0][2].startsWith("day") ? 24 : 1);
  if (!Number.isSafeInteger(durationHours) || durationHours < 1 || durationHours > 720) {
    return { kind: "clarify", answer: "The authorization duration must be from 1 to 720 hours. No authority has changed." };
  }

  const audience = pending.test(text) ? "pending_accounts" : "future_enrollments";
  // The existing forward-only workflow has an exact, intentionally narrow
  // live-grant grammar. Pending campaigns are recognized for preflight only.
  if (audience === "future_enrollments" &&
      !/^(?:please )?(?:i authorize you|i am authorizing you|i'm authorizing you|i hereby authorize you|i grant you authority) to (?:conduct outreach to|contact) (?:newly enrolled registrations|future enrollments|new enrollments|newly enrolled participants) for (?:the next )?(?:\d{1,4}|seventy[ -]two)\s*(?:hours?|hrs?|days?)[.!]?$/.test(text)) {
    return { kind: "clarify", answer: "For a new-registration-only grant, state the audience and duration without additional permissions. No authority has changed." };
  }
  // Recognize only explicit, bounded internal consultation instructions.
  // This is proposal metadata, never operational authority.
  const consultation = audience === "pending_accounts" &&
    /(?:^|[.;,]\s*|\band\s+)(?:consult|communicate with) (?:the )?(?:appropriate )?authorized (?:specialist )?agents within our system\b/.test(text);
  // A wider agent-related request must not be silently narrowed to outreach.
  // Require the explicit scoped consultation grammar until V3 can be stored.
  if (!consultation && /\b(?:agents?|specialists?|delegat(?:e|es|ed|ing|ion)|consult(?:s|ed|ing|ation)?)\b/.test(text)) {
    return { kind: "clarify", reason: "specialist_scope_required", answer: "Specify whether you want consultation with authorized specialist agents within our system. No partial authorization was recorded." };
  }
  return {
    kind: "grant", audience, durationHours,
    ...(consultation ? { specialistConsultation: true as const } : {}),
    replies: /\b(?:respond|responses?|replies|reply|continue (?:the )?conversation|correspondence)\b/.test(text),
    notify: /\b(?:notify|notification|alert|inform|let me know)\b/.test(text)
  };
}
