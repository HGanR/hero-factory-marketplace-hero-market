import "server-only";
import { invokeLlmForAgent } from "@/lib/npc/llm";
import { buildSkipperCommercialReplyMessages, type CommercialReplyInput } from "./skipper-commercial-reply-prompt";

/** Synthetic fixtures only until member scope, provider privacy and authorization are verified.
 * No email delivery, persistence or privileged tools.
 */
export async function generateSkipperMockCommercialReply(
  scenario: "novice_trust" | "experienced_trust" | "membership",
  invoke: typeof invokeLlmForAgent = invokeLlmForAgent,
): Promise<string> {
  const fixtures: Record<typeof scenario, CommercialReplyInput> = {
    novice_trust: { subject: "Trust education", bodyText: "I am interested in establishing a trust. I have never administered one before." },
    experienced_trust: { subject: "Trust administration", bodyText: "I administer an existing trust and understand fiduciary duties and recordkeeping. I want to improve administration and research." },
    membership: { subject: "Community", bodyText: "What learning communities are available and how much do they cost?" },
  };
  if (!Object.prototype.hasOwnProperty.call(fixtures, scenario)) throw new Error("Unknown mock scenario.");
  const messages = buildSkipperCommercialReplyMessages(fixtures[scenario]);
  const result = await invoke(messages);
  const draft = result?.trim();
  if (!draft || draft.length > 12000 || draft.includes("\\u0000") || draft.includes(String.fromCharCode(0))) {
    throw new Error("Commercial reply draft unavailable or invalid.");
  }
  return draft;
}
