const {test}=require('node:test');const assert=require('node:assert/strict');const ts=require('typescript');const fs=require('node:fs');
function load(file,deps={}){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,k=>deps[k]??require(k));return m.exports;}
const layout=load('src/lib/troo-world/district-layout.ts');const expansion=load('src/lib/troo-world/verse-expansion.ts');const parkingGeometry=load('src/lib/troo-world/troo-pd-parking-geometry.ts');const placed=load('src/lib/troo-world/verse-layout.ts',{'./district-layout':layout,'./verse-expansion':expansion,'./troo-pd-parking-geometry':parkingGeometry});const nav=load('src/lib/troo-world/verse-navigation.ts',{'./district-layout':layout,'./verse-expansion':expansion,'./verse-layout':placed});const v=load('src/lib/troo-world/verse-vehicle.ts',{'./district-layout':layout,'./verse-navigation':nav,'./verse-layout':placed});const {inspectExpansionGlb}=expansion;

const airportTerminalNav=load(
 'src/lib/troo-world/verse-airport-terminal.ts',
 {
  './district-layout':layout,
  './verse-expansion':expansion,
  './verse-layout':placed
 }
);

const airportTerminalShell=load(
 'src/components/city-v2/district/airport-terminal-shell.ts',
 {
  '../../../lib/troo-world/verse-airport-terminal':
    airportTerminalNav
 }
);

