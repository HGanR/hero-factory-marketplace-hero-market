import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getConnection } from "@/lib/db";
import { memberProductAccess } from "@/lib/product-entitlements/server";
import { encryptSovereignProject, decryptSovereignProject } from "@/lib/product-entitlements/sovereign-vault-crypto";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","Vary":"Cookie"}});
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const owner=(r:NextRequest)=>memberProductAccess(r.cookies.get("auth-token")?.value,"sovereign-identification");
type Row={id:string;project_json:string;updated_at:unknown};
async function readBody(r:NextRequest){
 if(!r.headers.get("content-type")?.startsWith("application/json"))throw Error("Invalid body");
 const reader=r.body?.getReader();if(!reader)throw Error("Missing body");
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>3500000){await reader.cancel();throw Error("Too large");}chunks.push(value);}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export async function GET(r:NextRequest){
 const uid=await owner(r);if(!uid)return reply({error:"ACCESS_DENIED"},403);
 const id=r.nextUrl.searchParams.get("id");if(id!==null&&!validId(id))return reply({error:"Invalid ID"},400);
 try{
 const db=await getConnection();
 if(id){const [rows]=await db.execute("SELECT id,project_json,updated_at FROM member_studio_projects WHERE user_id=? AND product_key='sovereign-identification' AND id=?",[uid,id]);const row=(rows as Row[])[0];if(!row)return reply({error:"Not found"},404);return reply({id,record:decryptSovereignProject(uid,id,row.project_json),updated_at:row.updated_at});}
 const [rows]=await db.execute("SELECT id,updated_at FROM member_studio_projects WHERE user_id=? AND product_key='sovereign-identification' ORDER BY updated_at DESC LIMIT 100",[uid]);return reply({projects:rows});
 }catch{return reply({error:"Vault unavailable"},503);}
}
export async function POST(r:NextRequest){
 const uid=await owner(r);if(!uid)return reply({error:"ACCESS_DENIED"},403);
 if(r.headers.get("origin")!==r.nextUrl.origin)return reply({error:"Invalid origin"},403);
 let p;try{p=await readBody(r);}catch{return reply({error:"Invalid or oversized request"},400);}
 if(!p||typeof p!=="object"||!["create","update","delete"].includes(p.action)||(p.action!=="create"&&!validId(p.id)))return reply({error:"Invalid action"},400);
 if(p.action!=="delete"&&(typeof p.title!=="string"||!p.title.trim()||p.title.length>160||!p.project||typeof p.project!=="object"||Array.isArray(p.project)||p.project.version!==1))return reply({error:"Invalid project"},400);
 try{
 const db=await getConnection();
 if(p.action==="create"){const id=randomUUID();const encrypted=encryptSovereignProject(uid,id,{title:p.title.trim(),project:p.project});await db.execute("INSERT INTO member_studio_projects (id,user_id,product_key,title,kind,project_json) VALUES (?,?,'sovereign-identification','Encrypted project','draft',?)",[id,uid,encrypted]);return reply({id},201);}
 let result;
 if(p.action==="delete"){[result]=await db.execute("DELETE FROM member_studio_projects WHERE user_id=? AND product_key='sovereign-identification' AND id=?",[uid,p.id]);}
 else{const encrypted=encryptSovereignProject(uid,p.id,{title:p.title.trim(),project:p.project});[result]=await db.execute("UPDATE member_studio_projects SET project_json=? WHERE user_id=? AND product_key='sovereign-identification' AND id=?",[encrypted,uid,p.id]);}
 if(!(result as {affectedRows:number}).affectedRows)return reply({error:"Not found"},404);
 return reply({id:p.id});
 }catch{return reply({error:"Vault unavailable"},503);}
}
