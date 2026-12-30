import {NextRequest,NextResponse} from 'next/server';
import {createHmac,timingSafeEqual} from 'node:crypto';
import type {Connection,RowDataPacket} from 'mysql2/promise';
import {getExecutiveAdminUserId} from '@/lib/admin/get-executive-admin-user-id';
import {createVerifiedApplicationConnection} from '@/lib/db/verified-application-connection';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=90;
// Temporary, single-purpose administrator migration. No caller-supplied SQL.
const expiresAt=Date.parse('2026-12-30T11:00:00Z');
const origin='https://troothhurtz.app';
const path='/api/admin/troo-world/studio-schema-install';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'",'Referrer-Policy':'same-origin','Vary':'Cookie'};
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers});
const CREATE=`CREATE TABLE IF NOT EXISTS \`hero-market\`.troo_studio_bookings (
 id CHAR(36) NOT NULL PRIMARY KEY,
 studio VARCHAR(16) NOT NULL,
 start_ms BIGINT NOT NULL,
 user_id BIGINT NOT NULL,
 day_utc INT NOT NULL,
 brief_json JSON NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY studio_time (studio,start_ms),
 UNIQUE KEY member_studio_day (studio,user_id,day_utc),
 KEY owner_time (user_id,start_ms)
)`;
function available(req:NextRequest){
 return Date.now()<expiresAt&&req.nextUrl.origin===origin&&process.env.VERCEL_ENV==='production'&&
  process.env.SKIPPER_CAMPAIGN_VALIDATION_MODE===undefined&&process.env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL===undefined&&
  Boolean(process.env.CRON_SECRET&&process.env.CRON_SECRET.length>=32&&process.env.ADMIN_USERNAME);
}
const nonce=(admin:number)=>createHmac('sha256',process.env.CRON_SECRET!).update('troo-studio-schema-install-v1:'+admin+':'+expiresAt).digest('hex');
function tokenValid(value:string|null,admin:number){return !!value&&/^[a-f0-9]{64}$/.test(value)&&timingSafeEqual(Buffer.from(value,'hex'),Buffer.from(nonce(admin),'hex'))}
const unavailable=()=>Error('Studio migration preflight unavailable.');
async function rows(conn:Connection,sql:string,values:unknown[]=[]){
 const [result]=await conn.query<RowDataPacket[]>({sql,timeout:8000},values);
 if(!Array.isArray(result))throw unavailable();return result;
}
async function inspect(conn:Connection):Promise<'missing'|'ready'>{
 const list=await rows(conn,"SELECT TABLE_TYPE AS kind FROM information_schema.TABLES WHERE TABLE_SCHEMA='hero-market' AND TABLE_NAME='troo_studio_bookings'");
 if(list.length===0)return 'missing';
 if(list.length!==1||list[0].kind!=='BASE TABLE')throw unavailable();
 const fields=await rows(conn,"SELECT COLUMN_NAME AS name,DATA_TYPE AS kind,IS_NULLABLE AS nullable,CHARACTER_MAXIMUM_LENGTH AS length,COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='hero-market' AND TABLE_NAME='troo_studio_bookings' ORDER BY ORDINAL_POSITION");
 const expected=[['id','char',36],['studio','varchar',16],['start_ms','bigint',null],['user_id','bigint',null],['day_utc','int',null],['brief_json','json',null],['created_at','timestamp',null]] as const;
 if(fields.length!==expected.length||expected.some(([name,kind,length],i)=>fields[i].name!==name||fields[i].kind!==kind||fields[i].nullable!=='NO'||(length!==null&&Number(fields[i].length)!==length)))throw unavailable();
 if(!/^current_timestamp(?:\(\))?$/i.test(String(fields[6].defaultValue)))throw unavailable();
 const indexes=await rows(conn,"SELECT INDEX_NAME AS name,NON_UNIQUE AS nonUnique,SEQ_IN_INDEX AS seq,COLUMN_NAME AS columnName,SUB_PART AS subPart FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='hero-market' AND TABLE_NAME='troo_studio_bookings'");
 const expectedKeys=[['PRIMARY',0,['id']],['studio_time',0,['studio','start_ms']],['member_studio_day',0,['studio','user_id','day_utc']],['owner_time',1,['user_id','start_ms']]] as const;
 if(indexes.length!==8||expectedKeys.some(([name,nonUnique,columns])=>{const list=indexes.filter(r=>r.name===name).sort((a,b)=>Number(a.seq)-Number(b.seq));return list.length!==columns.length||columns.some((col,i)=>list[i].columnName!==col||Number(list[i].nonUnique)!==nonUnique||Number(list[i].seq)!==i+1||list[i].subPart!==null)}))throw unavailable();
 return 'ready';
}
async function withVerifiedTarget<T>(req:NextRequest,admin:number,run:(connection:Connection)=>Promise<T>){
 if(!available(req))throw unavailable();
 const raw=process.env.DATABASE_URL;if(!raw)throw unavailable();
 const url=new URL(raw);
 if(url.protocol!=='mysql:'||url.pathname!=='/hero-market'||!url.username||!url.password||!(/\.tidbcloud\.com$|\.tidb\.io$/i.test(url.hostname)))throw unavailable();
 const conn=await createVerifiedApplicationConnection(raw);
 try{
  const identity=await rows(conn,'SELECT DATABASE() AS db, CURRENT_USER() AS account');
  if(identity.length!==1||identity[0].db!=='hero-market'||typeof identity[0].account!=='string'||!identity[0].account.includes('@'))throw unavailable();
  const tls=await rows(conn,"SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  if(tls.length!==1||tls[0].Variable_name!=='Ssl_cipher'||typeof tls[0].Value!=='string'||!tls[0].Value)throw unavailable();
  const admins=await rows(conn,'SELECT id FROM marketplace_users WHERE id=? AND BINARY username=BINARY ? AND isApproved=1 AND isActive=1 LIMIT 2',[admin,process.env.ADMIN_USERNAME]);
  if(admins.length!==1||Number(admins[0].id)!==admin)throw unavailable();
  const layout=await rows(conn,"SELECT revision FROM green_terrain_layouts WHERE worldId='green-terrain' LIMIT 2");
  if(layout.length!==1||!Number.isSafeInteger(Number(layout[0].revision))||Number(layout[0].revision)<1)throw unavailable();
  req.signal.throwIfAborted();
  if(!available(req)||process.env.DATABASE_URL!==raw)throw unavailable();
  return await run(conn);
 }finally{try{conn.destroy()}catch{/* no credentials or transport errors disclosed */}}
}
export async function GET(req:NextRequest){
 if(!available(req))return reply({error:'Activation window closed.'},410);
 try{
  const admin=await getExecutiveAdminUserId(req);if(admin===null||!Number.isSafeInteger(admin)||admin<=0)return reply({error:'Unauthorized.'},401);
  return await withVerifiedTarget(req,admin,async conn=>{
   const state=await inspect(conn);
   if(state==='ready')return reply({status:'already_ready',databaseVerified:true,layoutVerified:true,schemaVerified:true});
   const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><title>TROO Studio reservations</title></head><body><h1>Activate studio reservations</h1><p>Production database, administrator, encrypted session, and saved town layout verified. Only the missing recording and NFT reservation table will be created. No existing tables or records will be changed.</p><form method="post" action="'+path+'"><input type="hidden" name="authorization" value="'+nonce(admin)+'"><button type="submit">Activate studio reservation table</button></form></body></html>';
   return new NextResponse(html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
  });
 }catch{return reply({error:'Studio activation preflight unavailable.'},503)}
}
export async function POST(req:NextRequest){
 if(!available(req)||req.headers.get('origin')!==origin)return reply({error:'Activation not authorized.'},403);
 try{
  const admin=await getExecutiveAdminUserId(req);if(admin===null||!Number.isSafeInteger(admin)||admin<=0)return reply({error:'Unauthorized.'},401);
  const len=Number(req.headers.get('content-length'));
  if(!Number.isSafeInteger(len)||len<1||len>256||req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded')return reply({error:'Invalid request.'},400);
  const raw=await req.text();if(raw.length>256)return reply({error:'Invalid request.'},400);
  const form=new URLSearchParams(raw);if([...form.keys()].length!==1||!tokenValid(form.get('authorization'),admin))return reply({error:'Invalid authorization.'},403);
  return await withVerifiedTarget(req,admin,async conn=>{
   const prior=await inspect(conn);
   req.signal.throwIfAborted();if(!available(req))throw unavailable();
   if(prior==='missing')await conn.query({sql:CREATE,timeout:15000});
   if(await inspect(conn)!=='ready')throw unavailable();
   return reply({status:prior==='ready'?'already_ready':'installed',databaseVerified:true,layoutVerified:true,schemaVerified:true});
  });
 }catch{return reply({error:'Studio activation requires review.'},503)}
}