test('signed-in visitor near stationary SUV is eligible; guest, distant or moving vehicle is not',()=>{const p=v.vehicleExit(v.DRIVE_START);assert.ok(p);assert.ok(v.canEnterVehicle(p,v.DRIVE_START,true));assert.ok(!v.canEnterVehicle(p,v.DRIVE_START,false));assert.ok(!v.canEnterVehicle({x:8.5,z:50},v.DRIVE_START,true));assert.ok(!v.canEnterVehicle(p,{...v.DRIVE_START,speed:1},true));});
test('whole vehicle footprint stays on road and avoids parked cars and pedestrians while allowing intersections',()=>{assert.ok(v.canDriveAt(v.DRIVE_START));assert.ok(!v.canDriveAt({...v.DRIVE_START,x:6}));assert.ok(v.canDriveAt({...v.DRIVE_START,z:-23}));assert.ok(!v.canDriveAt({...v.DRIVE_START,x:-4.45,z:22}));assert.ok(!v.canDriveAt(v.DRIVE_START,[{x:v.DRIVE_START.x+1.9,z:32}]));assert.ok(!v.canDriveAt({...v.DRIVE_START,x:NaN}));for(const turn of [-1,0,1]){let p=v.DRIVE_START;for(let i=0;i<1000;i++){p=v.stepVehicle(p,1,turn,.06);assert.ok(v.canDriveAt(p));assert.ok(Math.abs(p.speed)<=10);}}});
test('stopping required to exit; relocated car joins walking solids',()=>{assert.equal(v.vehicleExit({...v.DRIVE_START,speed:3}),null);const p=v.vehicleExit(v.DRIVE_START);assert.ok(layout.canStand(p));const moved={...v.DRIVE_START,x:0,z:9};assert.ok(!layout.canStand({x:0,z:9},v.walkingSolidsWithVehicle(moved)));assert.ok(layout.canStand({x:4.45,z:30},v.walkingSolidsWithVehicle(moved)));});
test('supplied full SUV has named functional components and animations; parked LOD is lighter',()=>{const b=fs.readFileSync('public'+v.SUV_ROUTE),l=fs.readFileSync('public'+v.SUV_PARKED_ROUTE);const gi=x=>JSON.parse(x.subarray(20,20+x.readUInt32LE(12)));const g=gi(b),park=gi(l);const names=new Set(g.nodes.map(n=>n.name));for(const name of ['DoorPivot','DoorPivot_RearL','Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR','Steer_FL','Steer_FR','Headlight_L','Headlight_R','BrakeLight_L','BrakeLight_R','ExhaustPoint','ClusterScreen','CenterScreen','DriverSeat'])assert.ok(names.has(name),name);assert.ok(g.animations.some(a=>a.name==='WheelsRoll'));assert.ok(!park.animations?.length);assert.ok(park.materials.some(m=>m.name==='Headlight'));const info=x=>inspectExpansionGlb(x.buffer.slice(x.byteOffset,x.byteOffset+x.byteLength));assert.ok(info(l).triangles<info(b).triangles);assert.ok(info(l).draws<=12);assert.ok(info(b).triangles<=60000);});
test('connected roads admit full footprint across intersections and along outer routes',()=>{
 const p=(x,z,yaw=Math.PI)=>({...v.DRIVE_START,x,z,yaw,speed:0,steer:0});
 for(let z=-97;z<=205;z+=.5)assert.ok(v.canDriveAt(p(0,z)),String(z));
 for(let x=-190;x<=190;x+=.5)assert.ok(v.canDriveAt(p(x,-98,Math.PI/2)),String(x));
 for(const x of [-197,-117,-42,42,117,197])for(let z=-92;z<=220;z+=2)assert.ok(v.canDriveAt(p(x,z)),x+','+z);
 assert.ok(!v.canDriveAt(p(9,-70)));assert.ok(!v.canDriveAt(p(78,-63)));assert.ok(!v.canDriveAt(p(42,226)));
 let car=p(0,-27);
 // Drive a real continuous 90-degree turn into the western intersection.
 for(let i=0;i<600&&car.yaw<Math.PI*1.5;i++)car=v.stepVehicle(car,1,1,.033);
 assert.ok(car.yaw>=Math.PI*1.5-.02,'turn passes original intersection');for(let i=0;i<70;i++)car=v.stepVehicle(car,1,0,.033);assert.ok(car.x<-5,JSON.stringify(car));
});
test('new geometry retains original exact rig pivots, animation targets and symmetric front/rear door structure',()=>{
 function glb(file){const b=fs.readFileSync(file),len=b.readUInt32LE(12);return {g:JSON.parse(b.subarray(20,20+len)),bin:b.subarray(28+len)};}
 const a=glb('public/troo-verse/vehicles/luxury-suv.glb'),b=glb('public'+v.SUV_ROUTE);
 for(const key of ['DoorPivot','DoorPivot_RearL','DoorR1','DoorR2','Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR','Steer_FL','Steer_FR']){
  const x=a.g.nodes.find(n=>n.name===key),y=b.g.nodes.find(n=>n.name===key);assert.ok(x&&y,key);assert.deepEqual(y.translation,x.translation);assert.deepEqual(y.rotation,x.rotation);assert.deepEqual(y.scale,x.scale);
 }
 assert.deepEqual(b.g.animations.map(x=>x.channels.map(c=>c.target)),a.g.animations.map(x=>x.channels.map(c=>c.target)));
 for(const acc of b.g.accessors){if(acc.min)assert.ok(Array.isArray(acc.min)&&acc.min.every(Number.isFinite));if(acc.max)assert.ok(Array.isArray(acc.max)&&acc.max.every(Number.isFinite));}
 const bounds=b.g.accessors.filter(a=>a.type==='VEC3'&&a.min&&a.max);assert.ok(bounds.length>10);
 const parents=new Map(b.g.nodes.flatMap((n,i)=>(n.children??[]).map(c=>[c,i])));
 function vertices(name,mirror){const i=b.g.nodes.findIndex(n=>n.name===name),n=b.g.nodes[i],t=[0,0,0];for(let j=i;j!==undefined;j=parents.get(j))for(let k=0;k<3;k++)t[k]+=b.g.nodes[j].translation?.[k]??0;
 return b.g.meshes[n.mesh].primitives.flatMap(p=>{const a=b.g.accessors[p.attributes.POSITION],v=b.g.bufferViews[a.bufferView],off=(v.byteOffset??0)+(a.byteOffset??0);return Array.from({length:a.count},(_,i)=>[0,1,2].map(k=>Math.round((b.bin.readFloatLE(off+12*i+4*k)+t[k])*(k===0?mirror:1)*10000)).join(','));}).sort();}
 assert.deepEqual(vertices('DoorPanel',1),vertices('DoorR1',-1));assert.deepEqual(vertices('RearDoorPanel',1),vertices('DoorR2',-1));
});
test('every placed expansion building has reachable exterior arrival and a protected model envelope',()=>{
 for(const item of expansion.POPULATED_ASSETS){const parcel=expansion.PARCELS.find(p=>p.id===item.id),bounds=nav.EXPANSION_MODEL_BOUNDS[item.id];assert.ok(bounds,item.id);const dest=nav.parcelArrival(parcel);assert.ok(dest,item.id);assert.ok(nav.canWalkVerse(dest));assert.ok(!nav.canWalkVerse(item.id==='airport'?{x:0,z:-135}:{x:(bounds.minX+bounds.maxX)/2,z:(bounds.minZ+bounds.maxZ)/2}),item.id);}
 let p={x:0,z:-35};const solids=v.walkingSolidsWithVehicle(v.DRIVE_START);
 for(let i=0;i<100;i++)p=nav.moveVerseWalker(p,1,0,solids);assert.ok(p.x>95,'walk beyond former district boundary');
 // At x42 the eastern avenue provides continuous walking access to Smart Trust's street.
 for(let z=-98;z<=220;z+=1)assert.ok(nav.canWalkVerse({x:42,z},solids));
 const outward=nav.moveVerseWalker({x:204,z:220},2,0,solids);assert.ok(outward.x<205);
});

