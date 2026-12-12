import {NextRequest,NextResponse} from "next/server";
import {resolveNpcAdminSession} from "@/lib/admin/require-npc-admin";
import {getConnection,getDb} from "@/lib/db";
import {adminLogs,marketplaceUsers} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {mysqlTruthy} from "@/lib/mysqlTruthy";
import {isProductKey} from "@/lib/product-entitlements/catalog";
import {productGrants} from "@/lib/product-entitlements/server";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store","Vary":"Cookie"}});
export async function GET(req:NextRequest){
 if(!await resolveNpcAdminSession(req))return reply({error:"Unauthorized"},401);
 const id=Number(req.nextUrl.searchParams.get("userId"));if(!Number.isSafeInteger(id)||id<=0)return reply({error:"Invalid account"},400);
 try{return reply({grants:await productGrants(id)});}catch{return reply({error:"Entitlement storage unavailable — migration required or database offline"},503);}
}
export async function POST(req:NextRequest){
 const admin=await resolveNpcAdminSession(req);if(!admin?.username)return reply({error:"Unauthorized"},401);
 if(req.headers.get("origin")!==req.nextUrl.origin)return reply({error:"Invalid origin"},403);
 const b=await req.json().catch(()=>null);if(!b||!Number.isSafeInteger(b.userId)||b.userId<=0||!isProductKey(b.productKey)||typeof b.enabled!=="boolean")return reply({error:"Invalid request"},400);
 try{
 const db=await getDb();const [u]=await db.select().from(marketplaceUsers).where(eq(marketplaceUsers.id,b.userId)).limit(1);
 if(!u||!mysqlTruthy(u.isApproved)||(b.enabled&&!mysqlTruthy(u.isActive)))return reply({error:"Account must be approved and active to grant access"},403);
 const conn=await getConnection();
 await conn.execute("INSERT INTO user_product_entitlements (user_id,product_key,enabled,granted_at,revoked_at,granted_by) VALUES (?,?,?,IF(?,CURRENT_TIMESTAMP,NULL),IF(?,NULL,CURRENT_TIMESTAMP),?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled),granted_at=IF(VALUES(enabled),CURRENT_TIMESTAMP,granted_at),revoked_at=VALUES(revoked_at),expires_at=NULL,granted_by=VALUES(granted_by)",[b.userId,b.productKey,b.enabled,b.enabled,b.enabled,admin.username]);
 await db.insert(adminLogs).values({adminId:0,action:"TOGGLE_PRODUCT_ACCESS",targetUserId:u.id,targetEmail:u.email,details:JSON.stringify({product:b.productKey,enabled:b.enabled,actor:admin.username})});
 return reply({grants:await productGrants(u.id)});
 }catch{return reply({error:"Unable to confirm entitlement update; reload before retrying"},503);}
}
