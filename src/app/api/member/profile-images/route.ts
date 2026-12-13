import {NextRequest,NextResponse} from "next/server";
import {verifyNpcAdminJwt,npcJwtPayloadIsAdmin} from "@/lib/admin/admin-session-jwt";
import {activeAccount} from "@/lib/product-entitlements/server";
import {getConnection} from "@/lib/db";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","Vary":"Cookie"}});
async function owner(req:NextRequest){
 for(const name of ["auth-token","admin-token"]){
 const token=req.cookies.get(name)?.value;if(!token)continue;
 const p=await verifyNpcAdminJwt(token);const id=Number(p?.userId);
 if(!Number.isSafeInteger(id)||id<=0)continue;
 if(name==="admin-token"&&!npcJwtPayloadIsAdmin(p))continue;
 if(await activeAccount(id))return id;
 }
 return null;
}
export async function GET(req:NextRequest){try{
 const id=await owner(req);if(!id)return reply({error:"Member session required"},401);
 const db=await getConnection();
 const [rows]=await db.execute("SELECT banner,avatar FROM member_profile_images WHERE user_id=?",[id]);
 return reply((rows as {banner:string|null;avatar:string|null}[])[0]??{banner:null,avatar:null});
}catch(e){console.error("[profile-images GET]",(e as {code?:string}).code??"unknown");return reply({error:"Profile storage unavailable"},503)}}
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
}catch(e){console.error("[profile-images PUT]",(e as {code?:string}).code??"unknown");return reply({error:"Profile save unavailable"},503)}}
