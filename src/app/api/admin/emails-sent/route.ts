import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { emailNotifications } from "@/lib/db/schema";
import { desc, sql } from "drizzle-orm";
import {
  requireSkipperCorrespondenceAdmin,
} from "@/lib/admin/require-skipper-correspondence-admin";

export async function GET(req: NextRequest) {
  try {
    if (!await requireSkipperCorrespondenceAdmin(req)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        {
          status: 401,
          headers: { "Cache-Control": "private, no-store" },
        }
      );
    }
    const db = await getDb();
    const recipient = req.nextUrl.searchParams.get("recipient")?.trim();
    if (recipient && (recipient.length > 320 || /[\r\n]/.test(recipient))) return NextResponse.json({ error: "Invalid recipient" }, { status: 400 });
    const rows = await db
      .select()
      .from(emailNotifications)
      .where(recipient ? sql`LOWER(TRIM(${emailNotifications.recipientEmail})) = LOWER(${recipient})` : undefined)
      .orderBy(desc(emailNotifications.createdAt))
      .limit(500);
    return NextResponse.json({
      emails: rows.map(row => ({
        id: row.id,
        recipientEmail: row.recipientEmail,
        emailType: row.emailType,
        subject: row.subject,
        body: recipient && row.emailType === "SKIPPER_OUTREACH"
          ? row.body
          : "",
        status: row.status,
        failureReason: row.failureReason,
        sentAt: row.sentAt,
        createdAt: row.createdAt,
      })),
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    console.error("admin/emails-sent GET error:", err);
    return NextResponse.json({ error: "Failed to load emails" }, { status: 500 });
  }
}
