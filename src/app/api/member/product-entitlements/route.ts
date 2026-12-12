import {NextRequest,NextResponse} from "next/server";
import {resolveNpcAdminSession} from "@/lib/admin/require-npc-admin";
import {verifyNpcAdminJwt} from "@/lib/admin/admin-session-jwt";
import {activeAccount,productGrants} from "@/lib/product-entitlements/server";
import {PRODUCTS} from "@/lib/product-entitlements/catalog";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","Vary":"Cookie"}});
export async function GET(req:NextRequest){try{
 if(await resolveNpcAdminSession(req))return reply({grants:PRODUCTS.map(p=>p.key)});
 const token=req.cookies.get("auth-token")?.value;if(!token)return reply({grants:[]},401);
 const p=await verifyNpcAdminJwt(token);const id=Number(p?.userId);
 if(!Number.isSafeInteger(id)||id<=0||!await activeAccount(id))return reply({grants:[]},403);
 return reply({grants:await productGrants(id)});
 }catch{return reply({grants:[],error:"Permission storage unavailable"},503);}
}
