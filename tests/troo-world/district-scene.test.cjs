const {test}=require('node:test');const assert=require('node:assert/strict');const ts=require('typescript');const fs=require('node:fs');const THREE=require('three');
function load(path,deps={}){const code=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>deps[k]??require(k));return m.exports;}
const layout=load('src/lib/troo-world/district-layout.ts');const expansion=load('src/lib/troo-world/verse-expansion.ts');const placed=load('src/lib/troo-world/verse-layout.ts',{'./district-layout':layout,'./verse-expansion':expansion});const {buildDistrict,DISTRICT_MATERIALS,materialUrl,loadDistrictMaps}=load('src/components/city-v2/district/district-scene.ts',{'../../../lib/troo-world/district-layout':layout,'../../../lib/troo-world/verse-layout':placed});
test('all eight local original texture assets are present and bounded',()=>{assert.equal(DISTRICT_MATERIALS.length,8);let total=0;for(const name of DISTRICT_MATERIALS){const file='public'+materialUrl(name);const data=fs.readFileSync(file);assert.equal(data.readUInt16BE(0),0xffd8);assert.ok(data.length<160000);total+=data.length;}assert.ok(total<800000);});
test('district uses bounded batched geometry, individual leaf surfaces and curved car meshes, and releases resources',()=>{const original=global.document;let canvases=0;const drawn=[];const noop=()=>{};const c={fillRect:noop,clearRect:noop,strokeRect:noop,beginPath:noop,moveTo:noop,lineTo:noop,fill:noop,ellipse:noop,fillText:(value)=>drawn.push(value)};global.document={createElement(tag){assert.equal(tag,'canvas');canvases++;return {width:0,height:0,getContext:()=>c};}};try{
const maps=Object.fromEntries(DISTRICT_MATERIALS.map(name=>{const t=new THREE.Texture({width:512,height:512});t.name=name;return [name,t];}));
const scene=new THREE.Scene();const world=buildDistrict(scene,maps,{"troo-exchange":"SMART TRUST CENTER"});assert.ok(drawn.includes("SMART TRUST CENTER"));assert.ok(!drawn.includes("TROO EXCHANGE"));const meshes=scene.children.filter(o=>o.isMesh);
assert.ok(meshes.length<85,`mesh draws: ${meshes.length}`);let tri=0;
for(const mesh of meshes){const g=mesh.geometry;tri+=(g.index?.count??g.attributes.position.count)/3*(mesh.isInstancedMesh?mesh.count:1);assert.ok(Array.from(g.attributes.position.array).every(Number.isFinite));assert.ok(Array.from(g.attributes.normal.array).every(Number.isFinite));if(mesh.material.map){assert.ok(mesh.material.map.image.width<=512);assert.ok(mesh.material.map.image.height<=1024);}}
const leaves=meshes.find(o=>o.name==='Individual foliage surfaces');assert.ok(leaves&&leaves.geometry.attributes.position.count>100000);
const car=meshes.find(o=>o.name==='Pearl blue automobile');assert.ok(car&&car.geometry.attributes.position.count>600);assert.ok(new Set([...car.geometry.attributes.normal.array].map(n=>n.toFixed(2))).size>20);
assert.ok(tri<330000,`triangles: ${tri}`);assert.ok(canvases<20);
let disposals=0;const resources=new Set([...Object.values(maps),...meshes.flatMap(o=>[o.geometry,o.material,o.material.map].filter(Boolean))]);for(const r of resources)r.addEventListener('dispose',()=>disposals++);world.dispose();assert.equal(scene.children.length,0);assert.equal(disposals,resources.size);
console.log(`scene budget: ${meshes.length} mesh draws, ${Math.round(tri)} triangles, ${canvases+8} textures`);
}finally{global.document=original;}});

test('material loader uses only the eight allowlisted local files and rejects incomplete loads',async()=>{const prev=THREE.TextureLoader.prototype.loadAsync;const requests=[],textures=[],disposed=[];try{
THREE.TextureLoader.prototype.loadAsync=async function(url){requests.push(url);const t=new THREE.Texture({width:512,height:512});textures.push(t);t.addEventListener('dispose',()=>disposed.push(url));return t;};
const maps=await loadDistrictMaps();assert.deepEqual(requests,DISTRICT_MATERIALS.map(materialUrl));assert.equal(Object.keys(maps).length,8);Object.values(maps).forEach(t=>t.dispose());assert.equal(disposed.length,8);
requests.length=0;disposed.length=0;THREE.TextureLoader.prototype.loadAsync=async function(url){requests.push(url);if(url.includes('limestone'))throw Error('texture unavailable');const t=new THREE.Texture({width:512,height:512});t.addEventListener('dispose',()=>disposed.push(url));return t;};await assert.rejects(loadDistrictMaps(),/District materials unavailable/);assert.equal(disposed.length,7);
}finally{THREE.TextureLoader.prototype.loadAsync=prev;}});

test('a saved layout transforms actual rendered core building signs and interiors, and removes library returns',()=>{
 const original=global.document,noop=()=>{};
 const c={fillRect:noop,clearRect:noop,strokeRect:noop,beginPath:noop,moveTo:noop,lineTo:noop,fill:noop,ellipse:noop,fillText:noop};
 global.document={createElement(){return {width:0,height:0,getContext:()=>c};}};
 const makeMaps=()=>Object.fromEntries(DISTRICT_MATERIALS.map(n=>[n,new THREE.Texture({width:512,height:512})]));
 try{
  const start=placed.defaultVerseLayout(),a=placed.baseAsset('troo-exchange');
  const scene=new THREE.Scene(),before=buildDistrict(scene,makeMaps(),{},false,false,start);
  const sign=o=>o.isMesh&&o.material.map?.name==='Sign: TROO EXCHANGE';
  const first=scene.children.find(sign);assert.ok(first);const initial=first.position.clone();before.dispose();
  let edit=placed.updatePlacement(start,'troo-exchange',{x:-157,z:65,rotation:90});
  edit=placed.updatePlacement(edit,'atelier',{enabled:false});
  const after=buildDistrict(scene,makeMaps(),{},false,false,edit);
  const moved=scene.children.find(sign);assert.ok(moved);const expected=placed.transformPoint({x:initial.x,z:initial.z},placed.findPlacement(edit,'troo-exchange'));
  assert.ok(Math.abs(moved.position.x-expected.x)<.001&&Math.abs(moved.position.z-expected.z)<.001);
  assert.ok(!scene.children.some(o=>o.isMesh&&o.material.map?.name==='Sign: THE ATELIER'));
  assert.ok(Math.abs(moved.position.x-a.x)>100);after.dispose();
 }finally{global.document=original;}
});
