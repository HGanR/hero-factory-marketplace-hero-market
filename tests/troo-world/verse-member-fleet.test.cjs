const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('typescript'),cache=new Map();
function load(file){
 file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;
 const m={exports:{}};cache.set(file,m);
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('module','exports','require',code)(m,m.exports,k=>k.startsWith('.')?load(path.resolve(path.dirname(file),k+'.ts')):require(k));
 return m.exports;
}
const root='src/lib/troo-world/';
const v=load(root+'verse-vehicle.ts'),g=load(root+'troo-garage-geometry.ts'),m=load(root+'verse-member-fleet.ts'),l=load(root+'verse-layout.ts'),n=load(root+'verse-navigation.ts');
const imperial={...g.GARAGE_BAYS[7].pose},suv={...v.DRIVE_START},layout=l.defaultVerseLayout();
test('selecting the Imperial keeps the SUV at its actual parked position',()=>{
 const a=m.selectMemberCar('suv',suv,{imperial},'imperial',false);
 assert.equal(a.id,'imperial');assert.deepEqual(a.car,imperial);assert.deepEqual(a.parked,{suv});
 const relocated={...imperial,x:imperial.x+1.5};
 const b=m.selectMemberCar(a.id,relocated,a.parked,'suv',false);
 assert.deepEqual(b.car,suv);assert.deepEqual(b.parked,{imperial:relocated});
 assert.deepEqual(imperial,g.GARAGE_BAYS[7].pose);
});
test('locked, moving or unavailable vehicles cannot exchange selection',()=>{
 assert.equal(m.selectMemberCar('suv',suv,{imperial},'imperial',true),null);
 assert.equal(m.selectMemberCar('suv',{...suv,speed:1},{imperial},'imperial',false),null);
 assert.equal(m.selectMemberCar('suv',suv,{},'imperial',false),null);
 assert.equal(m.selectMemberCar('suv',suv,{imperial:{...imperial,speed:1}},'imperial',false),null);
});
test('Imperial boarding is reachable from garage bay and blocked across a wall',()=>{
 const exit=g.garageExitPoint(imperial,p=>n.canWalkVerse(p,[...v.walkingSolidsWithVehicle(imperial,layout),...g.GARAGE_WALLS,v.vehicleFootprint(suv)]));
 assert.ok(exit);
 assert.ok(m.memberCarReachable(exit,imperial,g.GARAGE_WALLS));
 assert.equal(m.nearestMemberCar(exit,'suv',suv,{imperial},(_,p)=>m.memberCarReachable(exit,p,g.GARAGE_WALLS)),'imperial');
 assert.equal(v.canEnterVehicle(exit,imperial,false),false);
 const wall={...g.GARAGE_BAYS[0].pose,x:g.GARAGE_BOUNDS.minX+1};
 assert.equal(m.memberCarReachable({x:g.GARAGE_BOUNDS.minX-1,z:wall.z},wall,g.GARAGE_WALLS),false);
});
test('inactive member cars remain physical obstacles and garage has room for both',()=>{
 const solids=[...g.GARAGE_WALLS,...m.inactiveMemberFootprints({imperial})];
 const parkSUV={...g.GARAGE_BAYS[3].pose};
 assert.ok(v.canDriveAt(parkSUV,[],solids,g.GARAGE_ROADS));
 assert.equal(v.canDriveAt(imperial,[],solids,g.GARAGE_ROADS),false);
 // Departure starts from the actual bay: reverse out without moving the parked neighbor.
 let car={...imperial};
 for(let i=0;i<30;i++)car=v.stepVehicle(car,-1,0,.05,[],[...g.GARAGE_WALLS,v.vehicleFootprint(parkSUV)],false,g.GARAGE_ROADS);
 const departure=(car.x-imperial.x)*Math.sin(g.TROO_GARAGE_SITE.yaw)
  +(car.z-imperial.z)*Math.cos(g.TROO_GARAGE_SITE.yaw);
 assert.ok(departure>1.5,'Reverse departure must move toward the garage entrance');
 assert.ok(Math.abs(car.z-imperial.z)<.01,'Straight departure must preserve lane alignment');assert.ok(v.canDriveAt(car,[],[...g.GARAGE_WALLS,v.vehicleFootprint(parkSUV)],g.GARAGE_ROADS));
 assert.deepEqual(parkSUV,g.GARAGE_BAYS[3].pose);
});
test('both vehicles use the guarded world entry path and keep independent scene cleanup',()=>{
 const w=fs.readFileSync('src/components/city-v2/district/DistrictWalkthrough.tsx','utf8');
 assert.match(w,/if\(!await confirmOperation\(\)\)/);
 assert.match(w,/!reachableMemberCar\(memberCarId,vehicle\)/);
 assert.match(w,/suvFleet\?\.dispose\(\);imperialFleet\?\.dispose\(\)/);
 assert.match(w,/if\(garageScene\)\{\s*setProgress\('Preparing the TROO Imperial/);
 assert.doesNotMatch(w,/activeCarId==='suv'&&<button/);
 assert.match(w,/aria-pressed=\{cockpit\}/);
 assert.match(w,/cockpitRef\.current=!cockpitRef\.current/);
 assert.match(w,/fleet\?\.cockpit\?\.\(cockpitRef\.current\)/);
 assert.match(w,/memberCarId==='imperial'\?IMPERIAL_DRIVER_EYE/);
 assert.match(w,/fleet\?\.gpsScreen\(\)/);
 assert.match(w,/goCar.current\('imperial'\)/);
});
test('exterior garage camera stays inside walls and below the roof',()=>{
 for(const bay of g.GARAGE_BAYS)for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2]){
  const camera=m.memberGarageCamera({...bay.pose,yaw});
  assert.ok(camera.x>g.GARAGE_BOUNDS.minX&&camera.x<g.GARAGE_BOUNDS.maxX);
  assert.ok(camera.z>g.GARAGE_BOUNDS.minZ&&camera.z<g.GARAGE_BOUNDS.maxZ);
  assert.ok(camera.y<g.TROO_GARAGE_SITE.roofHeight&&camera.y>=3.65);
 }
 assert.equal(m.memberGarageCamera(suv),null);
});
