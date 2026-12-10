import { checkVaultAccess } from "@/lib/skipper/vault-access";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, desc } from "drizzle-orm";
import { authorizeVault } from "@/lib/skipper/privacy-vault-authorization";
import { getDb } from "@/lib/db";
import { trusts, trustDrafts } from "@/lib/db/schema";
import { getAuthedUserId } from "@/lib/api/auth";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { openPrivatePackage } from "@/lib/skipper/privacy-vault";
import { insertAuditLog } from "@/lib/audit";

export const dynamic = "force-dynamic";
const headers = {"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache","X-Content-Type-Options":"nosniff"};
export async function GET(req:NextRequest) {
  const userId = await getAuthedUserId();
  if (!userId || !authorizeVault({kind:"human",userId,executiveAdminId:await getExecutiveAdminUserId(req)},"workspace:read",userId))
    return NextResponse.json({error:"Forbidden"},{status:403,headers});
  const vaultDenial=await checkVaultAccess(req,userId);
  if(vaultDenial)return vaultDenial;
  const trustId=req.nextUrl.searchParams.get("trustId");
  if (!trustId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trustId))
    return NextResponse.json({error:"Invalid workspace identifier"},{status:400,headers});
  try {
    const db=await getDb();
    const [row]=await db.select({id:trustDrafts.id,payload:trustDrafts.payloadJson,version:trustDrafts.version,clientId:trusts.clientId})
      .from(trustDrafts).innerJoin(trusts,eq(trustDrafts.trustId,trusts.id))
      .where(and(eq(trusts.userId,userId),eq(trusts.id,trustId),eq(trustDrafts.draftType,"skipper-private-smart-trust-draft")))
      .orderBy(desc(trustDrafts.version)).limit(1);
    if (!row) return NextResponse.json({error:"Workspace not found"},{status:404,headers});
    const data=openPrivatePackage(row.payload,userId,trustId+":smart-draft");
    // Audit must succeed before any decrypted content leaves the server.
    await insertAuditLog(db,{actorUserId:userId,action:"skipper_vault_workspace_read",entityType:"trust",entityId:trustId,metadata:{draftId:row.id,version:row.version}});
    return NextResponse.json({workspaceId:trustId,trustId,clientId:row.clientId,draftId:row.id,version:row.version,draft:data.draft,draftOnly:true},{headers});
  } catch {
    return NextResponse.json({error:"Private workspace unavailable"},{status:503,headers});
  }
}
