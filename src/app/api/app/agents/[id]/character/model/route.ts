import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { sql } from "drizzle-orm";
import { getAuthedUserId } from "@/lib/api/auth";
import { getDb } from "@/lib/db";
import { createHash } from "node:crypto";
import { MAX_CHARACTER_BYTES } from "@/lib/agents/character-glb";

export async function GET(_req: NextRequest, ctx: {params: Promise<{id:string}>}) {
  const headers = {"Cache-Control":"private, no-store"};
  const token = process.env.MEMBER_WORLD_PRIVATE_BLOB_READ_WRITE_TOKEN;
  if (!token || process.env.AGENT_CHARACTER_UPLOAD_ENABLED !== "true") return NextResponse.json({error:"Unavailable"},{status:503,headers});
  const userId = await getAuthedUserId();
  if (!userId) return NextResponse.json({error:"Unauthorized"},{status:401,headers});
  const {id} = await ctx.params;
  let stage="database-read";
  try {
    const db = await getDb();
    const result = await db.execute(sql`SELECT c.blobPath,c.byteLength,c.sha256 FROM ai_agent_characters c INNER JOIN ai_agents a ON a.id=c.agentId AND a.userId=c.userId WHERE c.agentId=${id} AND c.userId=${userId} LIMIT 1`);
    const raw = result as unknown;
    const rows = Array.isArray(raw) ? (Array.isArray(raw[0]) ? raw[0] : raw) : (raw as {rows?:unknown[]})?.rows;
    const row = rows?.[0] as {blobPath:string;byteLength:number;sha256:string}|undefined;
    const scope = createHash("sha256").update(JSON.stringify([userId,id])).digest("hex");
    if (!row) return NextResponse.json({error:"No saved character",stage:"record-missing"},{status:404,headers});
    stage="path-validation";
    if (typeof row.blobPath !== "string" || !new RegExp("^agent-characters/"+scope+"/[a-f0-9-]{36}(?:-[a-zA-Z0-9]+)?\\.glb$").test(row.blobPath)) return NextResponse.json({error:"Saved character path invalid",stage},{status:409,headers});
    stage="blob-read";
    const blob = await get(row.blobPath,{access:"private",token});
    if (!blob || blob.statusCode !== 200 || !blob.stream || Number(blob.blob.size) !== Number(row.byteLength) || blob.blob.size > MAX_CHARACTER_BYTES) return NextResponse.json({error:"Model unavailable",stage},{status:409,headers});
    stage="stream-read";
    const reader=blob.stream.getReader();
    const bytes=new Uint8Array(Number(row.byteLength)); let offset=0;
    try { for (;;) {const {done,value}=await reader.read(); if(done) break; if(offset+value.byteLength>bytes.length) throw new Error("Size mismatch"); bytes.set(value,offset); offset+=value.byteLength;} } finally {await reader.cancel(); reader.releaseLock();}
    stage="integrity";
    if(offset!==bytes.length || createHash("sha256").update(bytes).digest("hex")!==row.sha256) return NextResponse.json({error:"Model integrity check failed",stage},{status:409,headers});
    return new Response(bytes,{headers:{...headers,"Content-Type":"model/gltf-binary","X-Content-Type-Options":"nosniff"}});
  } catch { console.error("Character restore failed",{stage}); return NextResponse.json({error:"Model unavailable",stage},{status:503,headers}); }
}
