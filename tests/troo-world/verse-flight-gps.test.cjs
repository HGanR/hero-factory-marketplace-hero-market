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
 const solids=nav.verseSolids(city);for(const a of layout.VERSE_ASSETS.filter(a=>layout.findPlacement(city,a.id).enabled)){const route=gps.routeToBuilding(vehicle.DRIVE_START,a.id,city);assert.ok(route,a.id);assert.ok(nav.canWalkVerse(route.arrival,solids),a.id);assert.ok(vehicle.vehicleExit({...route.stop,yaw:0,speed:0,steer:0},city),a.id);assert.ok(nav.buildingWalkway(a.id,city),a.id);}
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
  const rig=await m.exports.attachHelicopter(scene,new AbortController().signal),root=scene.getObjectByName('Airport luxury helicopter'),door=root.getObjectByName('DoorPivot'),main=root.getObjectByName('MainRotor');assert.ok(root);const landing=root.getObjectByName('Helicopter landing illumination');assert.ok(landing.isSpotLight&&landing.distance>=60&&landing.userData.nightIntensity>0);assert.equal(landing.target.parent,root);assert.ok(landing.target.position.y<landing.position.y);const closed=door.quaternion.clone();rig.door(true);assert.ok(door.quaternion.angleTo(closed)>.1);rig.door(false);assert.ok(door.quaternion.angleTo(closed)<.001);rig.pose({...flight.HELICOPTER_START,altitude:80},.05,true);assert.ok(root.position.y>80&&Math.abs(main.rotation.y)>.1);rig.dispose();assert.equal(scene.children.length,0);
 }finally{global.fetch=orig;}
});
test('F/B translation works at low altitude, lands away from airport, and cannot intersect buildings',()=>{
 const input=(...keys)=>flight.helicopterInput(new Set(keys));
 assert.deepEqual(input('f'),{forward:1,turn:0,strafe:0,lift:0});assert.equal(input('b').forward,-1);assert.equal(input('f','b').forward,0);
 const solids=vehicle.walkingSolidsWithVehicle(vehicle.DRIVE_START,city),terrain=flight.flightTerrain(city,solids);
 let p=flight.HELICOPTER_START;const move=(keys,n)=>{for(let i=0;i<n;i++){p=flight.stepHelicopter(p,input(...keys),.05,terrain);assert.ok(flight.validFlight(p));}};
 move(['f'],30);assert.equal(p.z,-160);move(['arrowup'],10);assert.ok(p.altitude<5&&p.altitude>=2);
 move(['f'],10);assert.ok(p.z>-160);const ahead=p.z;move(['b'],10);assert.ok(p.z<ahead);
 // Fly across the city at cruising altitude and land on the open member parcel.
 move(['arrowup'],220);assert.ok(p.altitude>=60);p={...p,x:157,z:65,speed:0};assert.equal(flight.landingHeight(p,terrain),0);
 move(['arrowdown'],300);assert.equal(p.altitude,0);const exit=flight.helicopterExit(p,solids,terrain);assert.ok(exit&&flight.canEnterHelicopter(exit,p,true,terrain)&&!flight.canEnterHelicopter(exit,p,false,terrain));
 p={...p,x:78,z:-63,altitude:80,speed:0};move(['arrowdown'],300);assert.ok(p.altitude>=55);assert.equal(flight.helicopterExit(p,solids,terrain),null);
 assert.throws(()=>layout.updatePlacement(city,'nft',{x:172,z:-160}),/helipad/);
});
test('flat rooftop landing, exit, bounded rooftop walking and reboarding require correct elevation',()=>{
 const solids=vehicle.walkingSolidsWithVehicle(vehicle.DRIVE_START,city),terrain=flight.flightTerrain(city,solids);
 for(const roof of terrain.roofs){
  let p={x:(roof.minX+roof.maxX)/2,z:(roof.minZ+roof.maxZ)/2,altitude:35,yaw:0,speed:0};
  for(let i=0;i<250;i++)p=flight.stepHelicopter(p,flight.helicopterInput(new Set(['arrowdown'])),.05,terrain);
  assert.equal(p.altitude,roof.height,roof.id);const exit=flight.helicopterExit(p,solids,terrain);assert.ok(exit,roof.id);
  assert.ok(flight.canWalkRoof(exit,roof,p));assert.ok(!flight.canWalkRoof({x:roof.minX-1,z:exit.z},roof,p));
  assert.ok(!flight.canEnterHelicopter(exit,p,true,terrain,0));assert.ok(flight.canEnterHelicopter(exit,p,true,terrain,roof.height));
  assert.ok(!flight.canEnterHelicopter(exit,p,false,terrain,roof.height));
  for(let i=0;i<20;i++)p=flight.stepHelicopter(p,flight.helicopterInput(new Set(['arrowup'])),.05,terrain);
  assert.ok(p.altitude>roof.height+2);
 }
});
test('actual SUV cockpit canvas lists saved buildings, supports paging and selection, and draws live turn instructions',async()=>{
 const THREE=require('three'),{GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const originalFetch=global.fetch,originalDocument=global.document,drawn=[];
 global.fetch=async url=>new Response(fs.readFileSync('public'+url));
 global.document={createElement(){return {width:0,height:0,getContext(){return new Proxy({}, {get:(target,key)=>key==='fillText'?(value)=>drawn.push(value):target[key]??(()=>{})});}};}};
 try{
  const code=ts.transpileModule(fs.readFileSync('src/components/city-v2/district/vehicle-fleet.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>k.includes('GLTFLoader')?{GLTFLoader}:k.includes('verse-expansion')?exp:k.includes('verse-vehicle')?vehicle:k.includes('district-layout')?district:require(k));
  const scene=new THREE.Scene(),fleet=await m.exports.attachVehicleFleet(scene,new AbortController().signal);await fleet.enter();assert.ok(scene.getObjectByName('TROO GPS display'));
  // Real GLB and actual driver camera: both screens fit the view and their
  // visible surface can be reached by pointer ray, not through wheel/bodywork.
  const rig=scene.getObjectByName('SUV cockpit steering pivot').parent,car=vehicle.DRIVE_START;
  const p=vehicle.driverCameraPose(car),camera=new THREE.PerspectiveCamera(64,16/9,.12,1000);
  camera.position.set(p.x,p.y,p.z);camera.lookAt(p.targetX,p.targetY,p.targetZ);camera.updateMatrixWorld(true);scene.updateMatrixWorld(true);
  const ray=new THREE.Raycaster();
  for(const name of ['SUV speedometer display','TROO GPS display']){
   const screen=scene.getObjectByName(name);
   const pos=screen.geometry.attributes.position;
   for(let i=0;i<pos.count;i++){
    const corner=screen.localToWorld(new THREE.Vector3().fromBufferAttribute(pos,i)).project(camera);
    assert.ok(Math.abs(corner.x)<1&&Math.abs(corner.y)<1,name+' clipped '+corner.toArray());
   }
   for(const u of [.15,.5,.85])for(const v of [.15,.5,.85]){
    const params=screen.geometry.parameters,point=screen.localToWorld(new THREE.Vector3((u-.5)*params.width,(v-.5)*params.height,0));
    const direction=point.clone().sub(camera.position);ray.set(camera.position,direction.clone().normalize());
    const hit=ray.intersectObject(rig,true).find(h=>h.object.material?.name!=='Glass');
    assert.equal(hit?.object.name,name,name+' blocked at '+u+','+v+' by '+hit?.object.name);
   }
  }
  // Screenshot's grille and headlights must not be the first opaque surface
  // anywhere in this forward windshield sample; the cowl fills the open seam.
  for(const x of [-.3,-.15,0,.15,.3,.45])for(const y of [-.4,-.3,-.2,-.1,0,.1,.2]){
   ray.setFromCamera(new THREE.Vector2(x,y),camera);
   const hits=ray.intersectObject(rig,true).filter(h=>h.object.material?.name!=='Glass');
   assert.ok(!/^(Grille|LampHousing|Headlight|Tire|Disc)/.test(hits[0]?.object.name??''),JSON.stringify({x,y,hit:hits[0]?.object.name}));
  }
  const lights=scene.getObjectByName('SUV road lighting rig');assert.ok(lights);
  assert.equal(lights.children.filter(o=>o.isSpotLight).length,2);
  for(const spot of lights.children.filter(o=>o.isSpotLight)){assert.ok(spot.userData.nightIntensity>=800&&spot.distance>=35&&spot.target.position.z>spot.position.z);assert.equal(spot.target.parent,lights);}
  fleet.pose({...vehicle.DRIVE_START,x:8,z:4,yaw:1},0);assert.deepEqual(lights.position.toArray(),[8,.02,4]);assert.equal(lights.rotation.y,1);
  fleet.pose(vehicle.DRIVE_START,0);
  assert.ok(scene.getObjectByName('SUV cabin firewall'));
  assert.ok(scene.getObjectByName('SUV cockpit steering pivot').children.length>=7);
  const choices=gps.gpsDestinations(city);fleet.destinations(choices);
  assert.ok(drawn.includes(choices[0].name));assert.ok(drawn.includes(choices[1].name));
  assert.equal(fleet.gpsHit(100/512,1-90/192),gps.HELIPAD_DESTINATION);
  const helicopterRoute=gps.routeToBuilding(vehicle.DRIVE_START,gps.HELIPAD_DESTINATION,city);fleet.navigation(helicopterRoute);assert.ok(drawn.includes(helicopterRoute.name));
  assert.equal(fleet.gpsHit(.4,.4),null);
  assert.equal(fleet.gpsHit(480/512,1-20/192),null);assert.ok(drawn.includes(choices[4].name));
  const id=fleet.gpsHit(100/512,1-56/192);assert.equal(id,choices[4].id);
  const route=gps.routeToBuilding(vehicle.DRIVE_START,id,city);fleet.navigation(route);assert.ok(drawn.includes(route.instruction));assert.ok(drawn.includes(route.name));
  assert.equal(fleet.gpsHit(.5,.5),null);fleet.dispose();assert.equal(scene.children.length,0);
 }finally{global.fetch=originalFetch;global.document=originalDocument;}
});

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const angleWrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const point=(x,z)=>({x,z});
const pose=(x,z,yaw=0,speed=0)=>({x,z,yaw,speed,steer:0});
const DT=.033;
test('actual initial SUV clears parked cars in a straight keyboard drive and has a reachable signed-in entry',()=>{
 const exit=vehicle.vehicleExit(vehicle.DRIVE_START,city);
 assert.ok(exit&&vehicle.canEnterVehicle(exit,vehicle.DRIVE_START,true));
 for(const car of [pose(0,0),pose(197,-160),pose(-42,98,Math.PI/2)]){const p=vehicle.vehicleBoardingPoint(car,city);assert.ok(p&&vehicle.canEnterVehicle(p,car,true));assert.ok(nav.canWalkVerse(p,vehicle.walkingSolidsWithVehicle(car,city)));}
 let car=vehicle.DRIVE_START;
 for(let i=0;i<1600&&car.z>-110;i++)car=vehicle.stepVehicle(car,1,0,DT);
 assert.ok(car.z<=-110,JSON.stringify(car));assert.ok(vehicle.canDriveAt(car));
 assert.ok(vehicle.VERSE_PARKED_CARS.slice(1).every(p=>Math.abs(p.x)>Math.abs(car.x)+2.54));
});
test('true rotated vehicle body admits clear diagonal corners without allowing its body to leave asphalt or hit obstacles',()=>{
 const body={x:-42,z:33,yaw:Math.PI/4,halfWidth:1.27,halfLength:3.02};
 assert.ok(nav.roadCoversBody(body));
 assert.ok(!nav.roadCoversBody({...body,x:48,z:26}),'cannot drive on the lot');
 // Find an actual concave corner where the enclosing AABB intersects a curb but the body does not.
 let exactOnly=null;
 for(let x=36;x<43&&!exactOnly;x+=.2)for(let z=26;z<36;z+=.2){
  const p={...body,x,z};if(nav.roadCoversBody(p)&&!nav.roadCovers(nav.bodyBounds(p))){exactOnly=p;break;}
 }
 assert.ok(exactOnly,'rotated-body detection must actually remove a false rejection');
 assert.ok(vehicle.canDriveAt(pose(exactOnly.x,exactOnly.z,exactOnly.yaw)));
 assert.ok(!vehicle.canDriveAt(pose(0,0),[{x:0,z:2}]));
 assert.ok(!vehicle.canDriveAt(pose(0,0),[{x:0,z:NaN}]));
 const car=vehicle.stepVehicle(pose(0,0,0,10),1,1,.1);
 assert.ok(car.speed<9&&car.speed>0);assert.ok(vehicle.canDriveAt(car));
});
test('all 15 streets physically traversable both ways, including exact street ends',()=>{
 let completed=0;
 for(const s of gps.streetAxes())for(const dir of [-1,1]){
  const start=dir===1?s.min+3.2:s.max-3.2,end=dir===1?s.max-3.2:s.min+3.2;
  let car=s.axis==='x'?pose(start,s.fixed,dir*Math.PI/2):pose(s.fixed,start,dir===1?0:Math.PI);
  for(let i=0;i<3000&&Math.abs(car[s.axis]-end)>.55;i++){
   if((car[s.axis]-end)*dir>0)break;
   car=vehicle.stepVehicle(car,1,0,.05);
   assert.ok(vehicle.canDriveAt(car));
  }
  assert.ok(Math.abs(car[s.axis]-end)<.7,JSON.stringify({s,dir,car}));completed++;
 }
 assert.equal(completed,30);
});
test('all valid left/right turns across 51 intersections work with binary W+A/D from both slow and top-speed approaches',()=>{
 const axes=gps.streetAxes(),intersections=[];
 for(const x of axes.filter(s=>s.axis==='x'))for(const z of axes.filter(s=>s.axis==='z'))if(z.fixed>=x.min&&z.fixed<=x.max&&x.fixed>=z.min&&x.fixed<=z.max)intersections.push({x:z.fixed,z:x.fixed});
 assert.equal(intersections.length,51);
 let cases=0,attempts=0;const failed=[];
 for(const I of intersections)for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const turn of [-1,1]){
  const out=yaw+turn*Math.PI/2,f=point(Math.sin(yaw),Math.cos(yaw)),t=point(Math.sin(out),Math.cos(out));
  if(!vehicle.canDriveAt(pose(I.x-f.x*9,I.z-f.z*9,yaw))||!vehicle.canDriveAt(pose(I.x+t.x*9,I.z+t.z*9,out)))continue;
  cases++;
  for(const speed of [3,10]){
   let success=false;
   for(let d=2;d<=12&&!success;d+=.25){
    let car=pose(I.x-f.x*d,I.z-f.z*d,yaw,speed),steering=true;
    if(!vehicle.canDriveAt(car))continue;
    for(let k=0;k<500;k++){
     if(Math.abs(angleWrap(out-car.yaw))<.04||turn*angleWrap(car.yaw-out)>0&&turn*angleWrap(car.yaw-yaw)>1)steering=false;
     const next=vehicle.stepVehicle(car,1,steering?turn:0,DT);
     if(distance(next,car)<1e-8)break;
     car=next;
     if(!steering&&((car.x-I.x)*t.x+(car.z-I.z)*t.z)>8){
      success=Math.abs((car.x-I.x)*f.x+(car.z-I.z)*f.z)<2.5;break;
     }
    }
   }
   attempts++;
   if(!success)failed.push({I,yaw,turn,speed});
  }
 }
 console.log('Intersection audit:',cases,'turn directions,',attempts,'speed scenarios,',failed.length,'failures');
 assert.equal(cases,296);assert.deepEqual(failed,[]);
});
// Deterministic human-keyboard-equivalent course follower: no snapping, teleporting,
// fractional steering or fractional throttle. Targets are rounded road centerlines.
function roundedCourse(points,r=4){
 const pts=[{...points[0],slow:true}];
 function line(a,b,slow){const count=Math.max(1,Math.ceil(distance(a,b)/.35));for(let i=1;i<=count;i++){const t=i/count;pts.push({...point(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t),slow});}}
 for(let i=1;i<points.length-1;i++){
  const [a,b,c]=points.slice(i-1,i+2),ab=distance(a,b),bc=distance(b,c),u=point((b.x-a.x)/ab,(b.z-a.z)/ab),w=point((c.x-b.x)/bc,(c.z-b.z)/bc);
  const delta=angleWrap(Math.atan2(w.z,w.x)-Math.atan2(u.z,u.x)),tan=Math.tan(Math.abs(delta)/2);
  if(Math.abs(delta)<.01){line(pts.at(-1),b,false);continue;}
  const d=Math.min(r*tan,ab*.4,bc*.4),radius=d/tan,start=point(b.x-u.x*d,b.z-u.z*d),end=point(b.x+w.x*d,b.z+w.z*d),side=Math.sign(delta),center=point(start.x-u.z*side*radius,start.z+u.x*side*radius);
  line(pts.at(-1),start,false);
  const aa=Math.atan2(start.z-center.z,start.x-center.x);
  const count=Math.max(1,Math.ceil(Math.abs(delta)*radius/.25));
  for(let j=1;j<=count;j++){const ang=aa+delta*j/count;pts.push({...point(center.x+radius*Math.cos(ang),center.z+radius*Math.sin(ang)),slow:true});}
 }
 line(pts.at(-1),points.at(-1),false);return pts;
}
function keyboardDrive(start,points,label){
 let car={...start},pts=roundedCourse(points),i=0,blocked=0,progressAt=0,lastIndex=0,travel=0,maxError=0;
 for(let k=0;k<180000;k++){
  let nearest=i;
  for(let j=i;j<Math.min(pts.length,i+32);j++)if(distance(pts[j],car)<distance(pts[nearest],car))nearest=j;
  i=nearest;
  if(i>pts.length-14&&distance(car,pts.at(-1))<.85){console.log(label,Math.round(travel)+' m',k+' steps','max path error '+maxError.toFixed(2)+' m');return {car,travel};}
  let look=i;
  while(look<pts.length-1&&distance(car,pts[look])<1.2+Math.abs(car.speed)*.35)look++;
  let slow=false;
  for(let j=i;j<Math.min(i+Math.ceil((car.speed*car.speed/4+5)/.35),pts.length);j++)if(pts[j].slow){slow=true;break;}
  const target=pts[look],diff=angleWrap(Math.atan2(target.x-car.x,target.z-car.z)-car.yaw),turn=Math.abs(diff)<.025?0:Math.sign(diff);
  const maxSpeed=slow||Math.abs(diff)>.12?1.8:7,throttle=car.speed>maxSpeed+.6?-1:car.speed<maxSpeed?1:0;
  const next=vehicle.stepVehicle(car,throttle,turn,DT);
  if(distance(next,car)<1e-9)blocked++;else blocked=0;
  assert.ok(blocked<60,label+' blocked at '+JSON.stringify({car,target,i}));
  assert.ok(vehicle.canDriveAt(next),label+' invalid body');
  travel+=distance(car,next);maxError=Math.max(maxError,distance(next,pts[i]));car=next;
  if(i>lastIndex){lastIndex=i;progressAt=k;}assert.ok(k-progressAt<2000,label+' stalled');
 }
 assert.fail(label+' did not finish');
}
function stopKeyboard(car){for(let i=0;i<1000&&car.speed>.2;i++)car=vehicle.stepVehicle(car,car.speed>1?-1:0,0,DT);assert.ok(Math.abs(car.speed)<.25);return car;}
function walkTo(start,dest,solids){let p=start;for(let i=0;i<2000&&distance(p,dest)>.22;i++){const d=distance(p,dest),s=Math.min(.15,d);p=nav.moveVerseWalker(p,(dest.x-p.x)/d*s,(dest.z-p.z)/d*s,solids);}return p;}
test('single continuous keyboard drive covers all 15 through streets with no reset, teleport or collision',()=>{
 const s=vehicle.DRIVE_START;
 const points=[point(s.x,s.z),point(0,-116),point(-197,-116),point(-197,-208),point(197,-208),point(197,-116),point(-197,-116),point(-197,-98),point(197,-98),point(197,-35),point(-197,-35),point(-197,33),point(197,33),point(197,98),point(-197,98),point(-197,162),point(197,162),point(197,220),point(-197,220),point(-197,-116),point(-117,-116),point(-117,220),point(-42,220),point(-42,-116),point(0,-116),point(0,220),point(42,220),point(42,-116),point(117,-116),point(117,220),point(197,220),point(197,-208),point(0,-208)];
 const result=keyboardDrive(s,points,'Continuous city tour');assert.ok(result.travel>6800&&distance(result.car,points.at(-1))<1);
});
test('airport GPS includes both marked drop-offs, and car can drive there, stop, exit and walk to the helicopter',()=>{
 const list=gps.gpsDestinations(city);assert.equal(list[0].id,'airport');assert.equal(list[1].id,gps.HELIPAD_DESTINATION);
 const terminal=gps.routeToBuilding(vehicle.DRIVE_START,'airport',city),helipad=gps.routeToBuilding(vehicle.DRIVE_START,gps.HELIPAD_DESTINATION,city);
 assert.ok(terminal&&helipad);assert.deepEqual(terminal.stop,exp.AIRPORT_DROPOFFS.terminal.stop);assert.deepEqual(helipad.stop,exp.AIRPORT_DROPOFFS.helipad.stop);
 assert.ok(terminal.points.length>2&&helipad.points.some(p=>p.x===197));assert.ok(helipad.distance>terminal.distance);
 // No parked-vehicle collision, no teleport. Reach the actual terminal frontage, then
 // head east to the airport avenue. Enter the marked helicopter side pull-out.
 const s=vehicle.DRIVE_START;
 const terminalDrive=keyboardDrive(s,[point(s.x,s.z),point(0,-116),point(6,-116),point(16,-121.5),point(20,-121.5)],'Terminal drop-off');
 const stoppedTerminal=stopKeyboard(terminalDrive.car);assert.ok(distance(stoppedTerminal,terminal.stop)<6,JSON.stringify(stoppedTerminal));
 assert.ok(Math.abs(stoppedTerminal.x-exp.AIRPORT_DROPOFFS.terminal.x)<exp.AIRPORT_DROPOFFS.terminal.w/2&&Math.abs(stoppedTerminal.z-exp.AIRPORT_DROPOFFS.terminal.z)<exp.AIRPORT_DROPOFFS.terminal.d/2);
 const exitTerminal=vehicle.vehicleExit(stoppedTerminal,city);assert.ok(exitTerminal);
 assert.ok(nav.canWalkVerse(exitTerminal,vehicle.walkingSolidsWithVehicle(stoppedTerminal,city)));
 const terminalArrival=nav.assetArrival('airport',city,vehicle.walkingSolidsWithVehicle(stoppedTerminal,city));
 assert.ok(terminalArrival&&distance(walkTo(exitTerminal,terminalArrival,vehicle.walkingSolidsWithVehicle(stoppedTerminal,city)),terminalArrival)<.3);
 const helicopterDrive=keyboardDrive(s,[point(s.x,s.z),point(0,-116),point(197,-116),point(197,-140),point(188.5,-154),point(188.5,-159)],'Helicopter drop-off');
 const stopped=stopKeyboard(helicopterDrive.car);assert.ok(distance(stopped,helipad.stop)<6,JSON.stringify(stopped));
 assert.ok(Math.abs(stopped.x-exp.AIRPORT_DROPOFFS.helipad.x)<exp.AIRPORT_DROPOFFS.helipad.w/2&&Math.abs(stopped.z-exp.AIRPORT_DROPOFFS.helipad.z)<exp.AIRPORT_DROPOFFS.helipad.d/2);
 const exit=vehicle.vehicleExit(stopped,city);assert.ok(exit);
 const solids=vehicle.walkingSolidsWithVehicle(stopped,city),dest=flight.helicopterExit(flight.HELICOPTER_START,solids);
 assert.ok(dest);
 const visitor=walkTo(exit,dest,[...solids,...flight.helicopterGroundSolid(flight.HELICOPTER_START)]);
 assert.ok(distance(visitor,dest)<.3,JSON.stringify({visitor,dest}));
 assert.ok(flight.canEnterHelicopter(visitor,flight.HELICOPTER_START,true));assert.ok(!flight.canEnterHelicopter(visitor,flight.HELICOPTER_START,false));
});

test('parked helicopter becomes a real SUV road obstacle, while elevated helicopter does not',()=>{
 const car={...vehicle.DRIVE_START,x:0,z:110,yaw:0,speed:0,steer:0},p={...flight.HELICOPTER_START,x:0,z:125};
 let q=car;for(let i=0;i<250;i++)q=vehicle.stepVehicle(q,1,0,.05,[],flight.helicopterGroundSolid(p));assert.ok(q.z<115);
 for(let i=0;i<250;i++)q=vehicle.stepVehicle(q,1,0,.05,[],flight.helicopterGroundSolid({...p,altitude:30}));assert.ok(q.z>125);
});
