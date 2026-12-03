import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {sql} from "drizzle-orm";
import {engineRouteActor,requireSameOrigin} from "@/lib/security/engine-route-access";
import {OBJECT_LIBRARY} from "@/lib/troo-world/shared-asset-library";
import {worldLibraryAssets} from "@/lib/db/schema.worlds";
import {eq} from "drizzle-orm";
const environment=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
const headers={"Cache-Control":"no-store"};
export async function GET(){
 try{
 const db=await getDb();
 const result=await db.execute(sql`SELECT asset_key FROM world_explorer_visibility WHERE environment=${environment()} AND hidden=TRUE`);
 const rows=result[0] as unknown as {asset_key:string}[];
 return NextResponse.json({hidden:rows.map(r=>r.asset_key)},{headers});
 }catch{return NextResponse.json({error:"Visibility settings unavailable"},{status:503,headers});}
}
export async function PATCH(req:NextRequest){
 try{requireSameOrigin(req);if(!(await engineRouteActor(req)).admin)return NextResponse.json({error:"Unauthorized"},{status:403});}catch{return NextResponse.json({error:"Unauthorized"},{status:403});}
 const b=await req.json().catch(()=>null);
 if(!b||typeof b.key!=="string"||b.key.length>160||typeof b.hidden!=="boolean")return NextResponse.json({error:"Invalid visibility setting"},{status:400});
 try{
 const db=await getDb();
 if(b.key.startsWith("library:")){
 if(!OBJECT_LIBRARY.some(a=>"library:"+a.key===b.key))return NextResponse.json({error:"Unknown asset"},{status:404});
 }else{
 const [row]=await db.select({id:worldLibraryAssets.id}).from(worldLibraryAssets).where(eq(worldLibraryAssets.id,b.key)).limit(1);
 if(!row)return NextResponse.json({error:"Unknown asset"},{status:404});
 }
 await db.execute(sql`INSERT INTO world_explorer_visibility (environment,asset_key,hidden) VALUES (${environment()},${b.key},${b.hidden}) ON DUPLICATE KEY UPDATE hidden=${b.hidden}`);
 return NextResponse.json({success:true},{headers});
 }catch{return NextResponse.json({error:"Visibility update failed"},{status:503,headers});}
}
