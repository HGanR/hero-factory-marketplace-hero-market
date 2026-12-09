import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {sql} from "drizzle-orm";
import {engineRouteActor} from "@/lib/security/engine-route-access";
import {loadGreenLayout} from "@/lib/troo-world/green-terrain-store";
import {readPrivateWorldGlb} from "@/lib/world-assets/private-glb-storage";
import {z} from "zod";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const missing=()=>NextResponse.json({error:"Asset not found"},{status:404,headers});
export async function GET(req:NextRequest,{params}:{params:Promise<{propertyId:string}>}){
 try{
 const {propertyId}=await params;
 if(!z.string().uuid().safeParse(propertyId).success)return missing();
 const env=process.env.VERCEL_ENV==="production"?"production":"preview";
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT l.metadataJson AS metadata FROM world_property_placement_requests r JOIN world_property_drafts d ON d.id=r.property_id JOIN world_library_assets l ON l.id=d.asset_id JOIN user_world_assets a ON a.assetId=d.asset_id AND a.userId=d.owner_id WHERE r.property_id=${propertyId} AND r.status='approved' AND d.environment=${env} AND l.isActive=1 AND l.status<>'archived' LIMIT 1`);
 const row=Array.isArray(rows)?rows[0] as {metadata:unknown}|undefined:undefined;
 if(!row)return missing();
 let admin=false;try{admin=(await engineRouteActor(req)).admin}catch{}
 if(!admin){
 const town=await loadGreenLayout();
 if(!town?.layout.imports.some(p=>p.elementKey==="member-"+propertyId&&p.glbUrl==="/api/world-assets/town-property/"+propertyId))return missing();
 }
 const meta=(typeof row.metadata==="string"?JSON.parse(row.metadata):row.metadata) as {distribution?:string;pathname?:string}|null;
 if(meta?.distribution!=="private_grant"||typeof meta.pathname!=="string")return missing();
 const result=await readPrivateWorldGlb(meta.pathname);
 if(!result||result.statusCode!==200||!result.stream)return missing();
 return new Response(result.stream,{headers:{...headers,"Content-Type":"model/gltf-binary","Content-Disposition":"inline"}});
 }catch{return missing()}
}
