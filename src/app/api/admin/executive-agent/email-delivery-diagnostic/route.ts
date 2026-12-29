import { NextRequest, NextResponse } from "next/server";
import { requireSkipperCorrespondenceAdmin } from "@/lib/admin/require-skipper-correspondence-admin";
import {getEmailDiagnosticConfiguration,inspectEmailDeliveryDiagnostic,sendEmailDeliveryDiagnostic} from "@/lib/executive-agent/skipper-email-delivery-diagnostic";
import {readSkipperBoundedJson} from "@/lib/executive-agent/skipper-bounded-json";

export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=90;
const reply=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff"}});

export async function GET(req:NextRequest) {
  try{
    if(!getEmailDiagnosticConfiguration())return reply({error:"Diagnostic not configured"},404);
    if(!await requireSkipperCorrespondenceAdmin(req))return reply({error:"Unauthorized"},401);
    return reply(await inspectEmailDeliveryDiagnostic(AbortSignal.any([req.signal,AbortSignal.timeout(20000)])));
  }catch{return reply({error:"Diagnostic unavailable"},503);}
}
export async function POST(req:NextRequest) {
  try{
    const config=getEmailDiagnosticConfiguration();
    if(!config)return reply({error:"Diagnostic not configured"},404);
    if(req.headers.get("origin")!==req.nextUrl.origin)return reply({error:"Forbidden"},403);
    const admin=await requireSkipperCorrespondenceAdmin(req);
    if(!admin)return reply({error:"Unauthorized"},401);
    if(req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return reply({error:"Expected JSON"},415);
    const signal=AbortSignal.any([req.signal,AbortSignal.timeout(70000)]);
    let input:unknown;
    try{input=await readSkipperBoundedJson(new Response(req.body),1024,signal);}
    catch{return reply({error:"Invalid confirmation"},400);}
    if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==2||
        (input as Record<string,unknown>).confirmation!=="I control this test inbox"||
        (input as Record<string,unknown>).recipient!==config.recipient)return reply({error:"Invalid confirmation"},400);
    const result=await sendEmailDeliveryDiagnostic(admin,config.recipient,async()=>await requireSkipperCorrespondenceAdmin(req)===admin,signal);
    return reply({status:result},result==="accepted"?200:result==="blocked"?409:503);
  }catch{return reply({error:"Diagnostic unavailable. Check status before any further action."},503);}
}
