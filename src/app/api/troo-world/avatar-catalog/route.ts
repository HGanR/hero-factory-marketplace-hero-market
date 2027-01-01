import {NextResponse} from 'next/server';
import {sql} from 'drizzle-orm';
import {getAuthedUserId} from '@/lib/api/auth';
import {activeAccount,productGrants} from '@/lib/product-entitlements/server';
import {getDb} from '@/lib/db';
import {verseWorldAvailable} from '@/lib/troo-world/city-preview-mode';

export const dynamic='force-dynamic';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store'};
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers});

/** List only finalized, account-owned Agency characters; never expose Blob paths. */
export async function GET(){
 if(!verseWorldAvailable())return reply({error:'World unavailable'},404);
 if(process.env.AGENT_CHARACTER_UPLOAD_ENABLED!=='true'||!process.env.MEMBER_WORLD_PRIVATE_BLOB_READ_WRITE_TOKEN)return reply({error:'Characters unavailable'},503);
 try{
  const userId=await getAuthedUserId();
  if(!userId)return reply({error:'Unauthorized'},401);
  if(!Number.isSafeInteger(userId)||userId<=0||!await activeAccount(userId)||!(await productGrants(userId)).includes('dashboard-tools'))return reply({error:'Access denied'},403);
  const db=await getDb();
  const result=await db.execute(sql`SELECT a.id,a.name,c.byteLength FROM ai_agents a INNER JOIN ai_agent_characters c ON c.agentId=a.id AND c.userId=a.userId WHERE a.userId=${userId} ORDER BY a.updatedAt DESC LIMIT 100`);
  const raw=result as unknown;
  const rows=Array.isArray(raw)?(Array.isArray(raw[0])?raw[0]:raw):(raw as {rows?:unknown[]})?.rows;
  const items=(rows??[]).flatMap(value=>{
   const row=value as {id?:unknown;name?:unknown;byteLength?:unknown};
   const byteLength=Number(row.byteLength);
   return typeof row.id==='string'&&typeof row.name==='string'&&Number.isSafeInteger(byteLength)&&byteLength>0?[{id:row.id,name:row.name,byteLength}]:[];
  });
  return reply({items});
 }catch{return reply({error:'Characters unavailable'},503);}
}
