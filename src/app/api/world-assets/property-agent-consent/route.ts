import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {getAuthedUserId} from "@/lib/api/auth";
import {requireSameOrigin} from "@/lib/security/engine-route-access";
import {sql} from "drizzle-orm";
import {z} from "zod";
const env=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
const headers={"Cache-Control":"private, no-store"};
const input=z.object({assetId:z.string().uuid(),agentId:z.string().uuid(),authorize:z.boolean()}).strict();
export async function PUT(req:NextRequest){
 try{requireSameOrigin(req);}catch{return NextResponse.json({error:"Forbidden"},{status:403,headers});}
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 const p=input.safeParse(await req.json().catch(()=>null));
 if(!p.success)return NextResponse.json({error:"Invalid consent"},{status:400,headers});
 const {assetId,agentId,authorize}=p.data;
 try{
 const db=await getDb();
 const [rows]=await db.execute(sql`SELECT d.id FROM world_property_drafts d JOIN user_world_assets a ON a.assetId=d.asset_id AND a.userId=d.owner_id JOIN world_property_agents p ON p.property_id=d.id JOIN ai_agents g ON g.id=p.agent_id AND g.userId=d.owner_id WHERE d.environment=${env()} AND d.owner_id=${user} AND d.asset_id=${assetId} AND p.agent_id=${agentId} LIMIT 1`);
 const property=Array.isArray(rows)?rows[0] as {id:string}|undefined:undefined;
 if(!property)return NextResponse.json({error:"Owned property and assigned agent required"},{status:403,headers});
 if(authorize){
 await db.execute(sql`INSERT INTO world_property_agent_consent (property_id,agent_id,owner_id,status) VALUES (${property.id},${agentId},${user},'pending') ON DUPLICATE KEY UPDATE status=IF(agent_id=VALUES(agent_id) AND owner_id=VALUES(owner_id) AND status='approved','approved','pending'),agent_id=VALUES(agent_id),owner_id=VALUES(owner_id)`);
 }else{
 await db.execute(sql`UPDATE world_property_agent_consent SET status='revoked' WHERE property_id=${property.id} AND agent_id=${agentId} AND owner_id=${user}`);
 }
 return NextResponse.json({success:true},{headers});
 }catch{return NextResponse.json({error:"Consent storage unavailable"},{status:503,headers});}
}