test('drive from the former northern dead end to the airport frontage and turn west continuously',()=>{
 let car={...v.DRIVE_START,x:0,z:-73,yaw:Math.PI,speed:0};
 // Real control integration, not just testing isolated valid coordinates.
 for(let i=0;i<250&&car.z>-108.5;i++)car=v.stepVehicle(car,1,0,.033);
 assert.ok(car.z<=-108.5,'drive across former road edge at -98: '+car.z);
 for(let i=0;i<300&&car.yaw<Math.PI*1.5;i++)car=v.stepVehicle(car,1,1,.033);
 assert.ok(car.yaw>=Math.PI*1.5-.03,'turn onto airport frontage: '+JSON.stringify(car));
 assert.ok(car.z<-110,'airport turn reached: '+JSON.stringify(car));
 for(let i=0;i<120;i++)car=v.stepVehicle(car,1,0,.033);
 assert.ok(car.x<-20,'drive along terminal frontage');
 assert.ok(v.canDriveAt(car));
 assert.ok(v.vehicleExit({...car,speed:0}));
 assert.ok(!v.canDriveAt({...car,x:0,z:-128,yaw:Math.PI}),'airport terminal remains protected');
});

test('continuous walking from the original spawn to airport terminal, not a teleport',()=>{
 const city=placed.defaultVerseLayout(),solids=v.walkingSolidsWithVehicle(v.DRIVE_START,city);
 let p={x:layout.SPAWN.x,z:layout.SPAWN.z};
 for(let i=0;i<17;i++)p=nav.moveVerseWalker(p,-.5,0,solids);
 assert.ok(Math.abs(p.x)<.001);
 for(let i=0;i<323;i++)p=nav.moveVerseWalker(p,0,-.5,solids);
 assert.ok(p.z<-124.3&&p.z>-126,JSON.stringify(p));
 const arrival=nav.assetArrival('airport',city,solids);assert.ok(arrival&&arrival.z<-123&&arrival.z>-126);
 assert.ok(nav.canWalkVerse(arrival,solids));
 assert.ok(!nav.canWalkVerse({x:0,z:-140},solids));
});

