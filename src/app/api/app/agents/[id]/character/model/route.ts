import { activeAccount, productGrants } from "@/lib/product-entitlements/server";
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
  if (!Number.isSafeInteger(userId) || userId <= 0 || !await activeAccount(userId) || !(await productGrants(userId)).includes("dashboard-tools")) return NextResponse.json({error:"Access denied"},{status:403,headers});
  const {id} = await ctx.params;
  try {
    const db = await getDb();
    const result = await db.execute(sql`SELECT c.blobPath,c.byteLength,c.sha256 FROM ai_agent_characters c INNER JOIN ai_agents a ON a.id=c.agentId AND a.userId=c.userId WHERE c.agentId=${id} AND c.userId=${userId} LIMIT 1`);
    const raw = result as unknown;
    const rows = Array.isArray(raw) ? (Array.isArray(raw[0]) ? raw[0] : raw) : (raw as {rows?:unknown[]})?.rows;
    const row = rows?.[0] as {blobPath:string;byteLength:number;sha256:string}|undefined;
    const scope = createHash("sha256").update(JSON.stringify([userId,id])).digest("hex");
    if (!row || typeof row.blobPath !== "string" || !new RegExp("^agent-characters/"+scope+"/[a-f0-9-]{36}(?:-[a-zA-Z0-9]+)?\\.glb$").test(row.blobPath)) return NextResponse.json({error:"Not found"},{status:404,headers});
    // The finalized database length and hash describe the actual validated GLB.
    // Blob GET size metadata can be absent or differ from the streamed body.
    const expectedBytes=Number(row.byteLength);
    if(!Number.isSafeInteger(expectedBytes)||expectedBytes<=0||expectedBytes>MAX_CHARACTER_BYTES||typeof row.sha256!=="string"||!/^[a-f0-9]{64}$/.test(row.sha256)) {
      console.warn("[agent-character-model] Invalid finalized model metadata");
      return NextResponse.json({error:"Model integrity check failed"},{status:409,headers});
    }
    const blob = await get(row.blobPath,{access:"private",token,useCache:false});
    if (!blob || blob.statusCode !== 200 || !blob.stream) {
      console.warn("[agent-character-model] Private blob stream unavailable");
      return NextResponse.json({error:"Model unavailable"},{status:409,headers});
    }
    if(blob.blob.size!==expectedBytes)console.warn("[agent-character-model] Blob size metadata differs; verifying actual stream");
    // Allocation is bounded by the finalized length, irrespective of provider metadata.
    // Reject overflow, truncation or a different digest before exposing any byte.
    const reader=blob.stream.getReader();
    const bytes=new Uint8Array(expectedBytes); let offset=0;
    try { for (;;) {const {done,value}=await reader.read(); if(done) break; if(offset+value.byteLength>bytes.length) throw new Error("Size mismatch"); bytes.set(value,offset); offset+=value.byteLength;} } finally {await reader.cancel(); reader.releaseLock();}
    if(offset!==bytes.length || createHash("sha256").update(bytes).digest("hex")!==row.sha256) {
      console.warn("[agent-character-model] Model integrity check failed");
      return NextResponse.json({error:"Model integrity check failed"},{status:409,headers});
    }
    // Vercel caps buffered function responses at 4.5 MB. The model is
    // already verified in full, so stream those exact bytes in bounded chunks
    // without exposing the private Blob URL or relaxing integrity checks.
    const chunkSize = 256 * 1024;
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const end = Math.min(sent + chunkSize, bytes.byteLength);
        controller.enqueue(bytes.subarray(sent, end));
        sent = end;
        if (sent === bytes.byteLength) controller.close();
      },
    });
    return new Response(stream,{headers:{...headers,"Content-Type":"model/gltf-binary","X-Content-Type-Options":"nosniff"}});
  } catch {
    // Deliberately avoid logging user identifiers, private blob paths,
    // tokens, or raw provider errors.
    console.warn("[agent-character-model] Restore unavailable");
    return NextResponse.json({error:"Model unavailable"},{status:503,headers});
  }
}
