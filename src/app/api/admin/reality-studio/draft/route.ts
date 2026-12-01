import { NextRequest, NextResponse } from "next/server";
import { resolveNpcAdminSession } from "@/lib/admin/require-npc-admin";
import { getConnection } from "@/lib/db";
import { realityYoutubeId } from "@/lib/npc/reality-youtube";
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const slots = new Set(["Welcome","TROO-TOWN","AI Agency","SMART TRUST","NFT Studio","Digital credentials","Membership","Idle"]);
const reply = (body: object, status = 200) => NextResponse.json(body, {status, headers: {"Cache-Control":"no-store"}});
export async function GET(request: NextRequest) {
  try {
    if (!await resolveNpcAdminSession(request)) return reply({error:"Unauthorized"},401);
    const db = await getConnection();
    const [rows] = await db.execute<RowDataPacket[]>("SELECT r.id, r.configuration FROM reality_showcase_state s JOIN reality_showcase_revisions r ON r.id=s.draft_revision_id WHERE s.id=?", ["default"]);
    return reply({draft: rows[0] ?? null});
  } catch { return reply({error:"Draft unavailable"},503); }
}
export async function POST(request: NextRequest) {
  try {
    const admin = await resolveNpcAdminSession(request);
    if (!admin?.username) return reply({error:"Unauthorized"},401);
    if (request.headers.get("origin") !== request.nextUrl.origin) return reply({error:"Invalid origin"},403);
    const raw = await request.text();
    if (raw.length > 16000) return reply({error:"Draft too large"},413);
    let body;
    try { body = JSON.parse(raw); } catch { return reply({error:"Invalid JSON"},400); }
    if (!Array.isArray(body?.slots) || body.slots.length > slots.size) return reply({error:"Invalid slots"},400);
    const seen = new Set<string>();
    const configuration = [];
    for (const item of body.slots) {
      if (!item || !slots.has(item.slot) || seen.has(item.slot) || typeof item.enabled !== "boolean") return reply({error:"Invalid slot"},400);
      seen.add(item.slot);
      const id = item.media == null ? null : realityYoutubeId(item.media.url);
      if (item.media != null && !id) return reply({error:"Invalid YouTube URL"},400);
      configuration.push({slot:item.slot, enabled:item.enabled, media:id ? {kind:"youtube",url:"https://www.youtube.com/watch?v="+id} : null});
    }
    const id = randomUUID();
    const db = await getConnection();
    await db.execute("INSERT INTO reality_showcase_revisions (id,configuration,created_by) VALUES (?,?,?)",[id,JSON.stringify(configuration),admin.username]);
    await db.execute("INSERT INTO reality_showcase_state (id,draft_revision_id) VALUES (?,?) ON DUPLICATE KEY UPDATE draft_revision_id=VALUES(draft_revision_id)",["default",id]);
    return reply({revisionId:id},201);
  } catch { return reply({error:"Draft save unavailable"},503); }
}