test('all placed buildings have walkable arrival points in saved layout',()=>{
 const city=placed.defaultVerseLayout(),solids=v.walkingSolidsWithVehicle(v.DRIVE_START,city);
 for(const a of placed.VERSE_ASSETS.filter(a=>placed.findPlacement(city,a.id).enabled))assert.ok(nav.assetArrival(a.id,city,solids),a.id);
});

test('moving and rotating a building updates the actual scene transform, collision bounds and destination',()=>{
 let city=placed.defaultVerseLayout();
 const moved=placed.updatePlacement(city,'smart-trust',{x:157,z:65,rotation:90});
 const p=placed.findPlacement(moved,'smart-trust'),b=placed.placementRect(p);
 assert.ok(b.minX>130&&b.maxX<181&&b.minZ>40&&b.maxZ<90);
 const solids=v.walkingSolidsWithVehicle(v.DRIVE_START,moved);
 assert.ok(nav.canWalkVerse({x:78,z:-63},solids),'old building footprint freed');
 assert.ok(!nav.canWalkVerse({x:157,z:65},solids),'new building footprint protected');
 const a=nav.assetArrival('smart-trust',moved,solids);assert.ok(a&&a.x>140&&a.z<95&&a.z>35);
 assert.throws(()=>placed.updatePlacement(city,'smart-trust',{x:0,z:-60}),/block a street/);
 assert.throws(()=>placed.updatePlacement(city,'smart-trust',{x:-78,z:-63}),/overlaps/);
 assert.throws(()=>placed.updatePlacement(city,'smart-trust',{x:10000}),/outside/);
 city=placed.updatePlacement(city,'smart-trust',{enabled:false});assert.ok(nav.canWalkVerse({x:78,z:-63},v.walkingSolidsWithVehicle(v.DRIVE_START,city)));assert.equal(nav.assetArrival('smart-trust',city,nav.verseSolids(city)),null);
 assert.equal(placed.updatePlacement(city,'smart-trust',{enabled:true}).placements.length,26);
});

test('layout saves and reloads in the isolated account key, rejects revision conflicts and tampered data',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
 const key=placed.layoutKey(100),other=placed.layoutKey(101);
 const edit=placed.updatePlacement(placed.readVerseLayout(storage,key),'center',{x:-157,z:65});
 const result=placed.saveVerseLayout(storage,key,edit,0);
 assert.equal(result.revision,1);assert.deepEqual(placed.readVerseLayout(storage,key),result);
 assert.equal(placed.readVerseLayout(storage,other).revision,0);
 assert.throws(()=>placed.saveVerseLayout(storage,key,edit,0),/another tab/);
 assert.throws(()=>placed.validateVerseLayout({...result,placements:result.placements.map((p,i)=>i===0?{...p,rotation:45}:p)}),/Invalid building placement/);
 assert.deepEqual(placed.parseVerseLayout(JSON.stringify(result)),result);
 assert.equal(data.size,1);
});

