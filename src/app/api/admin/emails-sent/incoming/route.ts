import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  requireSkipperCorrespondenceAdmin,
} from "@/lib/admin/require-skipper-correspondence-admin";
import {
  getSkipperGoogleConfig,
} from "@/lib/executive-agent/skipper-google-config";
import {
  normalizeCorrespondenceAddress,
} from "@/lib/executive-agent/skipper-correspondence-identity";
import {
  decryptSkipperCorrespondence,
} from "@/lib/executive-agent/skipper-correspondence-encryption";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = {
  "Cache-Control": "private, no-store",
};

type IncomingRow = {
  id: string;
  bodyEncrypted: string | null;
  receivedAt: Date | string;
  classification: string;
  reviewStatus: string;
  gmailThreadId: string;
};

export async function GET(req: NextRequest) {
  try {
    const adminId = await requireSkipperCorrespondenceAdmin(req);

    if (!adminId) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers }
      );
    }

    const raw =
      req.nextUrl.searchParams.get("recipient") ?? "";

    const recipient =
      normalizeCorrespondenceAddress(raw);

    if (!recipient || recipient !== raw.trim().toLowerCase()) {
      return NextResponse.json(
        { error: "Invalid recipient" },
        { status: 400, headers }
      );
    }

    const config = getSkipperGoogleConfig();
    const db = await getDb();

    const result = await db.execute(sql`
      SELECT
        c.id,
        c.bodyEncrypted,
        c.receivedAt,
        c.classification,
        c.reviewStatus,
        c.gmailThreadId
      FROM skipper_incoming_correspondence c
      INNER JOIN marketplace_users m
        ON m.id = c.memberId
      WHERE c.agentId = ${config.agentId}
        AND c.senderEmail = ${recipient}
        AND LOWER(TRIM(m.email)) = ${recipient}
        AND c.classification IN (
          'MEMBER_ADDRESS_MATCH',
          'THREAD_ADDRESS_MATCH'
        )
      ORDER BY c.receivedAt DESC, c.id DESC
      LIMIT 101
    `);

    const rows = result[0] as unknown as IncomingRow[];

    const messages = rows.slice(0, 100).map(row => {
      if (!row.bodyEncrypted) {
        throw new Error("Encrypted content unavailable.");
      }

      const content = JSON.parse(
        decryptSkipperCorrespondence(
          row.bodyEncrypted,
          row.id
        )
      );

      if (
        typeof content.subject !== "string" ||
        typeof content.bodyText !== "string"
      ) {
        throw new Error("Invalid correspondence content.");
      }

      return {
        id: row.id,
        subject: content.subject,
        bodyText: content.bodyText,
        receivedAt: row.receivedAt,
        classification: row.classification,
        reviewStatus: row.reviewStatus,
        gmailThreadId: row.gmailThreadId,
      };
    });

    return NextResponse.json({
      messages,
      truncated: rows.length > 100,
    }, { headers });

  } catch {
    return NextResponse.json(
      { error: "Incoming correspondence unavailable." },
      { status: 503, headers }
    );
  }
}
