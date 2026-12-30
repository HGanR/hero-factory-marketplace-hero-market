const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),path=require('node:path');
const cache=new Map();
function load(f){f=path.resolve(f);if(cache.has(f))return cache.get(f);const m={exports:{}};cache.set(f,m.exports);new Function('module','exports','require',ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,k=>k.startsWith('.')?load(path.join(path.dirname(f),k+'.ts')):require(k));cache.set(f,m.exports);return m.exports;}
const p='src/lib/troo-world/',layout=load(p+'verse-layout.ts'),nav=load(p+'verse-navigation.ts'),vehicle=load(p+'verse-vehicle.ts'),gps=load(p+'verse-gps.ts'),flight=load(p+'verse-helicopter.ts'),exp=load(p+'verse-expansion.ts'),district=load(p+'district-layout.ts');
const city=layout.defaultVerseLayout();
const place=(s,t)=>s.axis==='x'?{x:t,z:s.fixed,yaw:Math.PI/2}:{x:s.fixed,z:t,yaw:0};
test('all fifteen merged streets are continuously drivable from end to end with real vehicle integration',()=>{
 const axes=gps.streetAxes();assert.equal(axes.length,15);
 for(const s of axes){const start=s.min+3.2,end=s.max-3.2;let car={...place(s,start),speed:0,steer:0};assert.ok(vehicle.canDriveAt(car),JSON.stringify(s));
  for(let i=0;i<2000&&(s.axis==='x'?car.x:car.z)<end-.5;i++){car=vehicle.stepVehicle(car,1,0,.05);assert.ok(vehicle.canDriveAt(car));}
  assert.ok((s.axis==='x'?car.x:car.z)>=end-.6,JSON.stringify({s,car}));}
});
test('all intersections accept full footprint in both directions, and all default placed building arrivals are connected to roads',()=>{
 const axes=gps.streetAxes();for(const x of axes.filter(s=>s.axis==='x'))for(const z of axes.filter(s=>s.axis==='z'))if(z.fixed>=x.min&&z.fixed<=x.max&&x.fixed>=z.min&&x.fixed<=z.max){for(const yaw of [0,Math.PI/2,Math.PI,3*Math.PI/2])assert.ok(vehicle.canDriveAt({x:z.fixed,z:x.fixed,yaw,speed:0,steer:0}),JSON.stringify({x,z,yaw}));}
 const solids=nav.verseSolids(city);for(const a of layout.VERSE_ASSETS){const route=gps.routeToBuilding(vehicle.DRIVE_START,a.id,city);assert.ok(route,a.id);assert.ok(nav.canWalkVerse(route.arrival,solids),a.id);assert.ok(vehicle.vehicleExit({...route.stop,yaw:0,speed:0,steer:0},city),a.id);assert.ok(nav.buildingWalkway(a.id,city),a.id);}
});
test('GPS returns left and right instructions, reroutes after a changed position, uses edited name and moved building, rejects disabled destinations',()=>{
 const a=gps.routeToBuilding(vehicle.DRIVE_START,'center',city),b=gps.routeToBuilding(vehicle.DRIVE_START,'smart-trust',city);
 assert.match(a.instruction,/turn left/);assert.match(b.instruction,/turn right/);
 const after=gps.routeToBuilding({...vehicle.DRIVE_START,x:42,z:-45,yaw:Math.PI},'smart-trust',city);assert.ok(after.distance<b.distance);assert.match(after.instruction,/Continue/);
 const moved=layout.updatePlacement(city,'smart-trust',{x:157,z:65,rotation:90});const route=gps.routeToBuilding(vehicle.DRIVE_START,'smart-trust',moved,'CUSTOM HQ');assert.ok(route&&route.stop.x>100&&route.name==='CUSTOM HQ');
 assert.equal(gps.routeToBuilding(vehicle.DRIVE_START,'smart-trust',layout.updatePlacement(city,'smart-trust',{enabled:false})),null);
});
test('helicopter supplied GLB is under budget and has real door, rotor pivots and animation clips',async()=>{
 const THREE=require('three'),{GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js'),b=fs.readFileSync('public'+flight.HELICOPTER_ROUTE),info=exp.inspectExpansionGlb(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));assert.ok(b.length<750000&&info.triangles<35000&&info.draws<=75);
 const gltf=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'');assert.ok(gltf.animations.some(c=>c.name==='DoorOpen'));assert.ok(gltf.animations.some(c=>c.name==='RotorSpin'));const box=new THREE.Box3().setFromObject(gltf.scene);assert.ok(box.getSize(new THREE.Vector3()).length()<16);
 const scene=new THREE.Scene(),orig=global.fetch;global.fetch=async()=>new Response(b);
 try{
  const code=ts.transpileModule(fs.readFileSync('src/components/city-v2/district/helicopter-scene.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>k.includes('GLTFLoader')?{GLTFLoader}:k.includes('verse-expansion')?exp:k.includes('verse-helicopter')?flight:require(k));
  const rig=await m.exports.attachHelicopter(scene,new AbortController().signal),root=scene.getObjectByName('Airport luxury helicopter'),door=root.getObjectByName('DoorPivot'),main=root.getObjectByName('MainRotor');assert.ok(root);const closed=door.quaternion.clone();rig.door(true);assert.ok(door.quaternion.angleTo(closed)>.1);rig.door(false);assert.ok(door.quaternion.angleTo(closed)<.001);rig.pose({...flight.HELICOPTER_START,altitude:80},.05,true);assert.ok(root.position.y>80&&Math.abs(main.rotation.y)>.1);rig.dispose();assert.equal(scene.children.length,0);
 }finally{global.fetch=orig;}
});
test('flight takes off vertically, clears every current roof, crosses the entire city within bounds, descends only at the helipad and exits',()=>{
 for(const a of exp.POPULATED_ASSETS){const b=fs.readFileSync('public'+a.url),g=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));for(const m of g.meshes)for(const prim of m.primitives)assert.ok(g.accessors[prim.attributes.POSITION].max[1]<flight.CRUISE_CLEARANCE-4,a.id);}
 assert.ok(district.BLOCKS.every(b=>4.5+b.floors*3.45+6<flight.CRUISE_CLEARANCE));
 const start=flight.HELICOPTER_START,solids=vehicle.walkingSolidsWithVehicle(vehicle.DRIVE_START,city);
 const exit=flight.helicopterExit(start,solids);assert.ok(exit&&flight.canEnterHelicopter(exit,start,true)&&!flight.canEnterHelicopter(exit,start,false));
 let p=start;const move=(f,s,l,n)=>{for(let i=0;i<n;i++){p=flight.stepHelicopter(p,{forward:f,strafe:s,turn:0,lift:l},.05);assert.ok(flight.validFlight(p));}};
 move(1,0,1,100);assert.equal(p.x,start.x);assert.equal(p.z,start.z);assert.ok(p.altitude<60);
 move(0,0,1,100);assert.ok(p.altitude>=60);
 move(1,-1,0,650);assert.ok(p.x<-190&&p.z>210);move(0,0,-1,200);assert.equal(p.altitude,60);assert.equal(flight.helicopterExit(p,solids),null);
 move(-1,0,0,500);assert.ok(p.z<-200);move(0,1,0,500);assert.ok(p.x>190);
 // Return via real inputs, then land vertically. Each step remains inside the envelope.
 for(let i=0;i<1200&&Math.abs(p.x-start.x)>.3;i++)move(0,Math.sign(start.x-p.x),0,1);
 for(let i=0;i<1200&&Math.abs(p.z-start.z)>.3;i++)move(Math.sign(start.z-p.z),0,0,1);
 assert.ok(flight.overHelipad(p),JSON.stringify(p));move(0,0,-1,250);assert.equal(p.altitude,0);assert.ok(flight.helicopterExit(p,solids));
 assert.throws(()=>layout.updatePlacement(city,'nft',{x:172,z:-160}),/helipad/);
});
test('actual SUV cockpit canvas lists saved buildings, supports paging and selection, and draws live turn instructions',async()=>{
 const THREE=require('three'),{GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const originalFetch=global.fetch,originalDocument=global.document,drawn=[];
 global.fetch=async url=>new Response(fs.readFileSync('public'+url));
 global.document={createElement(){return {width:0,height:0,getContext(){return new Proxy({}, {get:(target,key)=>key==='fillText'?(value)=>drawn.push(value):target[key]??(()=>{})});}};}};
 try{
  const code=ts.transpileModule(fs.readFileSync('src/components/city-v2/district/vehicle-fleet.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>k.includes('GLTFLoader')?{GLTFLoader}:k.includes('verse-expansion')?exp:k.includes('verse-vehicle')?vehicle:k.includes('district-layout')?district:require(k));
  const scene=new THREE.Scene(),fleet=await m.exports.attachVehicleFleet(scene,new AbortController().signal);await fleet.enter();assert.ok(scene.getObjectByName('TROO GPS display'));
  fleet.destinations(layout.VERSE_ASSETS.map(a=>({id:a.id,name:a.name})));
  assert.ok(drawn.includes(layout.VERSE_ASSETS[0].name));assert.equal(fleet.gpsHit(480/512,1-20/192),null);assert.ok(drawn.includes(layout.VERSE_ASSETS[4].name));
  const id=fleet.gpsHit(100/512,1-56/192);assert.equal(id,layout.VERSE_ASSETS[4].id);
  const route=gps.routeToBuilding(vehicle.DRIVE_START,id,city);fleet.navigation(route);assert.ok(drawn.includes(route.instruction));assert.ok(drawn.includes(route.name));
  assert.equal(fleet.gpsHit(.5,.5),null);fleet.dispose();assert.equal(scene.children.length,0);
 }finally{global.fetch=originalFetch;global.document=originalDocument;}
});
