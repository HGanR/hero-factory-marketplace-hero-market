import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {loadGreenLayout} from "@/lib/troo-world/green-terrain-store";
import {sql} from "drizzle-orm";
import {z} from "zod";
const input=z.object({propertyId:z.string().uuid(),message:z.string().trim().min(1).max(500)}).strict();
const qaSchema=z.array(z.object({question:z.string(),answer:z.string()})).max(20);
const headers={"Cache-Control":"no-store"};
const env=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
export async function POST(req:NextRequest){
 const p=input.safeParse(await req.json().catch(()=>null));
 if(!p.success)return NextResponse.json({error:"Invalid question"},{status:400,headers});
 try{
 const town=await loadGreenLayout();
 if(!town||!town.layout.imports.some(v=>v.elementKey==="member-"+p.data.propertyId))return NextResponse.json({error:"Property unavailable"},{status:404,headers});
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT k.public_name AS name,k.public_description AS description,k.public_qa_json AS qa FROM world_property_public_knowledge k JOIN world_property_drafts d ON d.id=k.property_id JOIN world_property_placement_requests r ON r.property_id=d.id JOIN world_property_agents a ON a.property_id=d.id JOIN user_world_assets u ON u.userId=d.owner_id AND u.assetId=d.asset_id WHERE d.id=${p.data.propertyId} AND d.environment=${env()} AND r.status='approved' AND k.enabled=TRUE LIMIT 1`);
 const row=Array.isArray(rows)?rows[0] as {name:string;description:string;qa:string}|undefined:undefined;
 if(!row)return NextResponse.json({error:"Visitor conversations unavailable"},{status:404,headers});
 const qa=qaSchema.parse(JSON.parse(row.qa));
 const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,"").trim().replace(/\s+/g," ");
 const match=qa.find(q=>normalize(q.question)===normalize(p.data.message));
 return NextResponse.json({name:row.name,response:match?.answer??(row.description?row.description+"\n\n":"")+"Please choose one of the approved business questions below.",questions:qa.map(q=>q.question)},{headers});
 }catch{return NextResponse.json({error:"Business information unavailable"},{status:503,headers});}
}
