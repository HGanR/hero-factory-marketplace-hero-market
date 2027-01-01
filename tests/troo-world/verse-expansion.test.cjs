const {test}=require('node:test');const assert=require('node:assert/strict');const ts=require('typescript');const fs=require('node:fs');
function load(file){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,require);return m.exports;}
const {PARCELS,EXPANSION_BOUNDS,EXPANSION_ROADS,inspectExpansionGlb,SOURCE_TOWN_REVISION,LEGACY_TOWN_ROUTE,POPULATED_ASSETS,POPULATED_BUDGET}=load('src/lib/troo-world/verse-expansion.ts');
const r=p=>({minX:p.x-p.w/2,maxX:p.x+p.w/2,minZ:p.z-p.d/2,maxZ:p.z+p.d/2});
const intersects=(a,b)=>a.minX<b.maxX&&a.maxX>b.minX&&a.minZ<b.maxZ&&a.maxZ>b.minZ;
test('public revision 49 inventory is represented without copying member asset identity',()=>{assert.equal(SOURCE_TOWN_REVISION,49);assert.equal(PARCELS.filter(p=>p.model).length,13);assert.equal(PARCELS.filter(p=>p.kind==='member').length,2);assert.equal(PARCELS.filter(p=>p.kind==='landmark').length,5);assert.ok(PARCELS.filter(p=>p.kind!=='shared').every(p=>!p.model));assert.ok(PARCELS.filter(p=>p.model).every(p=>/^\/models\/(world-assets|green-terrain)\//.test(p.model)&&p.model.endsWith('.glb')));assert.equal(LEGACY_TOWN_ROUTE,'/troo-town');});
test('parcel footprints remain outside Meridian, inside expanded boundaries and free of overlaps',()=>{assert.equal(new Set(PARCELS.map(p=>p.id)).size,PARCELS.length);for(const [i,p] of PARCELS.entries()){const a=r(p);assert.ok(!intersects(a,{minX:-36,maxX:36,minZ:-71,maxZ:71}),p.id);assert.ok(a.minX>=EXPANSION_BOUNDS.minX&&a.maxX<=EXPANSION_BOUNDS.maxX&&a.minZ>=EXPANSION_BOUNDS.minZ&&a.maxZ<=EXPANSION_BOUNDS.maxZ,p.id);for(const other of PARCELS.slice(i+1))assert.ok(!intersects(a,r(other)),p.id+' '+other.id);for(const road of EXPANSION_ROADS)assert.ok(!intersects(a,r(road)),p.id+' road');}});
function glb(json){const bytes=Buffer.from(JSON.stringify(json));const padded=Math.ceil(bytes.length/4)*4;const b=Buffer.alloc(20+padded,32);b.writeUInt32LE(0x46546c67,0);b.writeUInt32LE(2,4);b.writeUInt32LE(b.length,8);b.writeUInt32LE(padded,12);b.writeUInt32LE(0x4e4f534a,16);bytes.copy(b,20);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);}
test('GLB review checks self contained geometry and bounded mesh count before decode',()=>{let spec={nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],accessors:[{count:300}]};assert.deepEqual(inspectExpansionGlb(glb(spec)),{triangles:100,draws:1});assert.throws(()=>inspectExpansionGlb(glb({...spec,images:[{uri:'https://example.com/private.jpg'}]})),/self-contained/);assert.throws(()=>inspectExpansionGlb(glb({...spec,accessors:[{count:630000}]})),/triangle budget/);assert.throws(()=>inspectExpansionGlb(glb({...spec,nodes:[{extensions:{EXT_mesh_gpu_instancing:{}}}]})),/Instanced/);assert.throws(()=>inspectExpansionGlb(glb({...spec,nodes:Array.from({length:351},()=>({mesh:0}))})),/draw calls/);assert.throws(()=>inspectExpansionGlb(new ArrayBuffer(20)),/valid GLB/);});
test('all thirteen original static models fit their planned parcels and aggregate budgets',()=>{
 let bytes=0,triangles=0,draws=0;assert.equal(POPULATED_ASSETS.length,13);
 assert.equal(new Set(POPULATED_ASSETS.map(a=>a.id)).size,13);
 for(const a of POPULATED_ASSETS){
  const p=PARCELS.find(p=>p.id===a.id);assert.ok(p.model&&p.kind==='shared');
  const b=fs.readFileSync('public'+a.url);assert.ok(b.length<=POPULATED_BUDGET.perFileBytes);bytes+=b.length;
  const info=inspectExpansionGlb(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));triangles+=info.triangles;draws+=info.draws;
  const g=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));assert.ok(!g.animations?.length);
  for(const n of g.nodes){assert.ok(!n.translation&&!n.rotation&&!n.scale&&!n.matrix&&!n.children, a.id+' must use baked world coordinates');for(const prim of g.meshes[n.mesh].primitives){
   const {min,max}=g.accessors[prim.attributes.POSITION];assert.ok(min.every(Number.isFinite)&&max.every(Number.isFinite));assert.ok(min[0]>=p.x-p.w/2-1&&max[0]<=p.x+p.w/2+1&&min[2]>=p.z-p.d/2-1&&max[2]<=p.z+p.d/2+1,a.id+' bounds');
  }}
 }
 assert.ok(bytes<=POPULATED_BUDGET.bytes&&triangles<=POPULATED_BUDGET.triangles&&draws<=POPULATED_BUDGET.draws);
 console.log({bytes,triangles,draws});
});
test('combined city is primary, remains gated and renders only after all original assets load',()=>{
 const page=fs.readFileSync('src/app/troo-verse/page.tsx','utf8');assert.match(page,/if\(!verseWorldAvailable\(\)\)redirect\('\/troo-town'\)/);assert.match(page,/canEdit=\{false\}/);assert.doesNotMatch(page,/actor\?\.admin/);assert.match(page,/canDrive=\{canOperate\}/);
 const w=fs.readFileSync('src/components/city-v2/district/DistrictWalkthrough.tsx','utf8');assert.match(w,/buildDistrict\(scene,districtMaps,namesRef.current,false,false,layout\)/);
 assert.ok(w.indexOf('await attachPopulatedExpansion')<w.indexOf('new THREE.WebGLRenderer'));assert.match(w,/useState<CameraMode>\('orbit'\)/);assert.match(w,/Explore populated city in 3D/);assert.match(w,/powerPreference:'low-power'/);assert.match(w,/renderer.setPixelRatio\(1\)/);
 const s=fs.readFileSync('src/components/city-v2/district/expansion-scene.ts','utf8');assert.match(s,/enabled.entries\(\)/);assert.match(s,/scene.add\(group\)/);assert.doesNotMatch(s,/new THREE.WebGLRenderer|getDb|POST|PUT|forceContextLoss/);
});
