import { eq, and, gt } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { authNonces } from "@/lib/db/schema";
import { ensureAuthNoncesTable } from "./nonce-db";

/** Atomically consume exactly one matching, unexpired challenge. */
export async function consumeNonce(walletAddress: string, nonce: string): Promise<boolean> {
  try {
    const db = await getDb();
    await ensureAuthNoncesTable(db);
    const [result] = await db.delete(authNonces).where(and(
      eq(authNonces.walletAddress, walletAddress),
      eq(authNonces.nonce, nonce),
      gt(authNonces.expiresAt, new Date())
    ));
    return result.affectedRows === 1;
  } catch {
    return false;
  }
}
