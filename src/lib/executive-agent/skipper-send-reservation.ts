import "server-only";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";

/** Insert-only reservation. Never delete or automatically retry an uncertain send.
 * Initial outreach is unique per member; identical follow-ups are unique per member.
 * The caller must verify approval, recipient and mailbox before calling.
 */
export async function reserveSkipperSend(
  db: MySql2Database<typeof schema>,
  input: { approvalId: string; memberId: number; recipientEmail: string; subject: string; bodyText: string; purpose: string },
): Promise<string> {
  const key = input.purpose === "initial_outreach"
    ? [input.memberId, "initial"]
    : [input.memberId, "followup", input.subject, input.bodyText];
  const id = "skipper-" + createHash("sha256").update(JSON.stringify(key)).digest("hex");
  // A duplicate primary key or any database failure must abort transmission.
  await db.transaction(async tx => {
    // Deletion must acquire the same member row lock before checking reservations.
    const [member] = await tx.select({ email: schema.marketplaceUsers.email })
      .from(schema.marketplaceUsers)
      .where(eq(schema.marketplaceUsers.id, input.memberId))
      .for("update");
    if (!member || member.email !== input.recipientEmail) {
      throw new Error("Registered recipient no longer matches.");
    }
    await tx.insert(schema.emailNotifications).values({
    id,
    userId: input.memberId,
    recipientEmail: input.recipientEmail,
    subject: input.subject,
    body: input.bodyText,
    emailType: "SKIPPER_OUTREACH",
    status: "PENDING",
    metadata: JSON.stringify({ approvalId: input.approvalId, purpose: input.purpose, reconciliationRequired: true }),
    });
  });
  return id;
}
