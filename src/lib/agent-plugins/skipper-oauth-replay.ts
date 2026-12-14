import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

export async function consumeSkipperOAuthState(
  state: string
): Promise<boolean> {
  const stateHash = createHash("sha256")
    .update(state, "utf8")
    .digest("hex");

  try {
    const db = await getDb();

    await db.execute(sql`
      INSERT INTO skipper_oauth_consumed_states
        (stateHash)
      VALUES (${stateHash})
    `);

    return true;
  } catch {
    // Duplicate state or unavailable storage:
    // fail closed without contacting Google.
    return false;
  }
}
