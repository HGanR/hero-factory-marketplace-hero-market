import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {getAuthedUserId} from "@/lib/api/auth";
import {requireSameOrigin} from "@/lib/security/engine-route-access";
import {sql} from "drizzle-orm";
import {z} from "zod";
const env=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
const headers={"Cache-Control":"private, no-store"};
export async function GET(req:NextRequest){
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const asset=z.string().uuid().safeParse(req.nextUrl.searchParams.get("assetId"));
 if(!asset.success)return NextResponse.json({error:"Invalid asset"},{status:400,headers});
 try{
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT r.status FROM world_property_drafts d JOIN user_world_assets a ON a.assetId=d.asset_id AND a.userId=d.owner_id JOIN world_property_placement_requests r ON r.property_id=d.id WHERE d.environment=${env()} AND d.owner_id=${user} AND d.asset_id=${asset.data} LIMIT 1`);
 return NextResponse.json({status:Array.isArray(rows)?(rows[0] as {status:string}|undefined)?.status??null:null},{headers});
 }catch{return NextResponse.json({error:"Placement status unavailable"},{status:503,headers});}
}
export async function POST(req:NextRequest){
 try{requireSameOrigin(req);}catch{return NextResponse.json({error:"Forbidden"},{status:403,headers});}
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const p=z.object({assetId:z.string().uuid()}).strict().safeParse(await req.json().catch(()=>null));
 if(!p.success)return NextResponse.json({error:"Invalid asset"},{status:400,headers});
 try{
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT d.id FROM world_property_drafts d JOIN user_world_assets a ON a.assetId=d.asset_id AND a.userId=d.owner_id WHERE d.environment=${env()} AND d.owner_id=${user} AND d.asset_id=${p.data.assetId} LIMIT 1`);
 const property=Array.isArray(rows)?rows[0] as {id:string}|undefined:undefined;
 if(!property)return NextResponse.json({error:"Save an owned property first"},{status:403,headers});
 await db.execute(sql`INSERT INTO world_property_placement_requests (property_id,status) VALUES (${property.id},'pending') ON DUPLICATE KEY UPDATE property_id=property_id`);
 const [result]=await db.execute(sql`SELECT status FROM world_property_placement_requests WHERE property_id=${property.id} LIMIT 1`);
 const row=Array.isArray(result)?result[0] as {status:string}|undefined:undefined;
 if(!row)throw Error("Request unavailable");
 return NextResponse.json({success:true,status:row.status},{headers});
 }catch{return NextResponse.json({error:"Placement request unavailable"},{status:503,headers});}
}
