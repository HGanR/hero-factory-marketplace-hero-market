import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { marketplaceUsers } from "@/lib/db/schema";
import { requireSkipperCorrespondenceAdmin } from "@/lib/admin/require-skipper-correspondence-admin";

export async function POST(request: NextRequest) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return reply({ error: "Forbidden" }, 403);
    const adminId = await requireSkipperCorrespondenceAdmin(request);
    if (!adminId) return reply({ error: "Unauthorized" }, 401);
    const body = await request.json().catch(() => null);
    const userId = body?.userId;
    if (!Number.isSafeInteger(userId) || userId <= 0 || userId === adminId || body?.confirmed !== true) return reply({ error: "Invalid deletion request" }, 400);
    const db = await getDb();
    const [result] = await db.delete(marketplaceUsers).where(and(eq(marketplaceUsers.id, userId), eq(marketplaceUsers.isApproved, false)));
    if (result.affectedRows !== 1) return reply({ error: "Account no longer pending or not found" }, 409);
    return reply({ success: true });
  } catch {
    return reply({ error: "Pending account could not be deleted" }, 503);
  }
}
