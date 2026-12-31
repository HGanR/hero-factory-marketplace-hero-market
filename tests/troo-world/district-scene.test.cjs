const {test}=require('node:test');const assert=require('node:assert/strict');const ts=require('typescript');const fs=require('node:fs');const THREE=require('three');
function load(path,deps={}){const code=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>deps[k]??require(k));return m.exports;}
const layout=load('src/lib/troo-world/district-layout.ts');const expansion=load('src/lib/troo-world/verse-expansion.ts');const placed=load('src/lib/troo-world/verse-layout.ts',{'./district-layout':layout,'./verse-expansion':expansion});const {createDistrictEnvironment,buildDistrict,localDaylight,applyLocalLighting,DISTRICT_MATERIALS,materialUrl,loadDistrictMaps}=load('src/components/city-v2/district/district-scene.ts',{'../../../lib/troo-world/district-layout':layout,'../../../lib/troo-world/verse-layout':placed});
test('all eight local original texture assets are present and bounded',()=>{assert.equal(DISTRICT_MATERIALS.length,8);let total=0;for(const name of DISTRICT_MATERIALS){const file='public'+materialUrl(name);const data=fs.readFileSync(file);assert.equal(data.readUInt16BE(0),0xffd8);assert.ok(data.length<160000);total+=data.length;}assert.ok(total<800000);});
test('district uses bounded batched geometry, individual leaf surfaces and curved car meshes, and releases resources',()=>{const original=global.document;let canvases=0;const drawn=[];const noop=()=>{};const c={fillRect:noop,clearRect:noop,strokeRect:noop,beginPath:noop,moveTo:noop,lineTo:noop,fill:noop,ellipse:noop,fillText:(value)=>drawn.push(value)};global.document={createElement(tag){assert.equal(tag,'canvas');canvases++;return {width:0,height:0,getContext:()=>c};}};try{
const maps=Object.fromEntries(DISTRICT_MATERIALS.map(name=>{const t=new THREE.Texture({width:512,height:512});t.name=name;return [name,t];}));
const scene=new THREE.Scene();const world=buildDistrict(scene,maps,{"troo-exchange":"SMART TRUST CENTER"});assert.ok(drawn.includes("SMART TRUST CENTER"));assert.ok(!drawn.includes("TROO EXCHANGE"));const meshes=scene.children.filter(o=>o.isMesh);
assert.ok(meshes.length<85,`mesh draws: ${meshes.length}`);let tri=0;
for(const mesh of meshes){const g=mesh.geometry;tri+=(g.index?.count??g.attributes.position.count)/3*(mesh.isInstancedMesh?mesh.count:1);assert.ok(Array.from(g.attributes.position.array).every(Number.isFinite));assert.ok(Array.from(g.attributes.normal.array).every(Number.isFinite));if(mesh.material.map){assert.ok(mesh.material.map.image.width<=512);assert.ok(mesh.material.map.image.height<=1024);}}
for(const name of ['TROO recessed graphite light channels','TROO cyan edge piping','TROO violet floor piping','TROO warm recessed floor lights']){
 const mesh=meshes.find(o=>o.name===name);assert.ok(mesh,name);
 assert.ok(mesh.geometry.attributes.position.count>1000,name);
 if(!name.includes('graphite'))assert.ok(mesh.material.emissiveIntensity>1);
}
assert.ok(!scene.children.some(o=>o.isPointLight||o.isSpotLight));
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
  const first=scene.children.find(sign);assert.ok(first);const initial=first.position.clone();
  const batch=(name,p)=>{const r=placed.placementRect(p),v=scene.getObjectByName(name).geometry.attributes.position,points=[];
   for(let i=0;i<v.count;i++){const x=v.getX(i),y=v.getY(i),z=v.getZ(i);if(x>=r.minX-.75&&x<=r.maxX+.75&&z>=r.minZ-.75&&z<=r.maxZ+.75)points.push({x,y,z});}return points;};
  const name='TROO cyan edge piping',points=batch(name,placed.findPlacement(start,'troo-exchange'));assert.ok(points.length>100);
  before.dispose();
  let edit=placed.updatePlacement(start,'troo-exchange',{x:-157,z:65,rotation:90});
  edit=placed.updatePlacement(edit,'atelier',{enabled:false});
  const after=buildDistrict(scene,makeMaps(),{},false,false,edit);
  const moved=scene.children.find(sign);assert.ok(moved);const expected=placed.transformPoint({x:initial.x,z:initial.z},placed.findPlacement(edit,'troo-exchange'));
  assert.ok(Math.abs(moved.position.x-expected.x)<.001&&Math.abs(moved.position.z-expected.z)<.001);
  assert.ok(!scene.children.some(o=>o.isMesh&&o.material.map?.name==='Sign: THE ATELIER'));
  assert.ok(Math.abs(moved.position.x-a.x)>100);
  const p=placed.findPlacement(edit,'troo-exchange'),actual=batch(name,p);
  assert.equal(actual.length,points.length);
  for(let i=0;i<points.length;i++){const v=points[i],expected=placed.transformPoint(v,p);assert.ok(Math.hypot(actual[i].x-expected.x,actual[i].y-v.y,actual[i].z-expected.z)<.0001);}
  after.dispose();
 }finally{global.document=original;}
});

