const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),path=require('node:path');
const cache=new Map();
function load(f){f=path.resolve(f);if(cache.has(f))return cache.get(f);const m={exports:{}};cache.set(f,m.exports);new Function('module','exports','require',ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,k=>k.startsWith('.')?load(path.join(path.dirname(f),k+'.ts')):require(k));cache.set(f,m.exports);return m.exports;}
const p='src/lib/troo-world/',layout=load(p+'verse-layout.ts'),nav=load(p+'verse-navigation.ts'),vehicle=load(p+'verse-vehicle.ts'),flight=load(p+'verse-helicopter.ts'),exp=load(p+'verse-expansion.ts');
const city=layout.defaultVerseLayout(),solids=[...vehicle.walkingSolidsWithVehicle(vehicle.DRIVE_START,city),...flight.helicopterGroundSolid(flight.HELICOPTER_START)];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function walk(start,dest){let p=start;for(let i=0;i<1800&&dist(p,dest)>.11;i++){const d=dist(p,dest),s=Math.min(.22,d);p=nav.moveVerseWalker(p,(dest.x-p.x)/d*s,(dest.z-p.z)/d*s,solids);}assert.ok(dist(p,dest)<.15,JSON.stringify({p,dest}));return p;}
test('airport no longer treats runway and apron as solid; visitors walk continuously from terminal to the apron, runway and helipad',()=>{
 const terminal=nav.assetArrival('airport',city,solids);assert.ok(terminal);
 const viewing=nav.aircraftViewingPoint(city,solids);assert.ok(viewing);
 let visitor=terminal;
 for(const stop of [{x:50,z:-124},{x:53,z:-145},{x:85,z:-145},viewing,{x:85,z:-145},{x:85,z:-180},{x:130,z:-190},{x:155,z:-180},{x:184,z:-180},{x:184,z:-160}])visitor=walk(visitor,stop);
 const pad=flight.helicopterExit(flight.HELICOPTER_START,vehicle.walkingSolidsWithVehicle(vehicle.DRIVE_START,city));
 assert.ok(pad);visitor=walk(visitor,pad);assert.ok(!flight.canEnterHelicopter(visitor,flight.HELICOPTER_START,false));assert.ok(flight.canEnterHelicopter(visitor,flight.HELICOPTER_START,true));
 for(const stop of [{x:0,z:-135},{x:68.5,z:-134},{x:105,z:-160}])assert.ok(!nav.canWalkVerse(stop,solids),JSON.stringify(stop));
 assert.ok(nav.canWalkVerse({x:0,z:-161},solids),'removed duplicate gate aircraft no longer has an invisible collision');assert.ok(nav.canWalkVerse({x:40,z:-190},solids));assert.ok(!vehicle.canDriveAt({...vehicle.DRIVE_START,x:40,z:-190}));
});
test('source retains both original exports for compatibility; retained east-apron jet and helicopter are human-scale',async()=>{
 const THREE=require('three'),{GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const parse=async path=>{const b=fs.readFileSync(path);return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')).scene;};
 const airport=await parse('public'+exp.POPULATED_ASSETS.find(a=>a.id==='airport').url);
 const boxes={gate:new THREE.Box3(),east:new THREE.Box3()};
 airport.updateMatrixWorld(true);airport.traverse(o=>{if(!o.isMesh||!/^plane_|^strut$|^tire$/.test(o.material.name))return;
 const pos=o.geometry.getAttribute('position');for(let i=0;i<pos.count;i++){const v=new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);if(v.x>85)boxes.east.expandByPoint(v);else if(v.x<10.5)boxes.gate.expandByPoint(v);}
 });
 const east=boxes.east.getSize(new THREE.Vector3()),gate=boxes.gate.getSize(new THREE.Vector3());assert.ok(east.x>24&&east.x<25&&east.z>20&&east.z<22);assert.ok(gate.x>18&&gate.x<20);assert.ok(boxes.east.min.y<.16);
 const root=await parse('public'+flight.HELICOPTER_ROUTE),box=new THREE.Box3().setFromObject(root),size=box.getSize(new THREE.Vector3());assert.ok(size.x>9&&size.z>11&&size.z<12);assert.ok(size.x<exp.AIRPORT_HELIPAD.radius*2&&size.z<exp.AIRPORT_HELIPAD.radius*2);
 const state=flight.HELICOPTER_START,pilot=flight.helicopterCameraPose(state),pilotCamera=new THREE.PerspectiveCamera(64,16/9,.12,1000);
 root.position.set(state.x,.01,state.z);root.rotation.y=state.yaw;root.updateMatrixWorld(true);pilotCamera.position.set(pilot.x,pilot.y,pilot.z);pilotCamera.lookAt(pilot.targetX,pilot.targetY,pilot.targetZ);pilotCamera.updateMatrixWorld(true);
 const pilotRay=new THREE.Raycaster();for(const x of [-.25,0,.25]){pilotRay.setFromCamera(new THREE.Vector2(x,0),pilotCamera);const hit=pilotRay.intersectObject(root,true)[0];assert.equal(hit?.object.material.name,'Glass');}
 // The close-view camera looks directly toward the airliner and aircraft fits the pad.
 const point=nav.aircraftViewingPoint(city,solids),camera=new THREE.PerspectiveCamera(64,16/9,.12,1000);camera.position.set(point.x,1.72,point.z);camera.rotation.set(-.03,point.yaw,0,'YXZ');camera.updateMatrixWorld(true);const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));assert.ok(frustum.intersectsBox(boxes.east));
 console.log('Regional jet and helicopter dimensions (m):',east.toArray(),size.toArray());
});
function accessModule(actor,rows,{dbFails=false}={}){
 let dbReads=0;const fields={id:'id',isApproved:'isApproved',isActive:'isActive'};
 const db={select(selected){assert.deepEqual(selected,{isActive:'isActive',isApproved:'isApproved'});return {from(table){assert.equal(table,fields);return {where(condition){assert.deepEqual(condition,['id',actor?.userId]);return {limit(n){assert.equal(n,1);return Promise.resolve(rows)}}}}}}}};
 const deps={'@/lib/db':{getDb:async()=>{dbReads++;if(dbFails)throw Error('DB unavailable');return db;},withDbTimeout:async p=>p},'@/lib/db/schema':{marketplaceUsers:fields},'drizzle-orm':{eq:(a,b)=>[a,b]},'@/lib/security/engine-route-access':{engineRouteActor:async()=>{if(!actor)throw Error('Invalid or expired session');return actor;}}};
 const code=ts.transpileModule(fs.readFileSync(p+'verse-member-access.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>deps[k]);return {run:m.exports.verseMemberAccess,dbReads:()=>dbReads};
}
test('server membership gate denies guest, expired credentials, missing row, pending, inactive, and database outage; permits active approved member only',async()=>{
 const valid={userId:7,admin:false};
 for(const [actor,rows,expected,dbFails] of [[null,[],false],[valid,[],false],[valid,[{isActive:true,isApproved:false}],false],[valid,[{isActive:false,isApproved:true}],false],[valid,[{isActive:true,isApproved:true}],true],[{...valid,admin:true},[{isActive:false,isApproved:true}],false],[valid,[],false,true],[valid,[{isActive:'true',isApproved:'true'}],false]]){
  const m=accessModule(actor,rows,{dbFails});const result=await m.run({cookies:{}});assert.equal(result.canOperate,expected);assert.equal(m.dbReads(),actor?1:0);
 }
});
test('public walking preview uses no account draft; operation endpoint is preview-only, uncached, and both boarding paths recheck it',()=>{
 const page=fs.readFileSync('src/app/troo-verse/page.tsx','utf8'),route=fs.readFileSync('src/app/api/troo-world/vehicle-access/route.ts','utf8'),ui=fs.readFileSync('src/components/city-v2/district/DistrictWalkthrough.tsx','utf8');
 assert.match(page,/if\(!verseWorldAvailable\(\)\)redirect/);assert.doesNotMatch(page,/layoutStorageKey|layoutKey\(/);assert.match(page,/canEdit=\{false\}/);assert.match(page,/canDrive=\{canOperate\}/);
 assert.match(route,/if\(!verseWorldAvailable\(\)\)/);assert.match(route,/no-store/);assert.match(route,/verseMemberAccess\(request\)/);
 assert.match(ui,/enterCar.current=.*canEnterVehicle/);assert.match(ui,/enterHeli.current=.*canEnterHelicopter/);assert.match(ui,/if\(!await confirmOperation\(\)\)/);assert.match(ui,/void confirmOperation\(\).then\(ok=>/);assert.match(ui,/time-lastAccessCheck>=30000/);
 assert.match(ui,/View airplane/);assert.match(ui,/View helicopter/);
});
test('arrow keys ascend, turn, and land without mapping arrow-up to forward motion',()=>{
 const input=keys=>flight.helicopterInput(new Set(keys));
 assert.deepEqual(input(['arrowup']),{forward:0,turn:0,strafe:0,lift:1});
 assert.deepEqual(input(['arrowdown','arrowleft']),{forward:0,turn:1,strafe:0,lift:-1});
 assert.equal(input(['arrowright']).turn,-1);assert.equal(input(['w']).forward,1);assert.equal(input([' ']).forward,1);assert.equal(input(['w',' ']).forward,1);assert.equal(input([' ','s']).forward,0);
 let p=flight.HELICOPTER_START;
 for(let i=0;i<240;i++)p=flight.stepHelicopter(p,input(['arrowup']),.05);
 assert.ok(p.altitude>=60);assert.equal(p.x,flight.HELICOPTER_START.x);assert.equal(p.z,flight.HELICOPTER_START.z);
 const forward=flight.stepHelicopter(p,input([' ']),.05);assert.ok(forward.z>p.z);assert.ok(flight.validFlight(forward));
 const yaw=flight.stepHelicopter(p,input(['arrowright']),.05).yaw;assert.ok(yaw<p.yaw);
 for(let i=0;i<300;i++)p=flight.stepHelicopter(p,input(['arrowdown']),.05);
 assert.equal(p.altitude,0);assert.equal(p.speed,0);
 const boarding=flight.helicopterExit(p,solids);assert.ok(boarding);
 assert.match(flight.helicopterBoardingMessage(boarding,p,true),/Ready to board/);
 assert.match(flight.helicopterBoardingMessage(boarding,p,false),/approved member/);
 assert.match(flight.helicopterBoardingMessage({x:0,z:0},p,true),/Walk/);
});
test('service HUD resolves actual saved locations, hides unplaced services, and reads only the existing airport schedule',()=>{
 const a=load(p+'verse-interactions.ts');
 for(const id of Object.keys(a.SERVICE_ENTRANCES)){const arrival=nav.assetArrival(id,city,solids);assert.ok(arrival,id);assert.equal(a.nearbyEntrance(arrival,city),id);assert.ok(a.SERVICE_ENTRANCES[id].href.startsWith('/'));}
 const terminal=nav.assetArrival('airport',city,solids);assert.equal(a.nearbyEntrance(terminal,city),'airport');
 assert.equal(a.nearbyEntrance({x:0,z:-190},city),null);
 const moved=layout.updatePlacement(city,'smart-trust',{x:157,z:65,rotation:90});const spot=nav.assetArrival('smart-trust',moved,nav.verseSolids(moved));assert.equal(a.nearbyEntrance(spot,moved),'smart-trust');
 const hidden=layout.updatePlacement(city,'nft',{enabled:false});assert.notEqual(a.nearbyEntrance(nav.assetArrival('nft',city,solids),hidden),'nft');
 const route={id:'one',name:'Member world',url:'/worlds/one'},airport={glbUrl:'/models/world-assets/airport_cycle_30min.glb',destinations:[route]};
 assert.deepEqual(a.sharedAirportDestinations({imports:[airport]}),[route]);assert.deepEqual(a.sharedAirportDestinations({imports:[]}),[]);
 assert.throws(()=>a.sharedAirportDestinations({imports:[airport,airport]}),/Ambiguous/);
 assert.throws(()=>a.sharedAirportDestinations({imports:null}),/Invalid/);
 assert.ok(!nav.canWalkVerse({x:172,z:-141},nav.verseSolids(city)),'operations pavilion has a physical collision envelope');
});
test('airport close-view export retains original indexed triangles and source normals, without substituting a model',()=>{
 const b=fs.readFileSync('public'+exp.POPULATED_ASSETS.find(a=>a.id==='airport').url);
 const g=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));assert.equal(exp.inspectExpansionGlb(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)).triangles,16132);
 for(const m of g.meshes)for(const primitive of m.primitives)assert.ok(Number.isInteger(primitive.attributes.NORMAL));
 assert.ok(g.materials.some(m=>m.name==='plane_blue'));assert.ok(g.materials.some(m=>m.name==='plane_white'));
});
