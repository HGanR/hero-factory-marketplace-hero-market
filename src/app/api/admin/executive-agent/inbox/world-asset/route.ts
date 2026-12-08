import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { getDb, withIsolatedDb } from "@/lib/db";
import { marketplaceUsers, executiveDepartmentMessages } from "@/lib/db/schema";
import { worldLibraryAssets, userWorldAssets } from "@/lib/db/schema.worlds";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { requireSameOrigin } from "@/lib/security/engine-route-access";
import { storePrivateWorldGlb, removePrivateWorldGlb } from "@/lib/world-assets/private-glb-storage";
import { PRIVATE_GLB_MAX_BYTES } from "@/lib/world-assets/validate-private-glb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest) {
  try { requireSameOrigin(req); } catch { return NextResponse.json({error:"Forbidden"},{status:403}); }
  const adminId = await getExecutiveAdminUserId(req);
  if (!adminId) return NextResponse.json({error:"Unauthorized"},{status:401});
  // Disabled until storage, model authorization and validation are verified in preview.
  if (process.env.MEMBER_WORLD_DELIVERY_ENABLED !== "true") return NextResponse.json({error:"Delivery disabled"},{status:503});
  let form: FormData;
  try { form = await req.formData(); } catch { return NextResponse.json({error:"Invalid form"},{status:400}); }
  const recipient = Number(form.get("recipientId"));
  const name = String(form.get("name") ?? "").trim();
  const file = form.get("file");
  if (!Number.isSafeInteger(recipient) || recipient <= 0 || !name || name.length > 120 || !(file instanceof File) || file.size > PRIVATE_GLB_MAX_BYTES) return NextResponse.json({error:"Invalid delivery"},{status:400});
  let pathname: string | undefined;
  let committed = false;
  try {
    const db = await getDb();
    const [member] = await db.select({id:marketplaceUsers.id}).from(marketplaceUsers).where(and(eq(marketplaceUsers.id,recipient),eq(marketplaceUsers.isApproved,true),eq(marketplaceUsers.isActive,true))).limit(1);
    if (!member) return NextResponse.json({error:"Recipient unavailable"},{status:404});
    const assetId = randomUUID(), ownershipId = randomUUID(), messageId = randomUUID();
    const stored = await storePrivateWorldGlb(file);
    pathname = stored.pathname;
    await withIsolatedDb(isolated => isolated.transaction(async tx => {
      await tx.insert(worldLibraryAssets).values({id:assetId,slug:"member-"+assetId,name,category:"building",status:"draft",modelUrl:"/api/world-assets/private/"+assetId+".glb",tokenPrice:0,isPlatformOnly:false,isActive:true,metadataJson:{distribution:"private_grant",pathname:stored.pathname,sizeBytes:stored.sizeBytes,grantedBy:adminId}});
      await tx.insert(userWorldAssets).values({id:ownershipId,userId:recipient,assetId,licenseScope:"quantity_based",remainingPlacements:1});
      await tx.insert(executiveDepartmentMessages).values({id:messageId,kind:"executive_to_user",fromAdminUserId:adminId,fromMarketplaceUserId:null,toMarketplaceUserId:recipient,bodyText:"A building has been delivered to your World Explorer asset library: "+name,metadataJson:JSON.stringify({kind:"world_asset_grant",assetId,ownershipId}),attachmentsJson:null});
    }));
    committed = true;
    return NextResponse.json({ok:true,assetId,ownershipId,messageId},{headers:{"Cache-Control":"private, no-store"}});
  } catch (e) {
    if (pathname && !committed) {
      // Retain for reconciliation if transaction outcome is uncertain; never delete a possibly committed model.
      console.error("[member-world-delivery] reconciliation required",pathname);
    }
    const reason = e instanceof Error ? e.message : "";
    if (reason.startsWith("INVALID_GLB")) return NextResponse.json({error:"Invalid GLB"},{status:400});
    console.error("[member-world-delivery] failed");
    return NextResponse.json({error:"Delivery failed"},{status:500});
  }
}
