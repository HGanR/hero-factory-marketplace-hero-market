import "server-only";
import { getConnection,getDb } from "@/lib/db";
import { marketplaceUsers } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { mysqlTruthy } from "@/lib/mysqlTruthy";
import { verifyNpcAdminJwt } from "@/lib/admin/admin-session-jwt";
import {effectiveGrants,type ProductKey} from "./catalog";
export async function activeAccount(id:number) {
 const db=await getDb();
 const [u]=await db.select({id:marketplaceUsers.id,isActive:marketplaceUsers.isActive,isApproved:marketplaceUsers.isApproved,email:marketplaceUsers.email}).from(marketplaceUsers).where(eq(marketplaceUsers.id,id)).limit(1);
 return u && mysqlTruthy(u.isActive) && mysqlTruthy(u.isApproved) ? u : null;
}
export async function productGrants(id:number):Promise<string[]> {
 const db=await getConnection();
 const [rows]=await db.execute("SELECT product_key,enabled,(expires_at IS NOT NULL AND expires_at<=CURRENT_TIMESTAMP) AS expired FROM user_product_entitlements WHERE user_id=?",[id]);
 return effectiveGrants(rows as {product_key:string;enabled:number;expired:number}[]);
}
export async function memberProductAccess(token:string|undefined,key:ProductKey):Promise<number|null>{
 if(!token)return null;
 try {const p=await verifyNpcAdminJwt(token);const id=Number(p?.userId);if(!Number.isSafeInteger(id)||id<=0||!await activeAccount(id))return null;return (await productGrants(id)).includes(key)?id:null;}catch{return null;}
}
