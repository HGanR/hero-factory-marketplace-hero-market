import "server-only";
import type { AgentExecutionContext } from "@/lib/agent-plugins/types";
import { fetchGoogleJson } from "@/lib/agent-plugins/google-fetch";

/** Call before any outreach provider operation. No fallback to another agent or mailbox. */
export async function assertSkipperOutreachMailbox(ctx: AgentExecutionContext): Promise<void> {
  const expectedAgent = process.env.SKIPPER_OUTREACH_AGENT_ID;
  const expectedMailbox = process.env.SKIPPER_OUTREACH_MAILBOX;
  if (!expectedAgent || !expectedMailbox || ctx.agentId !== expectedAgent || !ctx.accessToken) {
    throw new Error("SKIPPER outreach mailbox is not configured for this agent.");
  }
  const profile = await fetchGoogleJson(ctx, "https://gmail.googleapis.com/gmail/v1/users/me/profile", { method: "GET" }) as { emailAddress?: string };
  if (!profile.emailAddress || profile.emailAddress.trim().toLowerCase() !== expectedMailbox.trim().toLowerCase()) {
    throw new Error("SKIPPER outreach mailbox identity mismatch.");
  }
}
