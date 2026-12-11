import {NextRequest,NextResponse} from "next/server";
import {requireUserId} from "@/lib/auth";
import {checkRateLimit} from "@/lib/npc/rate-limit";
import {getNpcRowByNpcId} from "@/lib/npc/db";
export async function POST(req:NextRequest){
 if(!process.env.JWT_SECRET)return NextResponse.json({error:"Service unavailable"},{status:503});
 if(req.headers.get("origin")!==req.nextUrl.origin)return NextResponse.json({error:"Forbidden"},{status:403});
 let userId:number;
 try{userId=requireUserId(req)}catch{return NextResponse.json({error:"Sign in to speak with JARVA"},{status:401})}
 if(!checkRateLimit(userId).allowed)return NextResponse.json({error:"Please wait before sending another question"},{status:429});
 const body=await req.json().catch(()=>null);
 if(typeof body?.message!=="string"||!body.message.trim()||body.message.length>2000)return NextResponse.json({error:"Enter a question of up to 2000 characters"},{status:400});
 try{
 const npc=await getNpcRowByNpcId("trust-advisor");
 if(!npc?.isActive||!/jarva/i.test(npc.name))return NextResponse.json({error:"JARVA is currently unavailable"},{status:503});
 // No private knowledge, workspace context, session identifiers or action tools cross this boundary.
 // Until a visitor-approved knowledge collection exists, use only reviewed general educational text.
 const q=body.message.toLowerCase();
 let reply="I can introduce general trust concepts and connect you with a qualified specialist. For questions specific to your circumstances, please arrange a consultation.";
 if(/\b(appointment|consultation|book|schedule)\b/.test(q))reply="You can choose a consultant and request an appointment using the consultation portal. Your appointment is not booked until the portal confirms it.";
 else if(/\b(revocable|irrevocable)\b/.test(q))reply="A revocable trust generally permits changes under its terms; an irrevocable trust generally limits them. The legal and tax consequences depend on jurisdiction and the actual instrument.";
 else if(/\b(trustee|fiduciary)\b/.test(q))reply="A trustee generally administers trust property under the trust terms and applicable law, with duties that may include loyalty, prudent management and recordkeeping.";
 else if(/\btrusts?\b/.test(q))reply="A trust is generally an arrangement in which a trustee administers property for beneficiaries or a recognized purpose. Formation, funding and tax requirements vary by jurisdiction.";
 return NextResponse.json({reply,source:"limited-education",consultationUrl:"/consultations"},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({error:"JARVA is currently unavailable"},{status:503})}
}
