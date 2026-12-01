import { NextResponse } from "next/server";
import { getConnection } from "@/lib/db";
import { realityYoutubeId } from "@/lib/npc/reality-youtube";
import type { RowDataPacket } from "mysql2";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const reply = (slots: Record<string,string>) => NextResponse.json({slots},{headers:{"Cache-Control":"no-store"}});
  try {
    const db = await getConnection();
    const [rows] = await db.execute<RowDataPacket[]>("SELECT r.configuration FROM reality_showcase_state s JOIN reality_showcase_revisions r ON r.id=s.published_revision_id WHERE s.id=?",["default"]);
    const raw = rows[0]?.configuration;
    const entries = typeof raw === "string" ? JSON.parse(raw) : raw;
    const slots: Record<string,string> = {};
    const allowed = new Set(["Welcome","TROO-TOWN","AI Agency","SMART TRUST","NFT Studio","Digital credentials","Membership","Idle"]);
    if (Array.isArray(entries)) for (const entry of entries) {
      const id = realityYoutubeId(entry?.media?.url);
      if (entry?.enabled === true && allowed.has(entry.slot) && id) slots[entry.slot]=id;
    }
    return reply(slots);
  } catch { return reply({}); }
}
