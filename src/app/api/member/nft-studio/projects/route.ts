import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { memberProductAccess } from "@/lib/product-entitlements/server";
import { getConnection } from "@/lib/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data,{status,headers:{"Cache-Control":"no-store","Vary":"Cookie"}});
const validId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
async function owner(request: NextRequest) {
 return memberProductAccess(request.cookies.get("auth-token")?.value, "nft-studio");
}
async function body(request: NextRequest) {
 if (!request.headers.get("content-type")?.startsWith("application/json")) throw new Error("Invalid body");
 const reader = request.body?.getReader();
 if (!reader) throw new Error("Missing body");
 const chunks: Uint8Array[] = []; let size = 0;
 try { while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>3500000){await reader.cancel();throw new Error("Project exceeds 3.5 MB");}chunks.push(value);} }
 finally {reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export async function GET(request: NextRequest) {
 const key=await owner(request);if(!key)return reply({error:"ACCESS_DENIED"},403);
 const id=request.nextUrl.searchParams.get("id");
 if(id!==null&&!validId(id))return reply({error:"Invalid project ID"},400);
 try {
 const db=await getConnection();
 if(id){const [rows]=await db.execute("SELECT id,title,kind,project_json,updated_at FROM member_studio_projects WHERE user_id=? AND product_key='nft-studio' AND id=?",[key,id]);const row=(rows as Array<Record<string,unknown>>)[0];return row?reply({...row,project:JSON.parse(String(row.project_json)),project_json:undefined}):reply({error:"Not found"},404);}
 const [rows]=await db.execute("SELECT id,title,kind,created_at,updated_at FROM member_studio_projects WHERE user_id=? AND product_key='nft-studio' ORDER BY updated_at DESC LIMIT 100",[key]);return reply({projects:rows});
 }catch{return reply({error:"Project storage unavailable"},503);}
}
export async function POST(request: NextRequest) {
 const key=await owner(request);if(!key)return reply({error:"ACCESS_DENIED"},403);
 if(request.headers.get("origin")!==request.nextUrl.origin)return reply({error:"Invalid origin"},403);
 let p;try{p=await body(request);}catch{return reply({error:"Invalid or oversized request"},400);}
 if(!p||typeof p!=="object")return reply({error:"Invalid request"},400);
 const {action,id,title,kind,project}=p;
 if(!["create","update","rename","duplicate","delete"].includes(action)||(action!=="create"&&!validId(id)))return reply({error:"Invalid action"},400);
 if(["create","update","rename"].includes(action)&&(typeof title!=="string"||!title.trim()||title.length>160))return reply({error:"Invalid title"},400);
 if(["create","update"].includes(action)&&(!["draft","template"].includes(kind)||project?.version!==1||!Array.isArray(project.layers)||project.layers.length>100||!project.collection||!project.card))return reply({error:"Invalid project"},400);
 try{
 const db=await getConnection();const newId=randomUUID();let result;
 if(action==="create"){await db.execute("INSERT INTO member_studio_projects (id,user_id,product_key,title,kind,project_json) VALUES (?,?,'nft-studio',?,?,?)",[newId,key,title.trim(),kind,JSON.stringify(project)]);return reply({id:newId},201);}
 if(action==="update") [result]=await db.execute("UPDATE member_studio_projects SET title=?,kind=?,project_json=? WHERE user_id=? AND product_key='nft-studio' AND id=?",[title.trim(),kind,JSON.stringify(project),key,id]);
 else if(action==="rename") [result]=await db.execute("UPDATE member_studio_projects SET title=? WHERE user_id=? AND product_key='nft-studio' AND id=?",[title.trim(),key,id]);
 else if(action==="delete") [result]=await db.execute("DELETE FROM member_studio_projects WHERE user_id=? AND product_key='nft-studio' AND id=?",[key,id]);
 else [result]=await db.execute("INSERT INTO member_studio_projects (id,user_id,product_key,title,kind,project_json) SELECT ?,user_id,product_key,LEFT(CONCAT(title,' copy'),160),kind,project_json FROM member_studio_projects WHERE user_id=? AND product_key='nft-studio' AND id=?",[newId,key,id]);
 if(!(result as {affectedRows:number}).affectedRows)return reply({error:"Not found"},404);
 return reply({id:action==="duplicate"?newId:id});
 }catch{return reply({error:"Project storage unavailable"},503);}
}
