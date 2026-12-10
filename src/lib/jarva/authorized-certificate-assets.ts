import type { NextRequest } from "next/server";
import { getConnection, getDb } from "@/lib/db";
import { verifyToken, marketplaceUserIdFromJwtPayload } from "@/lib/auth";
import { marketplaceUsers } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

const columns = {seal:"seal_data",watermark:"watermark_data"} as const;
export type DraftAssetKind = keyof typeof columns;

// References identify a saved certificate row, not a remote URL.
// Only raster images are returned; never reuse verification codes or signatures.
export async function resolveDraftCertificateAsset(req: NextRequest, userId: number, kind: DraftAssetKind, ref: string): Promise<string | null> {
  if (!/^dashboard-certificate:[1-9][0-9]{0,9}$/.test(ref)) return null;
  const session = verifyToken(req.cookies.get("auth-token")?.value ?? "");
  if (marketplaceUserIdFromJwtPayload(session) !== userId || session?.walletProof !== "siwe-v1" || typeof session.address !== "string" || !/^0x[0-9a-f]{40}$/i.test(session.address)) return null;
  const wallet = session.address.toLowerCase();
  const db = await getDb();
  const [account] = await db.select({wallet:marketplaceUsers.walletAddress,active:marketplaceUsers.isActive,approved:marketplaceUsers.isApproved}).from(marketplaceUsers).where(eq(marketplaceUsers.id,userId)).limit(1);
  if (!account?.active || !account.approved || account.wallet?.toLowerCase() !== wallet) return null;
  const conn = await getConnection();
  const [rows] = await conn.execute("SELECT "+columns[kind]+" AS image FROM dashboard_certificates WHERE id = ? AND wallet_address = ? LIMIT 1",[Number(ref.split(":")[1]),wallet]);
  const image = (rows as unknown as {image?:unknown}[])[0]?.image;
  if (typeof image !== "string" || image.length > 1400000) return null;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
  if (!match) return null;
  const bytes = Buffer.from(match[2],"base64");
  if (bytes.length > 1048576 || bytes.toString("base64") !== match[2]) return null;
  const valid = match[1] === "png" ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  return valid ? image : null;
}