test('prepared Smart Trust GLB geometry stays intact when a saved transform moves it',async()=>{
 const THREE=require('three');const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const sceneModule=load('src/components/city-v2/district/district-scene.ts',{'../../../lib/troo-world/district-layout':layout,'../../../lib/troo-world/verse-layout':placed});
 const a=expansion.POPULATED_ASSETS.find(a=>a.id==='smart-trust'),b=fs.readFileSync('public'+a.url);
 const model=(await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')).scene;
 const before=new THREE.Box3().setFromObject(model);
 const city=placed.updatePlacement(placed.defaultVerseLayout(),'smart-trust',{x:157,z:65,rotation:90}),p=placed.findPlacement(city,'smart-trust');
 model.applyMatrix4(sceneModule.placementMatrix(p));
 const after=new THREE.Box3().setFromObject(model),expected=placed.placementRect(p);
 for(const [actual,want] of [[after.min.x,expected.minX],[after.max.x,expected.maxX],[after.min.z,expected.minZ],[after.max.z,expected.maxZ]])assert.ok(Math.abs(actual-want)<.03,actual+' != '+want);
 assert.ok(Math.abs(after.max.y-before.max.y)<.0001);
 assert.ok(Math.abs(after.max.x-after.min.x-(before.max.z-before.min.z))<.001);
});

test('actual expansion renderer uses saved placements and the same asphalt and paving textures as Meridian',async()=>{
 const THREE=require('three'),sceneDep=load('src/components/city-v2/district/district-scene.ts',{'../../../lib/troo-world/district-layout':layout,'../../../lib/troo-world/verse-layout':placed});
 const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const stadiumNav=load('src/lib/troo-world/stadium-navigation.ts'),seatLayout=load('src/lib/troo-world/stadium-seat-layout.ts',{'./stadium-navigation':stadiumNav}),rounded=await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
 const renovation=load('src/lib/troo-world/stadium-renovation.ts',{'./stadium-navigation':stadiumNav,'./stadium-seat-layout':seatLayout,'three/examples/jsm/geometries/RoundedBoxGeometry.js':rounded}),signage=load('src/lib/troo-world/stadium-signage.ts');
 const {attachPopulatedExpansion,enhanceBuildingLighting,addStreetFurniture}=load('src/components/city-v2/district/expansion-scene.ts',{'./airport-terminal-shell':airportTerminalShell,'../../../lib/troo-world/verse-expansion':expansion,'../../../lib/troo-world/verse-layout':placed,'./district-scene':sceneDep,'../../../lib/troo-world/verse-navigation':nav,'three/examples/jsm/loaders/GLTFLoader.js':{GLTFLoader},'../../../lib/troo-world/stadium-renovation':renovation,'../../../lib/troo-world/stadium-signage':signage});
 const city=placed.updatePlacement(placed.defaultVerseLayout(),'smart-trust',{x:157,z:65,rotation:90});
 const draft=placed.updateStreetName(placed.validateVerseLayout({...city,placements:city.placements.map(p=>placed.baseAsset(p.id).kind==='model'&&!['smart-trust','airport'].includes(p.id)?{...p,enabled:false}:p)}),'z:0','TROO Meridian Boulevard');
 const originalFetch=global.fetch,originalDocument=global.document,requested=[],drawn=[];
 global.document={createElement(){return {width:0,height:0,getContext(){return new Proxy({}, {get:(target,key)=>key==='fillText'?(value)=>drawn.push(value):target[key]??(()=>{})});}};}};
 global.fetch=async url=>{requested.push(url);return new Response(fs.readFileSync('public'+url));};
 const maps=Object.fromEntries(sceneDep.DISTRICT_MATERIALS.map(n=>[n,new THREE.Texture({width:512,height:512})]));
 try{
  const scene=new THREE.Scene();const session=await attachPopulatedExpansion(scene,new AbortController().signal,()=>{},maps,draft);
  assert.deepEqual(requested,expansion.POPULATED_ASSETS.filter(a=>['smart-trust','airport'].includes(a.id)).map(a=>a.url));
  const root=scene.getObjectByName('TROO-VERSE original asset expansion');
  assert.ok(root.children.some(o=>o.isMesh&&o.material.map===maps.asphalt));
  assert.ok(root.children.some(o=>o.isMesh&&o.material.map===maps.paving));
  for(const name of ['Airport terminal facade sign','Control tower direction sign','Airport control tower identification','Terminal drop-off sign','Helipad drop-off sign']){
   const sign=scene.getObjectByName(name);assert.ok(sign&&sign.material.map?.isCanvasTexture,name);assert.equal(sign.material.toneMapped,false);
  }
  for(const title of ['TROO AIRPORT','PASSENGER TERMINAL','CONTROL TOWER','TERMINAL DROP-OFF','HELICOPTER HELIPAD'])assert.ok(drawn.includes(title),title);
  const sign=scene.getObjectByName('Helipad drop-off sign');assert.ok(Math.abs(sign.position.z-expansion.AIRPORT_DROPOFFS.helipad.stop.z)>10);assert.ok(sign.position.y-sign.geometry.parameters.height/2>3);
  for(const name of ['Terminal glazed passenger facade','Terminal canopy lights','Runway blue edge lights','Airliner individual cabin windows','Aircraft port nav lights','Aircraft starboard nav lights','Control tower obstruction beacon','Helipad operations pavilion','Helipad perimeter lamps'])assert.ok(scene.getObjectByName(name),name);
  const windows=scene.getObjectByName('Airliner individual cabin windows');assert.equal(windows.count,36);const fuselage=scene.getObjectByName('Original airliner refined fuselage');assert.ok(fuselage.geometry.getAttribute('position').count>4000);
  assert.equal(scene.getObjectByName('Airliner cockpit glazing').count,4);assert.equal(scene.getObjectByName('Airliner passenger door seals').count,4);
  const airport=root.children.find(o=>o.userData.verseAssetId==='airport');assert.ok(airport);

  const terminalShell=airport.getObjectByName(
    'TROO Airport walkable terminal shell'
  );

  assert.ok(terminalShell);

  scene.updateMatrixWorld(true);

  let clearanceRays=0;

  for(let x=-1.5;x<=1.5;x+=.25){
    for(const y of [.35,.8,1.2,1.7,2.1,2.7]){

      const ray=new THREE.Raycaster(
        new THREE.Vector3(x,y,-124.8),
        new THREE.Vector3(0,0,-1),
        .001,5
      );

      const hits=ray.intersectObject(airport,true);

      assert.equal(
        hits.length,0,
        JSON.stringify({
          x,y,
          obstruction:hits[0]?.object.name
        })
      );

      clearanceRays++;
    }
  }

  assert.equal(clearanceRays,78);

  console.log(
    'PASS: 78 doorway clearance rays through full airport renderer.'
  );

  let eastTriangles=0;airport.traverse(o=>{if(!o.isMesh||!/^plane_|^strut$|^tire$/.test(o.material.name))return;const p=o.geometry.getAttribute('position'),i=o.geometry.index;for(let j=0;j<i.count;j+=3){const x=(p.getX(i.getX(j))+p.getX(i.getX(j+1))+p.getX(i.getX(j+2)))/3;assert.ok(x>85||o.material.name==='tire'&&x>10,'no gate aircraft triangle');eastTriangles++;}});assert.ok(eastTriangles>500);
  for(const name of ['Control tower panoramic observation windows','Tower side observation windows','Tower structural shaft collars','Operations recessed entry portal','Operations double glass doors','Operations canopy warm light','Terminal structural exterior columns','TROO expansion street lamp poles','TROO street light pools'])assert.ok(scene.getObjectByName(name),name);
  for(const s of placed.streetDefinitions())assert.ok(scene.getObjectByName('Street sign · '+placed.streetName(draft,s)),s.id);
  const full=new THREE.Group();const updateLights=addStreetFurniture(full,placed.defaultVerseLayout());for(const s of placed.streetDefinitions())assert.ok(full.getObjectByName('Street sign · '+s.name),s.id);
  assert.ok(full.children.length<=24);const localLights=full.children.filter(o=>o.isPointLight);assert.equal(localLights.length,0);const poolMesh=full.getObjectByName('TROO street light pools'),before=Array.from(poolMesh.instanceMatrix.array);for(let i=0;i<100;i++){assert.equal(updateLights(i*4,100-i*3,i%2===0),false);}assert.deepEqual(Array.from(poolMesh.instanceMatrix.array),before);assert.ok(full.getObjectByName('TROO expansion street lamp poles').count>35);
  full.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.map?.dispose();o.material.dispose();}});
  const water=scene.getObjectByName('TROO Atlantic animated waterfront');assert.ok(water?.material.isShaderMaterial);assert.ok(water.geometry.getAttribute('position').count>10000);session.updateCoast(.2,new THREE.Color('#123456'),15);assert.equal(water.material.uniforms.waveTime.value,15);assert.equal(water.material.uniforms.day.value,.2);assert.ok(water.material.uniforms.skyColor.value.equals(new THREE.Color('#123456')));assert.ok(scene.getObjectByName('Future district construction closure'));assert.equal(v.canDriveAt({...v.DRIVE_START,x:260,z:98,yaw:Math.PI/2}),false);
  const pool=scene.getObjectByName('TROO street light pools');sceneDep.applyLocalLighting(scene,new Date(2026,11,31,23,0));assert.ok(pool.visible&&pool.material.opacity>.5);
  sceneDep.applyLocalLighting(scene,new Date(2026,11,31,12,0));assert.ok(!pool.visible&&pool.material.opacity===0);

  assert.equal(scene.getObjectByName('Terminal canopy lights').material.toneMapped,false);

  for(const name of ['Terminal recessed light channels','Terminal cyan fascia piping','Operations pavilion violet roof-edge piping'])assert.ok(scene.getObjectByName(name),name);
  const smart=root.children.find(o=>o.isGroup&&new THREE.Box3().setFromObject(o).min.x>100);
  assert.ok(smart);
  const mats=[];smart.traverse(o=>{if(o.isMesh)mats.push(...(Array.isArray(o.material)?o.material:[o.material]));});
  assert.ok(mats.some(m=>m.name==='neon'&&m.emissiveIntensity<=1.05&&m.emissiveIntensity>0));
  assert.ok(mats.some(m=>m.name==='warm'&&m.emissiveIntensity<=1.05&&m.emissiveIntensity>0));
  // Across all actual source GLBs, validate the name policy against authored material metadata.
  for(const asset of expansion.POPULATED_ASSETS.filter(a=>!['airport','forest'].includes(a.id))){
   const file=fs.readFileSync('public'+asset.url),g=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)));
   const group=new THREE.Group(),records=g.materials.map(m=>{const mat=new THREE.MeshStandardMaterial({name:m.name,emissive:new THREE.Color(...(m.emissiveFactor??[0,0,0])),emissiveIntensity:m.extensions?.KHR_materials_emissive_strength?.emissiveStrength??1});const mesh=new THREE.Mesh(new THREE.BoxGeometry(),mat);group.add(mesh);return {mat,mesh,old:mat.emissiveIntensity,color:mat.emissive.clone(),geometry:mesh.geometry};});
   enhanceBuildingLighting(group);
   assert.ok(records.some(r=>r.mat.emissiveIntensity>0&&r.color.getHex()!==0),asset.id);
   for(const r of records){if(!r.mat.userData.trooArchitecturalGlazing)assert.ok(r.mat.emissive.equals(r.color));else assert.match(r.mat.name,/glass|glazing/i);assert.equal(r.mesh.geometry,r.geometry);if(!r.mat.userData.trooArchitecturalGlazing){assert.ok(r.mat.emissiveIntensity<=r.old);if(r.color.getHex()===0)assert.equal(r.mat.emissiveIntensity,r.old);else assert.ok(r.mat.emissiveIntensity<=1.05);}r.mat.dispose();r.geometry.dispose();}
  }
  const b=new THREE.Box3().setFromObject(smart),r=placed.placementRect(placed.findPlacement(draft,'smart-trust'));
  assert.ok(Math.abs(b.min.x-r.minX)<.03&&Math.abs(b.max.z-r.maxZ)<.03);
  session.dispose();assert.equal(scene.children.length,0);
 }finally{global.fetch=originalFetch;global.document=originalDocument;}
});