test('browser local time smoothly controls real scene sunlight, fog and illuminated office glazing',()=>{
 const scene=new THREE.Scene();scene.background=new THREE.Color();scene.fog=new THREE.Fog('white',1,1000);const sun=new THREE.DirectionalLight();sun.name='TROO sun';scene.add(sun);
 const m=new THREE.MeshStandardMaterial({name:'TROO illuminated office glazing',emissive:'#f2bc88',emissiveIntensity:.68});const mesh=new THREE.Mesh(new THREE.BoxGeometry(),m);scene.add(mesh);
 const midnight=new Date(2026,11,31,0),noon=new Date(2026,11,31,12),dawn=new Date(2026,11,31,6,30);
 assert.equal(localDaylight(midnight).phase,'Night');assert.equal(localDaylight(noon).phase,'Day');assert.equal(localDaylight(dawn).phase,'Dawn');
 applyLocalLighting(scene,noon);const day=sun.intensity,dayWindow=m.emissiveIntensity,dayFog=scene.fog.color.clone();
 applyLocalLighting(scene,midnight);assert.ok(sun.intensity<day*.1);assert.ok(m.emissiveIntensity>dayWindow*3);assert.ok(!scene.fog.color.equals(dayFog));
 const nightWindow=m.emissiveIntensity;applyLocalLighting(scene,midnight);assert.equal(m.emissiveIntensity,nightWindow);applyLocalLighting(scene,noon);assert.equal(m.emissiveIntensity,dayWindow);
});
test('all street alignments have stable editable names and validated browser backups',()=>{
 let city=placed.defaultVerseLayout();const streets=placed.streetDefinitions();assert.equal(streets.length,15);assert.equal(new Set(streets.map(s=>s.id)).size,15);assert.equal(placed.streetName(city,streets.find(s=>s.id==='z:0')),'Meridian Boulevard');
 city=placed.updateStreetName(city,'z:0','TROO Meridian');assert.equal(placed.streetName(placed.parseVerseLayout(JSON.stringify(city)),streets.find(s=>s.id==='z:0')),'TROO Meridian');
 assert.throws(()=>placed.updateStreetName(city,'invalid','Foo'),/Street names/);assert.throws(()=>placed.updateStreetName(city,'z:0',''),/Street names/);assert.throws(()=>placed.updateStreetName(city,'z:0','a'.repeat(37)),/Street names/);
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};const saved=placed.saveVerseLayout(storage,'test',city,0);assert.deepEqual(placed.readVerseLayout(storage,'test'),saved);
});

test('night fill, headlight beams and reflective materials are driven by local time with no extra renderer',()=>{
 const scene=new THREE.Scene(),bounce=new THREE.AmbientLight(),hemi=new THREE.HemisphereLight(),lamp=new THREE.SpotLight();
 bounce.name='TROO night bounce';lamp.userData.nightIntensity=950;scene.add(bounce,hemi,lamp);
 const env=createDistrictEnvironment();assert.equal(env.mapping,THREE.EquirectangularReflectionMapping);assert.equal(env.image.width,128);assert.equal(env.image.height,64);assert.ok(new Set(env.image.data).size>40);
 const m=new THREE.MeshStandardMaterial({name:'Headlight',emissive:'white',emissiveIntensity:1});scene.add(new THREE.Mesh(new THREE.BoxGeometry(),m));
 applyLocalLighting(scene,new Date(2026,11,31,0));assert.equal(lamp.intensity,950);assert.ok(bounce.intensity>=.4&&hemi.intensity>=.8&&m.emissiveIntensity>=4&&m.envMapIntensity>0);
 applyLocalLighting(scene,new Date(2026,11,31,12));assert.equal(lamp.intensity,0);assert.equal(bounce.intensity,0);assert.ok(m.emissiveIntensity<1);env.dispose();
});
