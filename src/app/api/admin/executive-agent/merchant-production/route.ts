import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { operate, brief, hash, MerchantError, type Job, type CivilProgress } from "./merchant-production-contract";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store"};
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers});
type Row={id:string;brief_json:string;request_hash:string;state:Job["state"];worker_id:string|null;local_project_id:string|null;civil_progress_json:string|null};
function view(row:Row):Job{
 const b=brief(JSON.parse(row.brief_json));
 if(hash(b)!==row.request_hash)throw new MerchantError("Request integrity failure.",409);
 return {id:row.id,brief:b,state:row.state,workerId:row.worker_id,localProjectId:row.local_project_id,requestHash:row.request_hash,progress:row.civil_progress_json?JSON.parse(row.civil_progress_json):null};
}
async function service(owner:number){
 const db=await getDb();
 async function get(id:string){const [rows]=await db.execute(sql`SELECT id,brief_json,request_hash,state,worker_id,local_project_id,civil_progress_json FROM skipper_merchant_requests WHERE id=${id} AND admin_user_id=${owner} LIMIT 1`) as unknown as [Row[],unknown];return rows[0]?view(rows[0]):null;}
 async function list(){const [rows]=await db.execute(sql`SELECT id,brief_json,request_hash,state,worker_id,local_project_id,civil_progress_json FROM skipper_merchant_requests WHERE admin_user_id=${owner} ORDER BY CASE WHEN state IN ('queued','claimed') THEN 0 ELSE 1 END, created_at ASC LIMIT 100`) as unknown as [Row[],unknown];return rows.map(row=>{const job=view(row);if("kind" in job.brief){const {referenceImage,...rest}=job.brief;return {...job,brief:rest};}return job;});}
 async function changed(query:ReturnType<typeof sql>){const [result]=await db.execute(query) as unknown as [{affectedRows:number},unknown];return result.affectedRows===1;}
 return {list,get,
  create:async(id:string,b:Job["brief"],h:string)=>{await db.execute(sql`INSERT INTO skipper_merchant_requests(id,admin_user_id,brief_json,request_hash,state) VALUES(${id},${owner},${JSON.stringify(b)},${h},'queued')`);},
  claim:(id:string,worker:string)=>changed(sql`UPDATE skipper_merchant_requests SET state='claimed',worker_id=${worker} WHERE id=${id} AND admin_user_id=${owner} AND state='queued'`),
  acknowledge:(id:string,worker:string,project:string)=>changed(sql`UPDATE skipper_merchant_requests SET state='imported',local_project_id=${project} WHERE id=${id} AND admin_user_id=${owner} AND state='claimed' AND worker_id=${worker}`),
  report:(id:string,worker:string,project:string,previous:CivilProgress|null,next:CivilProgress)=>changed(sql`UPDATE skipper_merchant_requests SET civil_progress_json=${JSON.stringify(next)} WHERE id=${id} AND admin_user_id=${owner} AND worker_id=${worker} AND local_project_id=${project} AND state='imported' AND civil_progress_json <=> ${previous?JSON.stringify(previous):null}`),
  cancel:(id:string)=>changed(sql`UPDATE skipper_merchant_requests SET state='cancelled' WHERE id=${id} AND admin_user_id=${owner} AND state='queued'`)};
}
export async function GET(req:NextRequest){
 const owner=await getExecutiveAdminUserId(req);if(owner==null)return reply({ok:false,error:"Unauthorized"},401);
 if(process.env.SKIPPER_MERCHANT_DISPATCH_ENABLED!=="true")return reply({ok:false,error:"Merchant dispatch is not enabled."},503);
 try{return reply({ok:true,accountId:String(owner),jobs:await (await service(owner)).list()});}catch{return reply({ok:false,error:"Merchant queue unavailable."},503);}
}
export async function POST(req:NextRequest){
 const owner=await getExecutiveAdminUserId(req);if(owner==null)return reply({ok:false,error:"Unauthorized"},401);
 if(req.headers.get("origin")!==new URL(req.url).origin)return reply({ok:false,error:"Same-origin request required."},403);
 if(process.env.SKIPPER_MERCHANT_DISPATCH_ENABLED!=="true")return reply({ok:false,error:"Merchant dispatch is not enabled."},503);
 const length=Number(req.headers.get("content-length"));if(!Number.isFinite(length)||length>55000)return reply({ok:false,error:"Request too large."},413);
 try{const reader=req.body?.getReader();if(!reader)return reply({ok:false,error:"Request body required."},400);
 const chunks:Uint8Array[]=[];let bytes=0;try{for(;;){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>55000){await reader.cancel();return reply({ok:false,error:"Request too large."},413);}chunks.push(next.value);}}finally{reader.releaseLock();}
 const raw=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
 const job=await operate(JSON.parse(raw),await service(owner),process.env.SKIPPER_CIVIL_CONCEPT_ENABLED==="true");return reply({ok:true,accountId:String(owner),job});}
 catch(e){return reply({ok:false,error:e instanceof MerchantError?e.message:"Merchant operation not confirmed. Review before retrying."},e instanceof MerchantError?e.status:e instanceof SyntaxError?400:503);}
}
