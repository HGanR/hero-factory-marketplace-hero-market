const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const cache=new Map();function load(f){f=path.resolve(f);if(cache.has(f))return cache.get(f);const m={exports:{}};cache.set(f,m.exports);new Function('module','exports','require',ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,k=>k.startsWith('.')?load(path.join(path.dirname(f),k+'.ts')):require(k));return m.exports;}
const p='src/lib/troo-world/',auto=load(p+'verse-autopilot.ts'),gps=load(p+'verse-gps.ts'),v=load(p+'verse-vehicle.ts'),layout=load(p+'verse-layout.ts');const city=layout.defaultVerseLayout();
test('autopilot plans and continuously drives to every enabled building and helipad from fleet spawn',()=>{
 for(const d of gps.gpsDestinations(city)){const route=gps.routeToBuilding(v.DRIVE_START,d.id,city),start=Date.now(),plan=auto.planAutoDrive(v.DRIVE_START,route,city);console.log(d.id,Date.now()-start,plan?.segments.length);assert.ok(plan,d.id);
 let car=v.DRIVE_START,state=auto.startAutoDrive(plan);for(let i=0;i<16000&&state.status==='driving';i++){const next=auto.stepAutoDrive(car,plan,state,.05);assert.ok(Math.hypot(next.car.x-car.x,next.car.z-car.z)<.4);assert.ok(v.canDriveAt(next.car));car=next.car;state=next.state;}assert.equal(state.status,'arrived',d.id);assert.ok(Math.hypot(car.x-route.stop.x,car.z-route.stop.z)<2);assert.equal(car.speed,0);}
});
test('pin routing chooses an actual accessible street and rejects remote map clicks',()=>{
 for(const pin of [{x:0,z:100},{x:-117,z:130},{x:197,z:-80},{x:42,z:-70}]){
 const route=gps.routeToPin(v.DRIVE_START,pin,city);assert.ok(route,JSON.stringify(pin));assert.equal(route.id,gps.MAP_PIN_DESTINATION);assert.ok(route.name.includes('Map pin'));const plan=auto.planAutoDrive(v.DRIVE_START,route,city);assert.ok(plan,JSON.stringify(pin));}
 assert.equal(gps.routeToPin(v.DRIVE_START,{x:10000,z:10000},city),null);assert.equal(gps.routeToPin(v.DRIVE_START,{x:NaN,z:0},city),null);
});
test('continuous automatic drive can depart from a previous arrival and go to a second stop',()=>{
 let car=v.DRIVE_START;for(const id of ['veritas','airport','troo-exchange']){
  const route=gps.routeToBuilding(car,id,city);assert.ok(route,id);const plan=auto.planAutoDrive(car,route,city);assert.ok(plan,id);
  let state=auto.startAutoDrive(plan);for(let i=0;i<20000&&state.status==='driving';i++){const next=auto.stepAutoDrive(car,plan,state,.05);car=next.car;state=next.state;}assert.equal(state.status,'arrived',id);assert.equal(car.speed,0);
 }
});
test('autopilot stops before a newly introduced obstacle, refuses a moving engagement and does not teleport',()=>{
 const car=v.DRIVE_START,route=gps.routeToBuilding(car,'airport',city),plan=auto.planAutoDrive(car,route,city);assert.ok(plan);
 assert.equal(auto.planAutoDrive({...car,speed:2},route,city),null);
 let c=car,s=auto.startAutoDrive(plan);const blocker={minX:-7,maxX:7,minZ:10,maxZ:13};
 for(let i=0;i<20000&&s.status==='driving';i++){const next=auto.stepAutoDrive(c,plan,s,.05,[blocker]);assert.ok(v.canDriveAt(next.car,[],[blocker]));assert.ok(Math.hypot(next.car.x-c.x,next.car.z-c.z)<.4);c=next.car;s=next.state;}
 assert.equal(s.status,'blocked');assert.equal(c.speed,0);
});
test('geographic atlas coordinate conversion, fictional city overlay and visible tile budget',()=>{
 const atlas=load(p+'verse-atlas.ts'),origin=atlas.DEFAULT_WORLD_ANCHOR;assert.ok(atlas.validGeo(origin));assert.equal(atlas.validGeo({lat:999,lon:0}),false);
 for(let z=3;z<=17;z++){const p=atlas.projectGeo(origin,z),back=atlas.unprojectGeo(p.x,p.y,z);assert.ok(Math.abs(back.lat-origin.lat)<1e-7&&Math.abs(back.lon-origin.lon)<1e-7);const tiles=atlas.visibleTiles(origin,z,1400,650);assert.ok(tiles.length<=36);assert.ok(tiles.every(t=>t.tileX>=0&&t.tileX<2**z&&t.tileY>=0&&t.tileY<2**z));}
 assert.ok(atlas.localToGeo(origin,{x:100,z:100}).lat<origin.lat);assert.ok(atlas.localToGeo(origin,{x:100,z:100}).lon>origin.lon);
 const ui=fs.readFileSync('src/components/city-v2/district/DistrictWalkthrough.tsx','utf8'),world=fs.readFileSync('src/components/city-v2/district/VerseWorldAtlas.tsx','utf8');assert.match(ui,/autoStart.current=.*\n[\s\S]*?confirmOperation\(\)/);assert.match(ui,/Manual takeover/);assert.match(ui,/Autopilot paused when the preview lost focus/);assert.match(world,/© OpenStreetMap contributors/);assert.match(world,/if\(!canEdit\|\|!draft/);
});
