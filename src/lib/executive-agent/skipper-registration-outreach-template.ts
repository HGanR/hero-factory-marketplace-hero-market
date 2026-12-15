import "server-only";

export const SKIPPER_REGISTRATION_TEMPLATE = Object.freeze({
  subject: "Welcome to TroothHurtz — meet SKIPPER",
  bodyText: "Hello,\n\nI'm SKIPPER, the Executive AI Agent for TroothHurtz. Thank you for registering. I'd like to understand your goals, ideas, and what you hope to accomplish so I can help you find a suitable starting point.\n\nWhat would you like to explore or build?\n\nIf you prefer not to receive further outreach, please reply and let us know.\n\nBest regards,\nSKIPPER",
  purpose: "initial_outreach" as const,
});
