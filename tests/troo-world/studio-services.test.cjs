'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript'),THREE=require('three');
const root=path.resolve(__dirname,'../..'),cache=new Map();
function load(name){
 if(cache.has(name))return cache.get(name);
 const source=fs.readFileSync(path.join(root,'src/lib/troo-world',name+'.ts'),'utf8');
 const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
 assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
 const mod={exports:{}};new Function('module','exports','require',out.outputText)(mod,mod.exports,p=>p.startsWith('./')?load(p.slice(2)):require(p));cache.set(name,mod.exports);return mod.exports;
}
const {nftStudioWalker,nftStudioEntry}=load('nft-studio-navigation');
const {fromInteriorLocal,toInteriorLocal}=load('stadium-navigation');
const {deferredEnvelope}=load('studio-startup');
const {parseStudioBooking,recordingAccess,currentStudioSlot,STUDIO_SLOT_MS}=load('studio-bookings');
const {townMeshBounds}=load('town-mesh-bounds');
async function loadNFT(){
 const raw=fs.readFileSync(path.join(root,'public/models/world-assets/NFT_STUDIO_V4.glb'));
 const length=raw.readUInt32LE(12),json=JSON.parse(raw.subarray(20,20+length).toString()),bin=raw.subarray(28+length);
 // Strip only textures from a disposable test copy to load the real mesh geometry without a browser.
 const strip=x=>{if(!x||typeof x!=='object')return;for(const k of Object.keys(x)){if(/Texture$/.test(k))delete x[k];else strip(x[k])}};
 json.materials.forEach(strip);delete json.textures;delete json.images;
 const j=Buffer.from(JSON.stringify(json)),len=Math.ceil(j.length/4)*4,out=Buffer.alloc(28+len+bin.length,32);
 raw.copy(out,0,0,12);out.writeUInt32LE(out.length,8);out.writeUInt32LE(len,12);out.writeUInt32LE(0x4e4f534a,16);j.copy(out,20);out.writeUInt32LE(bin.length,20+len);out.writeUInt32LE(0x004e4942,24+len);bin.copy(out,28+len);
 globalThis.self??=globalThis;globalThis.ProgressEvent??=class ProgressEvent{constructor(type,args){Object.assign(this,{type},args)}};
 const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 return (await new GLTFLoader().parseAsync(out.buffer.slice(out.byteOffset,out.byteOffset+out.length),'')).scene;
}
test('published NFT building enters and walks to reception / both console zones at its saved coordinates',async()=>{
 const scene=await loadNFT(),frame={position:[22,0,-21],scale:1,rotationY:0};
 const rootGroup=new THREE.Group();rootGroup.position.fromArray(frame.position);rootGroup.add(scene);rootGroup.updateMatrixWorld(true);
 const walker=nftStudioWalker(frame,()=>rootGroup);let p=nftStudioEntry(frame).position;
 const ray=new THREE.Raycaster(new THREE.Vector3(p[0],p[1],p[2]),new THREE.Vector3(0,-1,0));
 assert.ok(ray.intersectObject(rootGroup,true).some(h=>Math.abs(h.point.y-.36)<.001));
 const go=(x,z)=>{p=walker.move(p,fromInteriorLocal([x,0,z],frame));const l=toInteriorLocal(p,frame);assert.ok(Math.abs(l[0]-x)<.12&&Math.abs(l[2]-z)<.12,'Could not reach '+x+','+z+' got '+l);assert.ok(Math.abs(l[1]-2.06)<.001)};
 go(0,4.35);go(-6,4.8);go(0,6);go(6,4.8);p=walker.move(p,fromInteriorLocal([30,0,4.8],frame));assert.ok(toInteriorLocal(p,frame)[0]<=10.5);
});
test('a missing NFT model prevents movement and rotated entry respects model frame',()=>{
 const f={position:[-2,4,20],scale:1.4,rotationY:Math.PI/2},p=nftStudioEntry(f).position;
 assert.ok(Math.abs(toInteriorLocal(p,f)[1]-2.06)<.001);assert.deepEqual(nftStudioWalker(f,()=>undefined).move(p,[0,0,0]),p);
});
test('only known distant assets defer; the safe published distant assets have conservative positive dimensions',()=>{
 const cases=[['SMART_TRUST_HQ_V5',[30,0,-65],1],['TROO_ID_STUDIO_V1',[-55,0,25],1.45]];
 for(const [name,position,scale] of cases){const p={glbUrl:'/models/world-assets/'+name+'.glb',position,scale};assert.ok(deferredEnvelope(p).size.every(v=>v>0));assert.equal(deferredEnvelope({...p,position:[0,0,0]}),null)}
 assert.equal(deferredEnvelope({glbUrl:'/models/world-assets/TROO_AI_STUDIOS_V7.glb',position:[30,0,100],scale:1}),null);
 assert.equal(deferredEnvelope({glbUrl:'/api/world-assets/town-property/private',position:[0,0,-168],scale:1}),null);
});
test('static collision cache equals baseline and invalidates changed transforms and positions',()=>{
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(4,5,6));mesh.position.set(3,2,1);mesh.rotation.y=.8;mesh.updateMatrixWorld(true);
 const first=townMeshBounds(mesh);assert.deepEqual(first,new THREE.Box3().setFromObject(mesh));assert.equal(townMeshBounds(mesh),first);
 mesh.position.x+=1;mesh.updateMatrixWorld(true);assert.notEqual(townMeshBounds(mesh),first);assert.deepEqual(townMeshBounds(mesh),new THREE.Box3().setFromObject(mesh));
 const positions=mesh.geometry.getAttribute('position');positions.setX(0,10);positions.needsUpdate=true;mesh.geometry.computeBoundingBox();
 assert.deepEqual(townMeshBounds(mesh),new THREE.Box3().setFromObject(mesh));
});
const now=Date.UTC(2026,11,30,12,5);const slot=new Date(currentStudioSlot(now)+STUDIO_SLOT_MS).toISOString();
const nft={studio:'nft',start:slot,brief:{title:'City artwork',purpose:'Collection',quantity:'12',visualDirection:'Original illustrations',rights:'Original or authorized assets',network:'Undecided',delivery:'Draft preview'}};
test('reservation schema accepts a complete NFT brief and exact future slot',()=>{assert.equal(parseStudioBooking(nft,now).brief.quantity,'12');assert.equal(parseStudioBooking({...nft,studio:'recording'},now).studio,'recording')});
test('reservation schema rejects incomplete, invalid, past, nonaligned, out of range or oversized requests',()=>{
 for(const candidate of [{...nft,studio:'arbitrary'},{...nft,start:new Date(now).toISOString()},{...nft,start:new Date(now+86400000*31).toISOString()},{...nft,start:new Date(now-3600000).toISOString()},{...nft,brief:{...nft.brief,quantity:'0'}},{...nft,brief:{...nft.brief,quantity:'-1'}},{...nft,brief:{...nft.brief,rights:'unknown'}},{...nft,brief:{...nft.brief,purpose:''}},{...nft,brief:{...nft.brief,delivery:'x'.repeat(1001)}},{...nft,brief:{...nft.brief,network:'unknown'}},null,[]])assert.equal(parseStudioBooking(candidate,now),null);
});
test('only owner of reserved recording slot receives access, without disclosing owner identity',()=>{assert.equal(recordingAccess(null,null),'available');assert.equal(recordingAccess(12,12),'reserved-for-you');assert.equal(recordingAccess(12,13),'reserved');assert.equal(recordingAccess(12,null),'reserved')});
test('reservation persistence uses fixed parameterized SQL, unique slots and private admin review',()=>{
 const route=fs.readFileSync(path.join(root,'src/app/api/troo-world/studio-bookings/route.ts'),'utf8'),admin=fs.readFileSync(path.join(root,'src/app/api/admin/troo-world/studio-bookings/route.ts'),'utf8'),migration=fs.readFileSync(path.join(root,'scripts/sql/troo-studio-bookings.sql'),'utf8');
 assert.match(route,/await activeAccount\(id\)/);assert.match(route,/request.headers.get\('origin'\)!==request.nextUrl.origin/);assert.match(route,/INSERT INTO troo_studio_bookings/);assert.match(route,/ER_DUP_ENTRY/);assert.match(migration,/UNIQUE KEY studio_time \(studio,start_ms\)/);assert.match(migration,/UNIQUE KEY member_studio_day/);assert.match(admin,/if\(!await resolveNpcAdminSession\(request\)\)/);assert.doesNotMatch(route,/SELECT[^\n]*brief_json/);
});
function routeHarness(){
 const rows=[],calls=[];let unavailable=false;
 const response={json:(data,opts)=>({data,status:opts.status,headers:opts.headers})};
 const db={execute:async q=>{calls.push(q);if(unavailable)throw Error('private driver details');
  if(q.text.startsWith('INSERT')){const [id,studio,start_ms,user_id,day_utc,brief_json]=q.values;if(rows.some(r=>r.studio===studio&&(r.start_ms===start_ms||r.user_id===user_id&&r.day_utc===day_utc)))throw Object.assign(Error('private SQL'),{code:'ER_DUP_ENTRY'});rows.push({id,studio,start_ms,user_id,day_utc,brief_json});return [[]]}
  if(q.text.includes('WHERE studio=')){const [studio,from,to]=q.values;return [rows.filter(r=>r.studio===studio&&r.start_ms>=from&&r.start_ms<=to)]}
  return [rows];
 }};
 const deps={'next/server':{NextResponse:response},'drizzle-orm':{sql:(s,...values)=>({text:s.join('?'),values})},'@/lib/db':{getDb:async()=>db},'@/lib/product-entitlements/server':{activeAccount:async id=>id===8||id===9?{id}:null},'@/lib/auth':{verifyToken:t=>({userId:Number(t)}),marketplaceUserIdFromJwtPayload:p=>p.userId},'@/lib/admin/require-npc-admin':{resolveNpcAdminSession:async r=>r.cookies.get('admin-token')?.value==='admin'?{username:'admin'}:null},'@/lib/troo-world/studio-bookings':load('studio-bookings')};
 const route=file=>{const out=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function('module','exports','require',out)(m,m.exports,p=>Object.hasOwn(deps,p)?deps[p]:require(p));return m.exports};
 const request=({method='GET',studio='recording',owner,admin,origin='https://town.example',body}={})=>{const url='https://town.example/api/troo-world/studio-bookings?studio='+studio;const req=new Request(url,{method,headers:{origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});req.nextUrl=new URL(url);req.cookies={get:key=>key==='admin-token'&&admin?{value:admin}:key==='auth-token'&&owner?{value:String(owner)}:undefined};return req};
 return {public:route('src/app/api/troo-world/studio-bookings/route.ts'),admin:route('src/app/api/admin/troo-world/studio-bookings/route.ts'),rows,calls,request,fail:()=>{unavailable=true}};
}
test('actual route rejects cross-origin and unapproved reservations before storage; concurrent booking cannot double reserve',async()=>{
 const h=routeHarness(),start=new Date(currentStudioSlot(Date.now())+STUDIO_SLOT_MS).toISOString(),body={studio:'recording',start,brief:{title:'Take',purpose:'Demo'}};
 let res=await h.public.POST(h.request({method:'POST',owner:8,origin:'https://other.example',body}));assert.equal(res.status,403);
 res=await h.public.POST(h.request({method:'POST',owner:7,body}));assert.equal(res.status,403);assert.equal(h.calls.length,0);
 const results=await Promise.all([8,9].map(owner=>h.public.POST(h.request({method:'POST',owner,body}))));
 assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal(h.rows.length,1);
 res=await h.public.GET(h.request({owner:9}));assert.equal(res.status,200);assert.equal('user_id' in res.data.slots[0],false);assert.equal('brief_json' in res.data.slots[0],false);
});
test('actual route hides active reservation owner, revokes public equipment access and fails closed on database error',async()=>{
 const h=routeHarness();h.rows.push({id:'secret',studio:'recording',start_ms:currentStudioSlot(Date.now()),user_id:8,brief_json:'{"title":"private"}'});
 assert.equal((await h.public.GET(h.request({owner:8}))).data.status,'reserved-for-you');
 const other=await h.public.GET(h.request({owner:9}));assert.equal(other.data.status,'reserved');assert.doesNotMatch(JSON.stringify(other.data),/secret|private/);
 assert.equal((await h.admin.GET(h.request())).status,401);
 const admin=await h.admin.GET(h.request({admin:'admin'}));assert.equal(admin.data.bookings[0].brief.title,'private');
 h.fail();const failed=await h.public.GET(h.request());assert.equal(failed.status,503);assert.doesNotMatch(JSON.stringify(failed),/driver details/);
});
test('refined NFT stair geometry reaches all floors with a genuine switchback and restores the original asset',async()=>{
 const scene=await loadNFT(),frame={position:[22,2,-21],scale:1.4,rotationY:Math.PI/3};
 const rootGroup=new THREE.Group();rootGroup.position.fromArray(frame.position);rootGroup.scale.setScalar(frame.scale);rootGroup.rotation.y=frame.rotationY;rootGroup.add(scene);
 const originalFloor=scene.getObjectByName('floor'),originalRail=scene.getObjectByName('trim').geometry;
 const {installNFTStairs,NFT_SECOND,NFT_THIRD}=load('nft-studio-navigation');
 const restore=installNFTStairs(scene);rootGroup.updateMatrixWorld(true);
 assert.equal(originalFloor.visible,false);assert.ok(scene.getObjectByName('NFT_Interior_Stairs'));
 const walker=nftStudioWalker(frame,()=>rootGroup);let p=nftStudioEntry(frame).position;
 const go=(x,z,y)=>{p=walker.move(p,fromInteriorLocal([x,0,z],frame));const l=toInteriorLocal(p,frame);assert.ok(Math.abs(l[0]-x)<.10&&Math.abs(l[2]-z)<.10,`route to ${x},${z}: ${l}`);assert.ok(Math.abs(l[1]-1.7-y)<.03,`expected ${y}: ${l}`)};
 go(8.2,5,.36);go(8.2,.6,.36);
 go(8.2,-8.5,NFT_SECOND);go(6.8,-8.5,NFT_SECOND);go(8.2,-8.5,NFT_SECOND);go(9.7,-8.5,NFT_SECOND);
 go(9.7,1.3,NFT_THIRD);go(6.5,1.3,NFT_THIRD);
 // The third floor is physically present, not merely a changed camera height.
 const ray=new THREE.Raycaster(new THREE.Vector3(...fromInteriorLocal([6.5,NFT_THIRD+1.7,1.3],frame)),new THREE.Vector3(0,-1,0));
 assert.ok(ray.intersectObject(scene.getObjectByName('NFT_Interior_Stairs'),true).some(h=>Math.abs(h.point.y-(frame.position[1]+NFT_THIRD*frame.scale))<.002));
 go(9.7,1.3,NFT_THIRD);go(9.7,-8.5,NFT_SECOND);go(8.2,-8.5,NFT_SECOND);go(8.2,.6,.36);go(8.2,5,.36);
 restore();assert.equal(originalFloor.visible,true);assert.equal(scene.getObjectByName('trim').geometry,originalRail);assert.equal(scene.getObjectByName('NFT_Interior_Stairs'),undefined);
});
