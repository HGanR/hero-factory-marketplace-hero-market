'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),source=fs.readFileSync(path.join(root,'src/app/api/admin/troo-world/studio-schema-install/route.ts'),'utf8');
const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
assert.equal(out.diagnostics.length,0);
const origin='https://troothhurtz.app',expires=Date.parse('2026-12-30T11:00:00Z');
function harness(o={}){
 const env={VERCEL_ENV:'production',CRON_SECRET:'x'.repeat(64),ADMIN_USERNAME:'owner',DATABASE_URL:'mysql://fixture:fixture@gateway.example.tidbcloud.com:4000/hero-market',...o.env};
 let present=o.present??false;const calls=[];let destroyed=0,connected=0;
 const fields=[['id','char',36],['studio','varchar',16],['start_ms','bigint',null],['user_id','bigint',null],['day_utc','int',null],['brief_json','json',null],['created_at','timestamp',null]].map(([name,kind,length])=>({name,kind,length,nullable:'NO',defaultValue:kind==='timestamp'?'CURRENT_TIMESTAMP':null}));
 const keys=[['PRIMARY',0,['id']],['studio_time',0,['studio','start_ms']],['member_studio_day',0,['studio','user_id','day_utc']],['owner_time',1,['user_id','start_ms']]].flatMap(([name,nonUnique,cols])=>cols.map((columnName,i)=>({name,nonUnique,columnName,seq:i+1,subPart:null})));
 const conn={destroy(){destroyed++},query:async({sql,timeout},params)=>{assert.ok(timeout<=15000);calls.push(sql);
  if(sql.startsWith('SELECT DATABASE'))return [[{db:o.db??'hero-market',account:'fixture@%'}]];
  if(sql.startsWith('SHOW SESSION'))return [[{Variable_name:'Ssl_cipher',Value:o.tls===false?'':'TLS_AES_256_GCM_SHA384'}]];
  if(sql.includes('FROM marketplace_users')){assert.deepEqual(params,[8,'owner']);return [o.adminRow===false?[]:[{id:8}]]}
  if(sql.includes('FROM green_terrain_layouts'))return [[{revision:o.revision??49}]];
  if(sql.includes('information_schema.TABLES'))return [present?[{kind:'BASE TABLE'}]:[]];
  if(sql.includes('information_schema.COLUMNS'))return [o.badColumns?fields.slice(1):fields];
  if(sql.includes('information_schema.STATISTICS'))return [o.badKeys?keys.slice(1):keys];
  if(sql.startsWith('CREATE TABLE')){assert.match(sql,/^CREATE TABLE IF NOT EXISTS `hero-market`\.troo_studio_bookings \(/);present=true;return [{}]}
  throw Error('unexpected SQL');
 }};
 class NextResponse{constructor(html,opts){this.html=html;this.status=200;this.headers=opts.headers}static json(data,opts){return {data,status:opts.status,headers:opts.headers}}}
 const deps={'next/server':{NextResponse},'@/lib/admin/get-executive-admin-user-id':{getExecutiveAdminUserId:async()=>o.admin===false?null:8},'@/lib/db/verified-application-connection':{createVerifiedApplicationConnection:async()=>{connected++;if(o.driverFail)throw Error('secret driver');return conn}}};
 const m={exports:{}};class Clock extends Date{static now(){return o.now??expires-60000}}
 new Function('module','exports','require','process','Date',out.outputText)(m,m.exports,p=>deps[p]??require(p),{env},Clock);
 const nonce=crypto.createHmac('sha256',env.CRON_SECRET).update('troo-studio-schema-install-v1:8:'+expires).digest('hex');
 function req(method='GET',opts={}){const raw=opts.body??'authorization='+nonce;const url=(opts.url??origin)+'/api/admin/troo-world/studio-schema-install';const request=new Request(url,{method,headers:{origin:opts.origin??origin,'content-type':'application/x-www-form-urlencoded','content-length':String(raw.length)},...(method==='POST'?{body:raw}:{})});request.nextUrl=new URL(url);return request}
 return {route:m.exports,req,calls,get destroyed(){return destroyed},get connected(){return connected}};
}
test('approved production preflight proves identity, TLS and layout without writing; authorized POST creates exactly one table',async()=>{const h=harness();const before=await h.route.GET(h.req());assert.equal(before.status,200);assert.match(before.html,/Activate studio reservation table/);assert.ok(!h.calls.some(s=>s.startsWith('CREATE')));const result=await h.route.POST(h.req('POST'));assert.equal(result.data.status,'installed');assert.equal(h.calls.filter(s=>s.startsWith('CREATE')).length,1);assert.equal(h.destroyed,2);assert.equal((await h.route.POST(h.req('POST'))).data.status,'already_ready');assert.equal(h.calls.filter(s=>s.startsWith('CREATE')).length,1)});
for(const [name,options] of [['preview',{env:{VERCEL_ENV:'preview'}}],['closed window',{now:expires}],['validation mode',{env:{SKIPPER_CAMPAIGN_VALIDATION_MODE:'1'}}],['wrong database URL',{env:{DATABASE_URL:'mysql://fixture:fixture@gateway.example.tidbcloud.com:4000/skipper_validation'}}],['non-admin',{admin:false}],['wrong actual DB',{db:'skipper_validation'}],['TLS unavailable',{tls:false}],['admin identity unavailable',{adminRow:false}],['layout missing',{revision:0}],['driver failure',{driverFail:true}],['existing wrong columns',{present:true,badColumns:true}],['existing missing unique keys',{present:true,badKeys:true}]]){
 test(name+' cannot execute migration',async()=>{const h=harness(options),r=await h.route.POST(h.req('POST'));assert.ok(r.status>=400);assert.equal(h.calls.filter(s=>s.startsWith('CREATE')).length,0);assert.doesNotMatch(JSON.stringify(r),/secret driver|fixture@/);if(h.connected&&!options.driverFail)assert.equal(h.destroyed,1)});
}
test('cross-origin, wrong host, wrong authorization, excess fields fail before connection',async()=>{const h=harness();for(const opts of [{origin:'https://evil.example'},{url:'https://evil.example'},{body:'authorization=wrong'},{body:'authorization=wrong&sql=DROP' }])assert.ok((await h.route.POST(h.req('POST',opts))).status>=400);assert.equal(h.connected,0)});
test('fixed DDL matches approved migration exactly except explicit qualification',()=>{const ddl=source.match(/const CREATE=`([\s\S]+?)`;/)[1].replaceAll('\\`','`').replace('`hero-market`.','');const migration=fs.readFileSync(path.join(root,'scripts/sql/troo-studio-bookings.sql'),'utf8').replace(/^--.*\n/gm,'').trim().replace(/;$/,'');assert.equal(ddl,migration)});
