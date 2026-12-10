import { cookies } from "next/headers";
import { verifyNpcAdminJwt, npcJwtPayloadIsAdmin } from "@/lib/admin/admin-session-jwt";
import { marketplaceUserIdFromJwtPayload, marketplaceUserIdFromSessionCookiePair } from "@/lib/auth";

/**
 * Marketplace session user id for API ownership (clients, Revenue OS hub, etc.).
 * Prefers a valid platform-admin `admin-token` when present; otherwise `auth-token`.
 */
export async function getAuthedUserId(): Promise<number | null> {
  const cookieStore = await cookies();
  const adminToken = cookieStore.get("admin-token")?.value;
  if (adminToken) {
    const payload = await verifyNpcAdminJwt(adminToken);
    const id = marketplaceUserIdFromJwtPayload(payload);
    if (npcJwtPayloadIsAdmin(payload) && id !== null && Number.isSafeInteger(id) && id > 0) return id;
  }
  return marketplaceUserIdFromSessionCookiePair(
    cookieStore.get("auth-token")?.value ?? "",
    cookieStore.get("admin-token")?.value ?? "",
  );
}



