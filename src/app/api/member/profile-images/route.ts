import {NextRequest,NextResponse} from "next/server";
import {verifyNpcAdminJwt} from "@/lib/admin/admin-session-jwt";
import {activeAccount} from "@/lib/product-entitlements/server";
import {getConnection} from "@/lib/db";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","Vary":"Cookie"}});
async function owner(req:NextRequest){
 const token=req.cookies.get("auth-token")?.value;
 if(!token)return null;
 const p=await verifyNpcAdminJwt(token);const id=Number(p?.userId);
 return Number.isSafeInteger(id)&&id>0&&await activeAccount(id)?id:null;
}
export async function GET(req:NextRequest){try{
 const id=await owner(req);if(!id)return reply({error:"Member session required"},401);
 const db=await getConnection();
 const [rows]=await db.execute("SELECT banner,avatar FROM member_profile_images WHERE user_id=?",[id]);
 return reply((rows as {banner:string|null;avatar:string|null}[])[0]??{banner:null,avatar:null});
}catch{return reply({error:"Profile storage unavailable"},503)}}
export async function PUT(req:NextRequest){try{
 if(req.headers.get("origin")!==req.nextUrl.origin)return reply({error:"Invalid origin"},403);
 const id=await owner(req);if(!id)return reply({error:"Member session required"},401);
 const raw=await req.text();if(raw.length>1800000)return reply({error:"Image too large"},413);
 const {kind,image}=JSON.parse(raw);
 if(kind!=="banner"&&kind!=="avatar")return reply({error:"Invalid image kind"},400);
 if(image!==null&&(typeof image!=="string"||image.length>1700000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(image)))return reply({error:"Invalid JPEG image"},400);
 const db=await getConnection();
 const column=kind==="banner"?"banner":"avatar";
 await db.execute("INSERT INTO member_profile_images (user_id,"+column+") VALUES (?,?) ON DUPLICATE KEY UPDATE "+column+"=VALUES("+column+")",[id,image]);
 return reply({ok:true});
}catch{return reply({error:"Profile save unavailable"},503)}}
