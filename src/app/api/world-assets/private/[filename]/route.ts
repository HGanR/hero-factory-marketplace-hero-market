import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { getAuthedUserId } from "@/lib/api/auth";
import { userWorldAssets, worldLibraryAssets } from "@/lib/db/schema.worlds";
import { marketplaceUsers } from "@/lib/db/schema";
import { readPrivateWorldGlb } from "@/lib/world-assets/private-glb-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const missing = () => NextResponse.json({error:"Asset not found"},{status:404,headers});
export async function GET(_req: NextRequest, {params}: {params:Promise<{filename:string}>}) {
  try {
    const userId = await getAuthedUserId();
    if (!userId) return missing();
    const {filename} = await params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.glb$/.test(filename)) return missing();
    const assetId = filename.slice(0,-4);
    const db = await getDb();
    const [asset] = await db.select({metadata:worldLibraryAssets.metadataJson,status:worldLibraryAssets.status}).from(userWorldAssets)
      .innerJoin(worldLibraryAssets,eq(userWorldAssets.assetId,worldLibraryAssets.id))
      .innerJoin(marketplaceUsers,eq(userWorldAssets.userId,marketplaceUsers.id))
      .where(and(eq(userWorldAssets.userId,userId),eq(userWorldAssets.assetId,assetId),eq(worldLibraryAssets.isActive,true),eq(marketplaceUsers.isApproved,true),eq(marketplaceUsers.isActive,true))).limit(1);
    if (!asset || asset.status === "archived") return missing();
    const meta = asset.metadata as {distribution?:string;pathname?:string} | null;
    if (meta?.distribution !== "private_grant" || typeof meta.pathname !== "string") return missing();
    const result = await readPrivateWorldGlb(meta.pathname);
    if (!result || result.statusCode !== 200 || !result.stream) return missing();
    return new Response(result.stream,{headers:{...headers,"Content-Type":"model/gltf-binary","Content-Disposition":"inline"}});
  } catch {
    console.error("[private-world-asset] retrieval failed");
    return NextResponse.json({error:"Asset unavailable"},{status:500,headers});
  }
}
