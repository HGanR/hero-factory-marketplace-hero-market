import {NextRequest,NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {getDb} from '@/lib/db';
import {activeAccount} from '@/lib/product-entitlements/server';
import {marketplaceUserIdFromJwtPayload,verifyToken} from '@/lib/auth';
import {currentStudioSlot,parseStudioBooking,recordingAccess,studioKind,STUDIO_SLOT_MS} from '@/lib/troo-world/studio-bookings';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
async function visitor(request:NextRequest){
 const token=request.cookies.get('auth-token')?.value;if(!token)return null;
 const id=marketplaceUserIdFromJwtPayload(verifyToken(token));if(id===null||!Number.isSafeInteger(id)||id<=0)return null;
 return await activeAccount(id)?id:null;
}
export async function GET(request:NextRequest){
 const studio=studioKind(request.nextUrl.searchParams.get('studio'));if(!studio)return reply({error:'Invalid studio.'},400);
 try{
  const owner=await visitor(request),now=Date.now(),current=currentStudioSlot(now),db=await getDb();
  const [rows]=await db.execute(sql`SELECT id,start_ms,user_id FROM troo_studio_bookings WHERE studio=${studio} AND start_ms BETWEEN ${current} AND ${current+7*24*60*60*1000} ORDER BY start_ms LIMIT 337`);
  const sessions=rows as unknown as Array<{id:string;start_ms:number|string;user_id:number|string}>;
  const active=sessions.find(row=>Number(row.start_ms)===current);
  return reply({status:recordingAccess(active?Number(active.user_id):null,owner),canBook:owner!==null,validUntil:Math.min(current+STUDIO_SLOT_MS,now+15000),slots:sessions.map(row=>({start:new Date(Number(row.start_ms)).toISOString(),mine:owner!==null&&Number(row.user_id)===owner}))});
 }catch{return reply({error:'Studio availability is unavailable.'},503)}
}
async function boundedBody(request:NextRequest){
 const reader=request.body?.getReader();if(!reader)throw Error('Missing body');const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>12000){await reader.cancel();throw Error('Invalid body')}chunks.push(r.value)}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}
 finally{reader.releaseLock()}
}
export async function POST(request:NextRequest){
 if(request.headers.get('origin')!==request.nextUrl.origin||request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return reply({error:'Invalid request.'},403);
 try{
  const owner=await visitor(request);if(owner===null)return reply({error:'Sign in with an approved account to reserve.'},403);
  let raw:unknown;try{raw=await boundedBody(request)}catch{return reply({error:'Invalid request.'},400)}
  const booking=parseStudioBooking(raw,Date.now());if(!booking)return reply({error:'Choose a future 30-minute session and complete the brief.'},400);
  const id=randomUUID(),db=await getDb();
  try{await db.execute(sql`INSERT INTO troo_studio_bookings (id,studio,start_ms,user_id,day_utc,brief_json) VALUES (${id},${booking.studio},${booking.start},${owner},${Math.floor(booking.start/86400000)},${JSON.stringify(booking.brief)})`)}
  catch(error){const e=error as {code?:string;cause?:{code?:string}};if(e.code==='ER_DUP_ENTRY'||e.cause?.code==='ER_DUP_ENTRY')return reply({error:'That time is unavailable, or you already have a reservation for that studio on that UTC day.'},409);throw error}
  return reply({id,start:new Date(booking.start).toISOString()},201);
 }catch{return reply({error:'Reservation storage is unavailable.'},503)}
}
