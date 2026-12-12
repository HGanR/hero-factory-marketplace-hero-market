import { activeAccount, productGrants } from "@/lib/product-entitlements/server";
import { NextRequest, NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { and, eq } from "drizzle-orm";
import { getAuthedUserId } from "@/lib/api/auth";
import { getDb } from "@/lib/db";
import { aiAgents } from "@/lib/db/schema";
import { MAX_CHARACTER_BYTES } from "@/lib/agents/character-glb";
import { createHash } from "node:crypto";

export async function POST(req: NextRequest, ctx: {params: Promise<{id:string}>}) {
  const token = process.env.MEMBER_WORLD_PRIVATE_BLOB_READ_WRITE_TOKEN;
  if (!token || process.env.AGENT_CHARACTER_UPLOAD_ENABLED !== "true") return NextResponse.json({error:"Character storage unavailable"}, {status:503});
  const {id} = await ctx.params;
  try {
    const body = await req.json() as HandleUploadBody;
    const result = await handleUpload({
      body, request:req, token,
      onBeforeGenerateToken: async (pathname) => {
        const userId = await getAuthedUserId();
        if (!userId) throw new Error("Unauthorized");
        if (!Number.isSafeInteger(userId) || userId <= 0 || !await activeAccount(userId) || !(await productGrants(userId)).includes("dashboard-tools")) throw new Error("Access denied");
        const db = await getDb();
        const [owner] = await db.select({id:aiAgents.id}).from(aiAgents).where(and(eq(aiAgents.id,id),eq(aiAgents.userId,userId))).limit(1);
        if (!owner) throw new Error("Not found");
        const scope = createHash("sha256").update(JSON.stringify([userId,id])).digest("hex");
        if (!new RegExp("^agent-characters/"+scope+"/[a-f0-9-]{36}\\.glb$").test(pathname)) throw new Error("Invalid asset path");
        return {allowedContentTypes:["model/gltf-binary","application/octet-stream"],maximumSizeInBytes:MAX_CHARACTER_BYTES,addRandomSuffix:true,tokenPayload:JSON.stringify({id,scope})};
      },
      onUploadCompleted: async () => {
        // Upload is not an agent assignment. A separate authenticated validation/finalization step is required.
      },
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({error:"Character upload request rejected"},{status:400});
  }
}

export async function GET(_req: NextRequest, ctx: {params: Promise<{id:string}>}) {
  const headers={"Cache-Control":"private, no-store"};
  if (!process.env.MEMBER_WORLD_PRIVATE_BLOB_READ_WRITE_TOKEN || process.env.AGENT_CHARACTER_UPLOAD_ENABLED !== "true") return NextResponse.json({error:"Unavailable"},{status:503,headers});
  const userId=await getAuthedUserId();
  if (!userId) return NextResponse.json({error:"Unauthorized"},{status:401,headers});
  if (!Number.isSafeInteger(userId) || userId <= 0 || !await activeAccount(userId) || !(await productGrants(userId)).includes("dashboard-tools")) return NextResponse.json({error:"Access denied"},{status:403,headers});
  const {id}=await ctx.params;
  const db=await getDb();
  const [owner]=await db.select({id:aiAgents.id}).from(aiAgents).where(and(eq(aiAgents.id,id),eq(aiAgents.userId,userId))).limit(1);
  if (!owner) return NextResponse.json({error:"Not found"},{status:404,headers});
  return NextResponse.json({scope:createHash("sha256").update(JSON.stringify([userId,id])).digest("hex")},{headers});
}
