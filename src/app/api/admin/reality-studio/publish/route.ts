import { NextRequest, NextResponse } from "next/server";
import { resolveNpcAdminSession } from "@/lib/admin/require-npc-admin";
import { getConnection } from "@/lib/db";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:NextRequest) {
  try {
    if (!await resolveNpcAdminSession(request)) return reply({error:"Unauthorized"},401);
    const db=await getConnection();
    const [state]=await db.execute<RowDataPacket[]>("SELECT draft_revision_id,published_revision_id FROM reality_showcase_state WHERE id=?",["default"]);
    const [revisions]=await db.execute<RowDataPacket[]>("SELECT id,created_at,created_by FROM reality_showcase_revisions ORDER BY created_at DESC,id DESC LIMIT 50");
    return reply({state:state[0]??null,revisions});
  } catch {return reply({error:"Revision history unavailable"},503);}
}
export async function POST(request:NextRequest) {
  try {
    if (!await resolveNpcAdminSession(request)) return reply({error:"Unauthorized"},401);
    if (request.headers.get("origin")!==request.nextUrl.origin) return reply({error:"Invalid origin"},403);
    if (process.env.REALITY_STUDIO_PUBLISH_ENABLED!=="true") return reply({error:"Publishing disabled"},403);
    const raw=await request.text();
    if(raw.length>2048)return reply({error:"Request too large"},413);
    let body;try{body=JSON.parse(raw)}catch{return reply({error:"Invalid JSON"},400)}
    const {revisionId,action,expectedPublished}=body??{};
    const valid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v);
    if(!valid(revisionId)||!(expectedPublished===null||valid(expectedPublished))||!["publish","restore"].includes(action))return reply({error:"Invalid revision request"},400);
    const db=await getConnection();
    const [result]=await db.execute<ResultSetHeader>(
      "UPDATE reality_showcase_state s JOIN reality_showcase_revisions r ON r.id=? SET s.published_revision_id=r.id WHERE s.id=? AND s.published_revision_id <=> ? AND (?='restore' OR s.draft_revision_id=r.id)",
      [revisionId,"default",expectedPublished,action]);
    if(!result.affectedRows)return reply({error:"Revision changed or unavailable; refresh and retry"},409);
    return reply({publishedRevisionId:revisionId});
  }catch{return reply({error:"Publication unavailable"},503);}
}
