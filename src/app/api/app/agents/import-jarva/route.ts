import {NextRequest,NextResponse} from "next/server";
import {eq} from "drizzle-orm";
import {getDb} from "@/lib/db";
import {requireUserId,verifyToken,marketplaceUserIdFromJwtPayload} from "@/lib/auth";
import {ensureAgentTables} from "@/lib/db/agents-ensure";
import {aiAgents,oasisNpcs} from "@/lib/db/schema";
import {JARVA_SOUL_POLICY} from "@/lib/jarva/jarva-soul";
const id="platform-jarva-trust-advisor";
function authorized(req:NextRequest){
 if(!process.env.JWT_SECRET)return null;
 try{
 const owner=requireUserId(req);
 for(const key of ["admin-token","auth-token"]){
 const token=req.cookies.get(key)?.value;
 const p=token?verifyToken(token):null;
 if(p?.isAdmin===true&&marketplaceUserIdFromJwtPayload(p)===owner)return owner;
 }
 return null;
 }catch{return null}
}
export async function GET(req:NextRequest){
 return NextResponse.json({allowed:!!authorized(req)},{headers:{"Cache-Control":"private, no-store"}});
}
export async function POST(req:NextRequest){
 const userId=authorized(req);
 if(!userId||req.headers.get("origin")!==req.nextUrl.origin)return NextResponse.json({error:"Administrator required"},{status:403});
 try{
 const db=await getDb();await ensureAgentTables();
 const [npc]=await db.select().from(oasisNpcs).where(eq(oasisNpcs.npcId,"trust-advisor")).limit(1);
 if(!npc||!npc.isActive||!/jarva/i.test(npc.name))return NextResponse.json({error:"Existing active JARVA NPC not verified"},{status:409});
 const [existing]=await db.select().from(aiAgents).where(eq(aiAgents.id,id)).limit(1);
 if(existing)return existing.userId===userId?NextResponse.json({id}):NextResponse.json({error:"Platform card already belongs to another account"},{status:409});
 const owned=await db.select({id:aiAgents.id,name:aiAgents.name}).from(aiAgents).where(eq(aiAgents.userId,userId));
 if(owned.some(a=>a.name.trim().toLowerCase()==="jarva"))return NextResponse.json({error:"Existing JARVA card requires manual reconciliation"},{status:409});
 await db.insert(aiAgents).values({id,userId,name:"JARVA",description:"Digital Trust · Education & Consultation · Existing NPC: trust-advisor",systemPrompt:JARVA_SOUL_POLICY+"\nWorld mode: education and consultation only. Refer visitors to /consultations; never claim an appointment is booked without confirmation.",status:"draft",agentRuntimeType:"trust_advisor",toolsJson:JSON.stringify({crm:false,tasks:false,automations:false,siteContext:false})});
 return NextResponse.json({id});
 }catch(e){console.error("JARVA registration failed",e);return NextResponse.json({error:"Registration unavailable; refresh before retrying"},{status:503})}
}
