/**
 * From Imagination to Monetization — deterministic, draft-only coaching.
 * Facts must be supplied by the member and reviewed by an operator.
 * No recipient, database, provider, approval, scheduler or send capability.
 */
export const ROADMAP_VERSION = "2026-12-21.v1";
const steps = [
  { id: "vision", question: "What would you like to build, and what would success look like for you?", action: "Describe one idea or business goal in your own words.", services: [] },
  { id: "resources", question: "What skills, experience, tools or digital assets can you already bring to this idea? What is your biggest obstacle?", action: "List the resources you are comfortable sharing and one constraint.", services: ["Education & Community"] },
  { id: "offer", question: "Who would benefit from your idea, and what problem would they pay you to solve?", action: "Write one offer for one specific customer group.", services: ["Business Growth", "AI Agent Studio"] },
  { id: "validation", question: "What feedback or evidence do you have that customers need this offer? If none yet, which small test could you run?", action: "Speak with prospective customers or test a simple prototype before investing heavily.", services: ["Business Growth", "Consultations"] },
  { id: "foundation", question: "What business setup, ownership records or operational systems are still missing before you launch?", action: "Identify the records, permissions and processes you need; seek qualified advice for regulated decisions.", services: ["Digital Trust & Smart Trust OS", "Sovereign ID", "Financial Readiness"] },
  { id: "build", question: "What is the simplest version of your product or service you can deliver to a real customer?", action: "Choose a small deliverable and one practical milestone.", services: ["Digital Presence", "AI Agent Studio", "NFT Studio & Digital Assets", "Recording Studio"] },
  { id: "launch", question: "How will you reach your first customers, deliver the offer, and measure whether it is working?", action: "Write a launch plan with a measurable outcome and a review date.", services: ["Business Growth", "Digital Presence", "Hosting & Virtual Events"] },
  { id: "scale", question: "Which part of your existing operation is repeatable, and what would help you serve more customers reliably?", action: "Review actual outcomes, costs, capacity and customer retention before expanding.", services: ["Business Growth", "AI Agent Studio", "Financial Readiness"] },
] as const;

export type RoadmapStage = typeof steps[number]["id"];
export type RoadmapAnswers = Partial<Record<RoadmapStage, string>>;
export type RoadmapDraft = {
  version: typeof ROADMAP_VERSION;
  state: "draft" | "paused" | "review";
  stage: RoadmapStage | null;
  completed: RoadmapStage[];
  suggestedServices: readonly string[];
  nextAction: string | null;
  email: { subject: string; bodyText: string } | null;
};

const focusServices = {
  creative: ["Education & Community", "Business Growth", "Consultations", "Digital Presence", "Recording Studio", "NFT Studio & Digital Assets", "Hosting & Virtual Events", "Financial Readiness", "Digital Trust & Smart Trust OS", "Sovereign ID"],
  service_business: ["Education & Community", "Business Growth", "Consultations", "Digital Presence", "AI Agent Studio", "Financial Readiness", "Digital Trust & Smart Trust OS", "Sovereign ID"],
  digital_product: ["Education & Community", "Business Growth", "Consultations", "Digital Presence", "AI Agent Studio", "NFT Studio & Digital Assets", "Financial Readiness", "Digital Trust & Smart Trust OS", "Sovereign ID"],
  virtual_experience: ["Education & Community", "Business Growth", "Consultations", "Digital Presence", "AI Agent Studio", "NFT Studio & Digital Assets", "Hosting & Virtual Events", "Financial Readiness", "Digital Trust & Smart Trust OS", "Sovereign ID"],
  undecided: ["Education & Community", "Consultations", "Business Growth"],
} as const;
export type RoadmapFocus = keyof typeof focusServices;

const blank = (state: "paused" | "review"): RoadmapDraft => ({
  version: ROADMAP_VERSION, state, stage: null, completed: [],
  suggestedServices: [], nextAction: null, email: null,
});

/**
 * Caller supplies explicitly reviewed answers; no inference from raw email or
 * identity/financial data. A paused or malformed record never produces copy.
 * This output is not an authorization or an approved message.
 */
export function createEntrepreneurRoadmapDraft(input: unknown): RoadmapDraft {
  if (!input || typeof input !== "object" || Array.isArray(input)) return blank("review");
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some(key => !["participation", "answers", "focus"].includes(key))) return blank("review");
  if (record.participation === "paused" || record.participation === "declined") return blank("paused");
  if (record.participation !== "confirmed") return blank("review");
  if (!record.answers || typeof record.answers !== "object" || Array.isArray(record.answers)) return blank("review");
  const answers = record.answers as Record<string, unknown>;
  if (record.focus !== undefined && (typeof record.focus !== "string" || !Object.prototype.hasOwnProperty.call(focusServices, record.focus))) return blank("review");
  const focus = (record.focus ?? "undecided") as RoadmapFocus;
  const relevant: readonly string[] = focusServices[focus];
  if (Object.keys(answers).some(key => !steps.some(step => step.id === key))) return blank("review");
  for (const answer of Object.values(answers)) {
    if (typeof answer !== "string" || answer.length > 2000 || !answer.trim()) return blank("review");
  }
  const completed: RoadmapStage[] = [];
  for (const step of steps) {
    if (!Object.prototype.hasOwnProperty.call(answers, step.id)) {
      // Do not skip unanswered stages or infer completion from later answers.
      const greeting = completed.length === 0
        ? "I'm SKIPPER, the Executive AI Agent for TroothHurtz. You do not need to know every tool or service to get started. Let's begin with your idea and identify one practical next step."
        : "Thank you for sharing your progress. Let's focus on one next step rather than adding more tools before you need them.";
      return {
        version: ROADMAP_VERSION, state: "draft", stage: step.id, completed,
        suggestedServices: [...step.services].filter(service => relevant.includes(service)), nextAction: step.action,
        email: {
          subject: completed.length === 0 ? "Where would you like to begin?" : "Your next step: from imagination to monetization",
          bodyText: [
            "Hello,", "", greeting, "", step.question, "", step.action, "",
            "Please share only what you are comfortable providing. Do not send passwords, private keys, identity documents or account numbers.",
            "We can work at your pace. No income or business results are guaranteed.",
            "If you would rather pause or stop these messages, please let us know.", "", "SKIPPER", "TroothHurtz Platform"
          ].join("\n"),
        },
      };
    }
    completed.push(step.id);
  }
  return {
    version: ROADMAP_VERSION, state: "review", stage: null, completed,
    suggestedServices: [], nextAction: "Review the member's actual outcomes and agree on a next milestone together.", email: null,
  };
}
