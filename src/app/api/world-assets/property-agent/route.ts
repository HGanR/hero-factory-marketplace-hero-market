import { activeAccount, productGrants } from "@/lib/product-entitlements/server";
import {NextRequest,NextResponse} from "next/server";
import {getDb} from "@/lib/db";
import {getAuthedUserId} from "@/lib/api/auth";
import {requireSameOrigin} from "@/lib/security/engine-route-access";
import {aiAgents} from "@/lib/db/schema";
import {and,eq,sql} from "drizzle-orm";
import {z} from "zod";
const env=()=>process.env.VERCEL_ENV==="production"?"production":"preview";
const headers={"Cache-Control":"private, no-store"};
const input=z.object({assetId:z.string().uuid(),agentId:z.string().uuid()}).strict();
export async function PUT(req:NextRequest){
 try{requireSameOrigin(req);}catch{return NextResponse.json({error:"Forbidden"},{status:403,headers});}
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 if(!Number.isSafeInteger(user)||user<=0||!await activeAccount(user)||!(await productGrants(user)).includes("dashboard-tools"))return NextResponse.json({error:"Access denied"},{status:403,headers});
 const p=input.safeParse(await req.json().catch(()=>null));
 if(!p.success)return NextResponse.json({error:"Invalid assignment"},{status:400,headers});
 try{
 const db=await getDb();
 const [agent]=await db.select({id:aiAgents.id}).from(aiAgents).where(and(eq(aiAgents.id,p.data.agentId),eq(aiAgents.userId,user))).limit(1);
 if(!agent)return NextResponse.json({error:"Agent must belong to your account"},{status:403,headers});
 const [rows]=await db.execute(sql`SELECT d.id FROM world_property_drafts d JOIN user_world_assets a ON a.assetId=d.asset_id AND a.userId=d.owner_id WHERE d.environment=${env()} AND d.owner_id=${user} AND d.asset_id=${p.data.assetId} LIMIT 1`);
 const property=Array.isArray(rows)?rows[0] as {id:string}|undefined:undefined;
 if(!property)return NextResponse.json({error:"Save an owned property first"},{status:403,headers});
 await db.execute(sql`INSERT INTO world_property_agents (property_id,agent_id) SELECT ${property.id},${agent.id} WHERE NOT EXISTS (SELECT 1 FROM world_property_placement_requests WHERE property_id=${property.id} AND status IN ('pending','approved')) ON DUPLICATE KEY UPDATE agent_id=world_property_agents.agent_id`);
 const [assigned]=await db.execute(sql`SELECT agent_id AS agentId FROM world_property_agents WHERE property_id=${property.id} LIMIT 1`);
 if(!Array.isArray(assigned)||(assigned[0] as {agentId?:string}|undefined)?.agentId!==agent.id)return NextResponse.json({error:"Property already assigned or public consent required"},{status:409,headers});
 return NextResponse.json({success:true},{headers});
 }catch{return NextResponse.json({error:"Assignment unavailable"},{status:503,headers});}
}

export async function GET(){
 const user=await getAuthedUserId();
 if(!user)return NextResponse.json({error:"Unauthorized"},{status:401,headers});
 if(!Number.isSafeInteger(user)||user<=0||!await activeAccount(user)||!(await productGrants(user)).includes("dashboard-tools"))return NextResponse.json({error:"Access denied"},{status:403,headers});
 try{const db=await getDb();const [rows]=await db.execute(sql`SELECT DISTINCT d.asset_id AS assetId,d.sign_name AS sign,l.name AS assetName,p.agent_id AS agentId FROM world_property_drafts d JOIN user_world_assets a ON a.assetId=d.asset_id AND a.userId=d.owner_id JOIN world_library_assets l ON l.id=d.asset_id LEFT JOIN world_property_agents p ON p.property_id=d.id WHERE d.environment=${env()} AND d.owner_id=${user} ORDER BY l.name LIMIT 500`);return NextResponse.json({items:Array.isArray(rows)?rows:[]},{headers});}catch{return NextResponse.json({error:"Owned properties unavailable"},{status:503,headers});}
}