test('legacy saved layouts retain existing placements and gain the three landmarks',()=>{
 const full=placed.defaultVerseLayout(),legacy={...full,revision:7,placements:full.placements.filter(p=>!placed.LANDMARK_IDS.includes(p.id)&&!placed.MEMBER_SLOTS.includes(p.id)),streetNames:{'z:0':'Saved boulevard'}};
 const upgraded=placed.validateVerseLayout(legacy);assert.equal(upgraded.revision,7);assert.equal(upgraded.streetNames['z:0'],'Saved boulevard');
 for(const p of legacy.placements)assert.deepEqual(placed.findPlacement(upgraded,p.id),p);
 for(const id of placed.LANDMARK_IDS){assert.ok(placed.findPlacement(upgraded,id).enabled);assert.ok(nav.assetArrival(id,upgraded,nav.verseSolids(upgraded)));}
});
test('landmark exterior geometry fits each placed envelope and stadium uses the original exterior shell',async()=>{
 const THREE=require('three'),sceneDep=load('src/components/city-v2/district/district-scene.ts',{'../../../lib/troo-world/district-layout':layout,'../../../lib/troo-world/verse-layout':placed});
 const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const stadiumNav=load('src/lib/troo-world/stadium-navigation.ts'),seatLayout=load('src/lib/troo-world/stadium-seat-layout.ts',{'./stadium-navigation':stadiumNav}),rounded=await import('three/examples/jsm/geometries/RoundedBoxGeometry.js');
 const renovation=load('src/lib/troo-world/stadium-renovation.ts',{'./stadium-navigation':stadiumNav,'./stadium-seat-layout':seatLayout,'three/examples/jsm/geometries/RoundedBoxGeometry.js':rounded}),signage=load('src/lib/troo-world/stadium-signage.ts');
 const {landmarkExterior}=load('src/components/city-v2/district/expansion-scene.ts',{'./airport-terminal-shell':airportTerminalShell,'../../../lib/troo-world/verse-expansion':expansion,'../../../lib/troo-world/verse-layout':placed,'./district-scene':sceneDep,'../../../lib/troo-world/verse-navigation':nav,'three/examples/jsm/loaders/GLTFLoader.js':{GLTFLoader},'../../../lib/troo-world/stadium-renovation':renovation,'../../../lib/troo-world/stadium-signage':signage});
 const original=global.fetch;global.fetch=async url=>new Response(fs.readFileSync('public'+url));
 try{for(const id of placed.LANDMARK_IDS){const model=await landmarkExterior(id,new AbortController().signal),b=new THREE.Box3().setFromObject(model),r=placed.placementRect(placed.findPlacement(placed.defaultVerseLayout(),id));console.log(id,b.min.toArray(),b.max.toArray(),r);
 assert.ok(b.min.x>=r.minX-.01&&b.max.x<=r.maxX+.01&&b.min.z>=r.minZ-.01&&b.max.z<=r.maxZ+.01,id);
 if(id==='troothhurtz'){assert.ok(model.getObjectByName('Original LLC glazing'));assert.ok(model.getObjectByName('Original LLC shell'));}
 if(id==='stadium'){assert.ok(model.getObjectByName('Bowl_Wall'));assert.ok(model.getObjectByName('Venue_Seat_Cushions'));assert.ok(model.getObjectByName('Venue_Clear_Stairs'));assert.ok(model.getObjectByName('Stadium exterior ticker'));assert.ok(model.getObjectByName('Stadium_Seating_Canopy'));assert.ok(model.getObjectByName('Venue_Roof_Outer_Neon'));assert.ok(model.getObjectByName('Door_Header'));assert.ok(!model.getObjectByName('SPAWN_AUDIENCE_001'));}
 }}finally{global.fetch=original;}
});

test('manual boost is bounded, requires forward straight input, and preserves road collision checks',()=>{let p=v.DRIVE_START;let max=0;for(let i=0;i<200;i++){p=v.stepVehicle(p,1,0,.05,[],[],true);assert.ok(v.canDriveAt(p));max=Math.max(max,p.speed);}assert.ok(max>10);assert.ok(max<=v.MAX_BOOST_SPEED);const obstacle={minX:p.x-3,maxX:p.x+3,minZ:p.z-5,maxZ:p.z+5};assert.equal(v.stepVehicle(p,1,0,.05,[],[obstacle],true).speed,0);});
