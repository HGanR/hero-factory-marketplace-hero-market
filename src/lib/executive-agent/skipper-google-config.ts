import "server-only";

export const SKIPPER_GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
] as const;

/** Dedicated credentials; never fall back to shared Google agent configuration. */
export function getSkipperGoogleConfig() {
  const clientId = process.env.SKIPPER_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.SKIPPER_GOOGLE_CLIENT_SECRET?.trim();
  const agentId = process.env.SKIPPER_OUTREACH_AGENT_ID?.trim();
  const mailbox = process.env.SKIPPER_OUTREACH_MAILBOX?.trim();
  const redirectUri = process.env.SKIPPER_GOOGLE_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !agentId || !mailbox || !redirectUri) {
    throw new Error("Dedicated SKIPPER OAuth configuration is incomplete.");
  }
  const callback = new URL(redirectUri);
  if (callback.protocol !== "https:" || callback.pathname !== "/api/agent-plugins/oauth/google/callback" || callback.search || callback.hash || callback.username || callback.password) {
    throw new Error("Invalid SKIPPER OAuth callback configuration.");
  }
  return { clientId, clientSecret, agentId, mailbox, redirectUri, scopes: [...SKIPPER_GMAIL_SCOPES] };
}
