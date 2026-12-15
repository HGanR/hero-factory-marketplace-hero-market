import { NextRequest, NextResponse } from "next/server";
import { requireSkipperCorrespondenceAdmin } from "@/lib/admin/require-skipper-correspondence-admin";
import { getDb } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { and, eq, or, sql } from "drizzle-orm";

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) {
      return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
    }
    const adminId = await requireSkipperCorrespondenceAdmin(request);
    if (adminId == null) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const input = await request.json().catch(() => null);
    const userId = input?.userId;
    if (!Number.isSafeInteger(userId) || userId <= 0 || userId === adminId ||
        typeof input?.email !== "string") {
      return NextResponse.json({ error: "Account ID and confirmation email required" }, { status: 400 });
    }
    const db = await getDb();
    const result = await db.transaction(async tx => {
      const [member] = await tx.select().from(schema.marketplaceUsers)
        .where(eq(schema.marketplaceUsers.id, userId)).for("update");
      if (!member) return { status: 404, error: "Account not found" };
      if (member.email !== input.email || member.isApproved !== false ||
          member.isActive !== false || member.walletAddress || member.passwordHash ||
          member.lastLogin || member.hasTokenAccess !== false) {
        return { status: 409, error: "Account is not an unused pending registration" };
      }
      const [outstanding] = await tx.select({ id: schema.emailNotifications.id })
        .from(schema.emailNotifications).where(and(
          eq(schema.emailNotifications.status, "PENDING"),
          or(eq(schema.emailNotifications.userId, userId),
            sql`LOWER(TRIM(${schema.emailNotifications.recipientEmail})) = LOWER(TRIM(${member.email}))`)
        )).limit(1).for("update");
      if (outstanding) return { status: 409, error: "Unresolved email transmission" };
      // Fail closed until the complete account dependency inventory is verified.
      return { status: 409, error: "Pending account dependency verification is not enabled yet" };
    });
    return NextResponse.json({ error: result.error }, { status: result.status });
  } catch {
    return NextResponse.json({ error: "Account deletion could not be verified" }, { status: 500 });
  }
}
