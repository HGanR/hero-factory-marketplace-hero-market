import {NextRequest,NextResponse} from 'next/server';
import {sql} from 'drizzle-orm';
import {resolveNpcAdminSession} from '@/lib/admin/require-npc-admin';
import {getDb} from '@/lib/db';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
export async function GET(request:NextRequest){
 try{
  if(!await resolveNpcAdminSession(request))return reply({error:'Administrator session required.'},401);
  const db=await getDb();
  const [rows]=await db.execute(sql`SELECT id,studio,start_ms,user_id,brief_json FROM troo_studio_bookings WHERE start_ms>=${Date.now()-86400000*7} ORDER BY start_ms LIMIT 200`);
  const bookings=(rows as unknown as {id:string;studio:string;start_ms:string|number;user_id:number;brief_json:unknown}[]).map(row=>({id:row.id,studio:row.studio,start:new Date(Number(row.start_ms)).toISOString(),userId:row.user_id,brief:typeof row.brief_json==='string'?JSON.parse(row.brief_json):row.brief_json}));
  return reply({bookings});
 }catch{return reply({error:'Studio reservation storage is unavailable.'},503)}
}
