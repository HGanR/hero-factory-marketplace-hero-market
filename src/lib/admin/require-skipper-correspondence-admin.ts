import "server-only";

import type { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { marketplaceUsers } from "@/lib/db/schema";
import {
  verifyNpcAdminJwt,
} from "@/lib/admin/admin-session-jwt";

/**
 * Private SKIPPER correspondence authorization.
 * Never rely solely on historical administrative JWT claims.
 */
export async function requireSkipperCorrespondenceAdmin(
  request: NextRequest
): Promise<number | null> {
  const configuredUsername = process.env.ADMIN_USERNAME
    ?.trim()
    .replace(/\\r?\\n/g, "");

  if (!configuredUsername) return null;

  const raw = request.cookies.get("admin-token")?.value?.trim();

  if (!raw) return null;

  const payload = await verifyNpcAdminJwt(raw);

  if (!payload || payload.isAdmin !== true) return null;

  const claims = payload as Record<string, unknown>;

  if (
    typeof claims.exp !== "number" ||
    !Number.isFinite(claims.exp) ||
    claims.exp <= Math.floor(Date.now() / 1000)
  ) return null;

  const value = payload.userId;

  const userId =
    typeof value === "number"
      ? value
      : typeof value === "string" &&
        /^[1-9][0-9]*$/.test(value)
        ? Number(value)
        : NaN;

  if (!Number.isSafeInteger(userId) || userId <= 0) {
    return null;
  }

  if (payload.username !== configuredUsername) {
    return null;
  }

  const db = await getDb();

  const [account] = await db
    .select({
      id: marketplaceUsers.id,
      username: marketplaceUsers.username,
      active: marketplaceUsers.isActive,
      approved: marketplaceUsers.isApproved,
    })
    .from(marketplaceUsers)
    .where(and(
      eq(marketplaceUsers.id, userId),
      eq(marketplaceUsers.username, configuredUsername),
      eq(marketplaceUsers.isActive, true),
      eq(marketplaceUsers.isApproved, true)
    ))
    .limit(1);

  if (
    !account ||
    account.id !== userId ||
    account.username !== configuredUsername ||
    account.active !== true ||
    account.approved !== true
  ) return null;

  return account.id;
}
