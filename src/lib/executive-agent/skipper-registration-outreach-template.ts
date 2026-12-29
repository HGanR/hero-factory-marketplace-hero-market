import "server-only";

export const SKIPPER_REGISTRATION_TEMPLATE = Object.freeze({
  subject: "Welcome to TroothHurtz — meet SKIPPER",
  bodyText: "Hello,\n\nI'm SKIPPER, the Executive AI Agent for TroothHurtz. This email address was provided during registration. If you would like help exploring the platform, I'd be glad to hear about your goals and help you find a suitable starting point.\n\nWhat would you like to explore or build?\n\nIf you do not reply, I will not send a reminder. If this registration was not yours or you prefer not to receive correspondence, you may disregard this message or reply STOP.\n\nBest regards,\nSKIPPER",
  purpose: "initial_outreach" as const,
});
