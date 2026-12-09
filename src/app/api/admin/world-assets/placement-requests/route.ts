import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {engineRouteActor,requireSameOrigin} from "@/lib/security/engine-route-access";
import {sql} from "drizzle-orm";
import {z} from "zod";
const env=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
const headers={"Cache-Control":"private, no-store"};
export async function GET(req:NextRequest){
 try{
 if(!(await engineRouteActor(req)).admin)return NextResponse.json({error:"Forbidden"},{status:403,headers});
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT r.property_id AS propertyId,r.status,r.created_at AS createdAt,d.owner_id AS ownerId,d.asset_id AS assetId,d.sign_name AS sign,d.wall_color AS wall,d.trim_color AS trim,p.agent_id AS agentId,l.modelUrl AS modelUrl,l.name AS assetName FROM world_property_placement_requests r JOIN world_property_drafts d ON d.id=r.property_id JOIN world_library_assets l ON l.id=d.asset_id LEFT JOIN world_property_agents p ON p.property_id=d.id WHERE d.environment=${env()} ORDER BY r.created_at DESC LIMIT 200`);
 const requests=Array.isArray(rows)?rows.map(row=>{const r=row as {propertyId:string;modelUrl:string;status:string};return {...r,modelUrl:r.status==="approved"&&r.modelUrl?.startsWith("/api/world-assets/private/")?"/api/world-assets/town-property/"+r.propertyId:r.modelUrl}}):[];
 return NextResponse.json({requests},{headers});
 }catch{return NextResponse.json({error:"Review queue unavailable"},{status:503,headers});}
}
export async function PATCH(req:NextRequest){
 try{
 requireSameOrigin(req);
 if(!(await engineRouteActor(req)).admin)return NextResponse.json({error:"Forbidden"},{status:403,headers});
 }catch{return NextResponse.json({error:"Forbidden"},{status:403,headers});}
 const p=z.object({propertyId:z.string().uuid(),decision:z.enum(["approved","rejected"])}).strict().safeParse(await req.json().catch(()=>null));
 if(!p.success)return NextResponse.json({error:"Invalid decision"},{status:400,headers});
 try{
 const db=await getDb();
 const [result]=await db.execute(sql`UPDATE world_property_placement_requests r JOIN world_property_drafts d ON d.id=r.property_id SET r.status=${p.data.decision} WHERE r.property_id=${p.data.propertyId} AND d.environment=${env()} AND r.status='pending' AND EXISTS (SELECT 1 FROM user_world_assets a WHERE a.userId=d.owner_id AND a.assetId=d.asset_id)`);
 if((result as unknown as {affectedRows?:number}).affectedRows!==1)return NextResponse.json({error:"Request no longer pending or ownership unavailable"},{status:409,headers});
 return NextResponse.json({success:true,status:p.data.decision},{headers});
 }catch{return NextResponse.json({error:"Decision unavailable"},{status:503,headers});}
}
