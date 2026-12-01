import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { getDb } from "@/lib/db";
import { realityDossierHandoff } from "@/lib/executive-agent/reality-dossier-handoff";

export const dynamic = "force-dynamic";
const Body = z.object({
  contactId: z.string().regex(/^[a-zA-Z0-9-]{1,80}$/),
  revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
}).strict();

export async function POST(req: NextRequest) {
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  const adminUserId = await getExecutiveAdminUserId(req);
  const owner = Number(process.env.REALITY_LANDING_CRM_OWNER_USER_ID);
  if (!Number.isSafeInteger(owner) || owner <= 0 || adminUserId !== owner) return reply({ error: "Unauthorized" }, 403);
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return reply({ error: "Forbidden origin" }, 403);
  if (!req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase().includes("application/json")) return reply({ error: "Unsupported media type" }, 415);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "INVALID_REQUEST" }, 400);
  const handoff = realityDossierHandoff(parsed.data.contactId, parsed.data.revision);
  if (!handoff) return reply({ error: "INVALID_REQUEST" }, 400);
  try {
    const db = await getDb();
    await db.execute(sql`INSERT INTO reality_dossier_acknowledgments (admin_user_id, contact_id, revision)
      SELECT ${owner}, id, ${handoff.revision} FROM crm_contacts
      WHERE userId = ${owner} AND BINARY id = BINARY ${handoff.contactId}
      AND JSON_EXTRACT(customFields, '$.realityWelcomeDossier') IS NOT NULL
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(customFields, '$.realityWelcomeDossier.revision')), '1') = ${String(handoff.revision)}
      ON DUPLICATE KEY UPDATE acknowledged_at = acknowledged_at`);
    const [rows] = await db.execute(sql`SELECT revision FROM reality_dossier_acknowledgments
      WHERE admin_user_id = ${owner} AND contact_id = ${handoff.contactId} AND revision = ${handoff.revision}`);
    if (!Array.isArray(rows) || rows.length !== 1) return reply({ error: "DOSSIER_NOT_FOUND_OR_CHANGED" }, 409);
    return reply({ acknowledged: true, contactId: handoff.contactId, revision: handoff.revision, executionAuthorized: false });
  } catch {
    return reply({ error: "ACKNOWLEDGMENT_UNAVAILABLE" }, 503);
  }
}
