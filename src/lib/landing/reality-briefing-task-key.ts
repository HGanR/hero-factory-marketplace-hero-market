import { createHash } from "node:crypto";

/** Stable identity for a confirmed briefing, scoped to its CRM owner and contact.
 * Visitor text is data only. No visitor-supplied task IDs or agent instructions.
 */
export function realityBriefingTaskId(ownerUserId: number, contactId: string, needs: string): string {
  const hex = createHash("sha256")
    .update(JSON.stringify(["reality-atlas-review-v1", ownerUserId, contactId, needs.trim()]))
    .digest("hex");
  return [hex.slice(0,8), hex.slice(8,12), "8"+hex.slice(13,16),
    "a"+hex.slice(17,20), hex.slice(20,32)].join("-");
}
