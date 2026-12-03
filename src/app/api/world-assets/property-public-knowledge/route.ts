import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {getAuthedUserId} from "@/lib/api/auth";
import {requireSameOrigin} from "@/lib/security/engine-route-access";
import {sql} from "drizzle-orm";
import {z} from "zod";
const env=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
const headers={"Cache-Control":"private, no-store"};
const id=z.string().uuid();
const input=z.object({assetId:id,enabled:z.boolean(),name:z.string().trim().min(1).max(80),description:z.string().trim().max(2000),qa:z.array(z.object({question:z.string().trim().min(1).max(250),answer:z.string().trim().min(1).max(1000)}).strict()).max(20)}).strict();
async function property(user:number,asset:string){
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT d.id FROM world_property_drafts d JOIN user_world_assets a ON a.assetId=d.asset_id AND a.userId=d.owner_id WHERE d.environment=${env()} AND d.owner_id=${user} AND d.asset_id=${asset} LIMIT 1`);
 return Array.isArray(rows)?rows[0] as {id:string}|undefined:undefined;
}
export async function GET(req:NextRequest){
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const p=id.safeParse(req.nextUrl.searchParams.get("assetId"));
 if(!p.success)return NextResponse.json({error:"Invalid asset"},{status:400,headers});
 try{
 const prop=await property(user,p.data);
 if(!prop)return NextResponse.json({error:"Save an owned property first"},{status:403,headers});
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT enabled,public_name AS name,public_description AS description,public_qa_json AS qa FROM world_property_public_knowledge WHERE property_id=${prop.id} LIMIT 1`);
 const row=Array.isArray(rows)?rows[0] as {enabled:number;name:string;description:string;qa:string}|undefined:undefined;
 return NextResponse.json({profile:row?{enabled:Boolean(row.enabled),name:row.name,description:row.description,qa:JSON.parse(row.qa)}:null},{headers});
 }catch{return NextResponse.json({error:"Profile unavailable"},{status:503,headers});}
}
export async function PUT(req:NextRequest){
 try{requireSameOrigin(req);}catch{return NextResponse.json({error:"Forbidden"},{status:403,headers});}
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const raw=await req.text();
 if(Buffer.byteLength(raw,"utf8")>60000)return NextResponse.json({error:"Profile too large"},{status:413,headers});
 let body:unknown;try{body=JSON.parse(raw)}catch{return NextResponse.json({error:"Invalid JSON"},{status:400,headers});}
 const p=input.safeParse(body);
 if(!p.success)return NextResponse.json({error:"Invalid public profile"},{status:400,headers});
 try{
 const prop=await property(user,p.data.assetId);
 if(!prop)return NextResponse.json({error:"Save an owned property first"},{status:403,headers});
 const {enabled,name,description,qa}=p.data;
 const serialized=JSON.stringify(qa);
 const db=await getDb();
 await db.execute(sql`INSERT INTO world_property_public_knowledge (property_id,enabled,public_name,public_description,public_qa_json) VALUES (${prop.id},${enabled},${name},${description},${serialized}) ON DUPLICATE KEY UPDATE enabled=${enabled},public_name=${name},public_description=${description},public_qa_json=${serialized}`);
 return NextResponse.json({success:true},{headers});
 }catch{return NextResponse.json({error:"Profile save unavailable"},{status:503,headers});}
}
