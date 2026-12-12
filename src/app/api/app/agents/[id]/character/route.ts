import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { and, eq, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { getAuthedUserId } from "@/lib/api/auth";
import { activeAccount, productGrants } from "@/lib/product-entitlements/server";
import { getDb } from "@/lib/db";
import { aiAgents } from "@/lib/db/schema";
import { inspectCharacterGlb, MAX_CHARACTER_BYTES } from "@/lib/agents/character-glb";

type Ctx = { params: Promise<{id:string}> };
const headers = {"Cache-Control":"private, no-store"};
async function owner(ctx: Ctx) {
  const userId = await getAuthedUserId();
  const {id} = await ctx.params;
  if (!userId) return null;
  if (!Number.isSafeInteger(userId) || userId <= 0 || !await activeAccount(userId) || !(await productGrants(userId)).includes("dashboard-tools")) return null;
  const db = await getDb();
  const [row] = await db.select({id:aiAgents.id}).from(aiAgents).where(and(eq(aiAgents.id,id),eq(aiAgents.userId,userId))).limit(1);
  return row ? {db,id,userId,scope:createHash("sha256").update(JSON.stringify([userId,id])).digest("hex")} : null;
}
function enabled() { return process.env.AGENT_CHARACTER_UPLOAD_ENABLED === "true" && !!process.env.MEMBER_WORLD_PRIVATE_BLOB_READ_WRITE_TOKEN; }
export async function GET(_req: NextRequest, ctx: Ctx) {
  if (!enabled()) return NextResponse.json({error:"Unavailable"},{status:503,headers});
  const a = await owner(ctx);
  if (!a) return NextResponse.json({error:"Not found"},{status:404,headers});
  const result = await a.db.execute(sql`SELECT assetId, sha256, byteLength, animationNames, skinCount, meshCount, defaultClip, revision FROM ai_agent_characters WHERE agentId=${a.id} AND userId=${a.userId}`);
  return NextResponse.json({result},{headers});
}
export async function POST(req: NextRequest, ctx: Ctx) {
  if (!enabled()) return NextResponse.json({error:"Unavailable"},{status:503,headers});
  if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({error:"Invalid origin"},{status:403,headers});
  const a = await owner(ctx);
  if (!a) return NextResponse.json({error:"Not found"},{status:404,headers});
  try {
    const {pathname, assetId, defaultClip} = await req.json();
    if (typeof assetId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(assetId) || typeof pathname !== "string" || !new RegExp("^agent-characters/"+a.scope+"/"+assetId+"(?:-[a-zA-Z0-9]+)?\\.glb$").test(pathname)) throw new Error("Invalid path");
    const blob = await get(pathname,{access:"private",token:process.env.MEMBER_WORLD_PRIVATE_BLOB_READ_WRITE_TOKEN});
    if (!blob || blob.statusCode !== 200 || !blob.stream || blob.blob.size > MAX_CHARACTER_BYTES) throw new Error("Invalid blob");
    const reader = blob.stream.getReader();
    const chunks: Uint8Array[] = [];
    let total=0;
    try { for (;;) { const {done,value}=await reader.read(); if(done) break; total+=value.byteLength; if(total>MAX_CHARACTER_BYTES) throw new Error("Too large"); chunks.push(value); } } finally { await reader.cancel(); reader.releaseLock(); }
    const bytes=new Uint8Array(total); let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    const info=inspectCharacterGlb(bytes.buffer);
    const clip=defaultClip == null ? null : defaultClip;
    if(clip!==null && (!Number.isInteger(clip)||clip<0||clip>=info.animationNames.length)) throw new Error("Invalid clip");
    const hash=createHash("sha256").update(bytes).digest("hex");
    await a.db.execute(sql`INSERT INTO ai_agent_characters (agentId,userId,assetId,blobPath,sha256,byteLength,animationNames,skinCount,meshCount,defaultClip) SELECT id,userId,${assetId},${pathname},${hash},${total},${JSON.stringify(info.animationNames)},${info.skinCount},${info.meshCount},${clip} FROM ai_agents WHERE id=${a.id} AND userId=${a.userId} ON DUPLICATE KEY UPDATE assetId=VALUES(assetId),blobPath=VALUES(blobPath),sha256=VALUES(sha256),byteLength=VALUES(byteLength),animationNames=VALUES(animationNames),skinCount=VALUES(skinCount),meshCount=VALUES(meshCount),defaultClip=VALUES(defaultClip),revision=revision+1`);
    return NextResponse.json({assetId,sha256:hash,byteLength:total,...info,defaultClip:clip},{headers});
  } catch { return NextResponse.json({error:"Character finalization rejected"},{status:400,headers}); }
}
