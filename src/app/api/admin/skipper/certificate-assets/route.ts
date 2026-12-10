import { NextRequest, NextResponse } from "next/server";
import { getAuthedUserId } from "@/lib/api/auth";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { verifyToken, marketplaceUserIdFromJwtPayload } from "@/lib/auth";
import { getDb, getConnection } from "@/lib/db";
import { marketplaceUsers } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function GET(req: NextRequest) {
  const headers = {"Cache-Control":"private, no-store"};
  const userId = await getAuthedUserId();
  const session = verifyToken(req.cookies.get("auth-token")?.value ?? "");
  if (!userId || await getExecutiveAdminUserId(req) !== userId || marketplaceUserIdFromJwtPayload(session) !== userId || session?.walletProof !== "siwe-v1" || typeof session.address !== "string" || !/^0x[0-9a-f]{40}$/i.test(session.address))
    return NextResponse.json({error:"Verified executive wallet session required"},{status:403,headers});
  try {
    const wallet = session.address.toLowerCase();
    const db = await getDb();
    const [account] = await db.select({wallet:marketplaceUsers.walletAddress,active:marketplaceUsers.isActive,approved:marketplaceUsers.isApproved}).from(marketplaceUsers).where(eq(marketplaceUsers.id,userId)).limit(1);
    if (!account?.active || !account.approved || account.wallet?.toLowerCase() !== wallet)
      return NextResponse.json({error:"Wallet not authorized"},{status:403,headers});
    const conn = await getConnection();
    const [rows] = await conn.execute("SELECT id, created_at, (seal_data IS NOT NULL AND LENGTH(seal_data)>0) AS hasSeal, (watermark_data IS NOT NULL AND LENGTH(watermark_data)>0) AS hasWatermark FROM dashboard_certificates WHERE wallet_address = ? ORDER BY id DESC LIMIT 100",[wallet]);
    const assets = (rows as unknown as {id:number;created_at:unknown;hasSeal:number;hasWatermark:number}[]).map(row=>({ref:"dashboard-certificate:"+row.id,createdAt:row.created_at,hasSeal:Boolean(row.hasSeal),hasWatermark:Boolean(row.hasWatermark)}));
    return NextResponse.json({assets},{headers});
  } catch {
    return NextResponse.json({error:"Certificate library unavailable"},{status:503,headers});
  }
}
