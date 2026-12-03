import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {getAuthedUserId} from "@/lib/api/auth";
import {requireSameOrigin} from "@/lib/security/engine-route-access";
import {sql} from "drizzle-orm";
import {randomUUID} from "crypto";
import {z} from "zod";
const env=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
const headers={"Cache-Control":"private, no-store"};
const id=z.string().uuid();
const input=z.object({assetId:id,sign:z.string().trim().max(80),wall:z.string().regex(/^#[0-9a-fA-F]{6}$/),trim:z.string().regex(/^#[0-9a-fA-F]{6}$/)}).strict();
async function owned(user:number,asset:string){
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT id FROM user_world_assets WHERE userId=${user} AND assetId=${asset} LIMIT 1`);
 return Array.isArray(rows)&&rows.length>0;
}
export async function GET(req:NextRequest){
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const parsed=id.safeParse(req.nextUrl.searchParams.get("assetId"));
 if(!parsed.success)return NextResponse.json({error:"Invalid asset"},{status:400,headers});
 try{
 if(!await owned(user,parsed.data))return NextResponse.json({error:"Asset not owned"},{status:403,headers});
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT id,sign_name AS sign,wall_color AS wall,trim_color AS trim FROM world_property_drafts WHERE environment=${env()} AND owner_id=${user} AND asset_id=${parsed.data} LIMIT 1`);
 return NextResponse.json({draft:Array.isArray(rows)?rows[0]??null:null},{headers});
 }catch{return NextResponse.json({error:"Draft unavailable"},{status:503,headers});}
}
export async function PUT(req:NextRequest){
 try{requireSameOrigin(req);}catch{return NextResponse.json({error:"Forbidden"},{status:403,headers});}
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const p=input.safeParse(await req.json().catch(()=>null));
 if(!p.success)return NextResponse.json({error:"Invalid customization"},{status:400,headers});
 const {assetId,sign,wall,trim}=p.data;
 try{
 if(!await owned(user,assetId))return NextResponse.json({error:"Asset not owned"},{status:403,headers});
 const db=await getDb();
 await db.execute(sql`INSERT INTO world_property_drafts (id,environment,owner_id,asset_id,sign_name,wall_color,trim_color) VALUES (${randomUUID()},${env()},${user},${assetId},${sign},${wall},${trim}) ON DUPLICATE KEY UPDATE sign_name=${sign},wall_color=${wall},trim_color=${trim}`);
 return NextResponse.json({success:true},{headers});
 }catch{return NextResponse.json({error:"Could not save draft"},{status:503,headers});}
}
