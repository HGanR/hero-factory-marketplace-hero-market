const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path');
const root='src/lib/troo-world/';
const cache=new Map();
let ts;
try{ts=require('typescript');}catch(e){
 if(e.code!=='MODULE_NOT_FOUND')throw e;
 // The sandbox has Node 24's native type stripping instead of the repo's TS dependency.
 const {registerHooks}=require('node:module');
 registerHooks({resolve(spec,context,next){try{return next(spec,context);}catch(error){if(spec.startsWith('.')&&!spec.endsWith('.ts'))return next(spec+'.ts',context);throw error;}}});
}
function load(file){
 file=path.resolve(file);if(!ts)return require(file);
 if(cache.has(file))return cache.get(file).exports;
 const m={exports:{}};cache.set(file,m);
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('module','exports','require',code)(m,m.exports,k=>k.startsWith('.')?load(path.resolve(path.dirname(file),k+'.ts')):require(k));
 return m.exports;
}
const g=load(root+'troo-garage-geometry.ts'),v=load(root+'verse-vehicle.ts'),l=load(root+'verse-layout.ts'),nav=load(root+'verse-navigation.ts');
const city=l.defaultVerseLayout();
const {GARAGE_BAYS,GARAGE_LOCAL_WALLS,GARAGE_LOCAL_FLOOR,GARAGE_LOCAL_APRON,GARAGE_BOUNDS,GARAGE_APRON,garageWorldPoint,garageLocalPoint,garageSiteClear,parkedGarageBay}=g;
const trooId={minX:62.7,maxX:93.3,minZ:-21,maxZ:21};
test('fixed dimensions, eight bays, unobstructed TROO ID district site',()=>{
 assert.deepEqual(GARAGE_BOUNDS,{minX:50.5,maxX:70.5,minZ:38.5,maxZ:78.5});
 assert.equal(GARAGE_APRON.minX,42);
 assert.equal(GARAGE_APRON.maxX,50.5);
 assert.deepEqual(g.GARAGE_STREET_APPROACH,{x:42,z:58.5});
 assert.equal(g.TROO_GARAGE_SITE.yaw,-Math.PI/2);
 assert.ok(garageSiteClear([trooId]));
 assert.ok(garageSiteClear([...l.STREET_SOLIDS,...city.placements.filter(p=>p.enabled).map(l.placementRect)]));
 assert.ok(!garageSiteClear([{minX:55,maxX:65,minZ:52,maxZ:62}]));
 assert.ok(!garageSiteClear([{minX:44,maxX:46,minZ:57,maxZ:60}]));
 assert.equal(new Set(GARAGE_BAYS.map(b=>b.id)).size,8);
 for(const b of GARAGE_BAYS){
  const roundtrip=garageLocalPoint(garageWorldPoint(b.local));assert.ok(Math.hypot(roundtrip.x-b.local.x,roundtrip.z-b.local.z)<1e-9);
  assert.equal(parkedGarageBay(b.pose).id,b.id);
  assert.equal(parkedGarageBay({...b.pose,speed:1}),null);
  assert.equal(parkedGarageBay({...b.pose,yaw:0}),null);
  assert.equal(parkedGarageBay({...b.pose,x:b.pose.x+2}),null);
 }
});
// Same SAT body-vs-rect/road-union semantics as verse-navigation.ts, in local coordinates.
const rects=[GARAGE_LOCAL_FLOOR,GARAGE_LOCAL_APRON,{minX:-155,maxX:155,minZ:13.5,maxZ:23.5}];
const W=1.27,L=3.02,eps=1e-8;
function hits(p,r) {
 const c=Math.cos(p.yaw),s=Math.sin(p.yaw),dx=(r.minX+r.maxX)/2-p.x,dz=(r.minZ+r.maxZ)/2-p.z,hx=(r.maxX-r.minX)/2,hz=(r.maxZ-r.minZ)/2,ac=Math.abs(c),as=Math.abs(s);
 return Math.abs(dx)<hx+ac*W+as*L-eps&&Math.abs(dz)<hz+as*W+ac*L-eps&&Math.abs(dx*c-dz*s)<W+hx*ac+hz*as-eps&&Math.abs(dx*s+dz*c)<L+hx*as+hz*ac-eps;
}
function safe(p){
 if(GARAGE_LOCAL_WALLS.some(r=>hits(p,r)))return false;
 const c=Math.abs(Math.cos(p.yaw)),s=Math.abs(Math.sin(p.yaw)),hx=c*W+s*L,hz=s*W+c*L;
 const xs=[p.x-hx,p.x+hx,...rects.flatMap(r=>[r.minX,r.maxX]).filter(x=>x>p.x-hx&&x<p.x+hx)].sort((a,b)=>a-b);
 const zs=[p.z-hz,p.z+hz,...rects.flatMap(r=>[r.minZ,r.maxZ]).filter(z=>z>p.z-hz&&z<p.z+hz)].sort((a,b)=>a-b);
 for(let i=1;i<xs.length;i++)for(let j=1;j<zs.length;j++){
  const x=(xs[i-1]+xs[i])/2,z=(zs[j-1]+zs[j])/2;
  if(!rects.some(r=>x>=r.minX&&x<=r.maxX&&z>=r.minZ&&z<=r.maxZ)&&hits(p,{minX:xs[i-1],maxX:xs[i],minZ:zs[j-1],maxZ:zs[j]}))return false;
 }
 return true;
}
const R=1/.28; // same min turn radius as existing precise autopilot
function advance(p,d,k){const yaw=p.yaw+d*k;return Math.abs(k)<1e-8?{x:p.x+d*Math.sin(p.yaw),z:p.z+d*Math.cos(p.yaw),yaw}:{x:p.x+(Math.cos(p.yaw)-Math.cos(yaw))/k,z:p.z+(Math.sin(yaw)-Math.sin(p.yaw))/k,yaw};}
function pathTo(b){
 const dir=Math.sign(b.local.x),a=Math.abs(b.local.x),ps=[{x:-R,z:18.5,yaw:Math.PI/2}];
 function drive(distance,curvature=0){const p=ps.at(-1),n=Math.max(1,Math.ceil(Math.abs(distance)/.06));for(let i=1;i<=n;i++)ps.push(advance(p,distance*i/n,curvature));}
 drive(R*Math.PI/2,1/R); // turn off East Meridian Avenue
 if(a<=2*R){const theta=Math.acos(1-a/(2*R)),length=2*R*Math.sin(theta),start=1.0+length;
  drive(ps.at(-1).z-start);drive(R*theta,-dir/R);drive(R*theta,dir/R);
 }else{const start=7.25;drive(ps.at(-1).z-start);drive(R*Math.PI/2,-dir/R);drive(a-2*R);drive(R*Math.PI/2,dir/R);}
 drive(ps.at(-1).z-b.local.z);
 return ps;
}
for(const b of GARAGE_BAYS)test('continuous road-to-bay and reverse departure '+b.id,()=>{
 const ps=pathTo(b);
 for(const p of ps){
  assert.ok(safe(p),'unsafe local pose '+JSON.stringify(p));
  assert.ok(v.canDriveAt({...garageWorldPoint(p),yaw:p.yaw+g.TROO_GARAGE_SITE.yaw,speed:0,steer:0},[],g.GARAGE_WALLS,g.GARAGE_ROADS),'actual world engine rejected '+JSON.stringify(p));
 }
 const end=ps.at(-1);assert.ok(Math.hypot(end.x-b.local.x,end.z-b.local.z)<1e-6);
 assert.equal(parkedGarageBay({...garageWorldPoint(end),yaw:end.yaw+g.TROO_GARAGE_SITE.yaw,speed:0,steer:0}).id,b.id);
 // Same physically checked poses in reverse gear for departure.
 for(const p of ps.slice().reverse())assert.ok(v.canDriveAt({...garageWorldPoint(p),yaw:p.yaw+g.TROO_GARAGE_SITE.yaw,speed:0,steer:0},[],g.GARAGE_WALLS,g.GARAGE_ROADS));
 const exit=g.garageExitPoint(b.pose,p=>nav.canWalkVerse(p,[...v.walkingSolidsWithVehicle(b.pose,city),...g.GARAGE_WALLS]));assert.ok(exit);
 assert.ok(v.canEnterVehicle(exit,b.pose,true));assert.equal(v.canEnterVehicle(exit,b.pose,false),false);
});
test('rejects wall penetration, off-pavement and through-wall travel',()=>{
 assert.ok(!safe({x:13,z:10,yaw:Math.PI}));
 assert.ok(!safe({x:19,z:0,yaw:0}));
 assert.ok(!safe({x:9,z:12,yaw:Math.PI}));
});

test('member-only extra pavement, no invalid parking exit, existing road defaults unchanged',()=>{
 const p={...garageWorldPoint({x:0,z:7}),yaw:Math.PI/2,speed:0,steer:0};
 assert.equal(v.canDriveAt(p),false);assert.equal(v.canDriveAt(p,[],g.GARAGE_WALLS,g.GARAGE_ROADS),true);
 assert.equal(g.garageExitPoint(p,()=>true),null);
 assert.ok(v.canDriveAt(v.DRIVE_START));
 let car=p;
 for(let i=0;i<20;i++){car=v.stepVehicle(car,1,0,.05,[],g.GARAGE_WALLS,true,g.GARAGE_ROADS);assert.ok(car.speed<=3+1e-9);}
 assert.ok(car.x>p.x+1);
 assert.ok(v.canDriveAt(car,[],g.GARAGE_WALLS,g.GARAGE_ROADS));
});
test('bounded self-contained models, emissive garage and four Imperial wheel pivots',()=>{
 const {inspectExpansionGlb}=load(root+'verse-expansion.ts');
 const read=url=>{const b=fs.readFileSync('public'+url);const a=b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);const info=inspectExpansionGlb(a);const json=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));return {info,json};};
 const garage=read(g.TROO_GARAGE_MODEL),car=read(g.TROO_IMPERIAL_MODEL);
 assert.ok(garage.info.triangles<25000);assert.ok(garage.info.draws<=30);
 for(const name of ['Cyan neon','Violet neon','Cool white luminaires'])assert.ok(garage.json.materials.some(m=>m.name===name&&m.emissiveFactor?.some(x=>x>0)));
 assert.equal(car.info.triangles,25345);
 const names=new Set(car.json.nodes.map(n=>n.name));
 for(const suffix of ['FL','FR','RL','RR']){assert.ok(names.has('Wheel_'+suffix));assert.ok(names.has('Steer_'+suffix));}
 for(const suffix of ['L','R']){assert.ok(names.has('Headlight_'+suffix));assert.ok(names.has('TailLamp_'+suffix));}
});

test('SUV and Imperial can share the garage and depart independently',()=>{
 const imperial=GARAGE_BAYS[7].pose,suv=GARAGE_BAYS[3].pose;
 for(const [destination,parked] of [[GARAGE_BAYS[3],imperial],[GARAGE_BAYS[7],suv]]){
  const obstacles=[...g.GARAGE_WALLS,v.vehicleFootprint(parked)];
  const poses=pathTo(destination).map(p=>({...garageWorldPoint(p),yaw:p.yaw+g.TROO_GARAGE_SITE.yaw,speed:0,steer:0}));
  for(const p of poses)assert.ok(v.canDriveAt(p,[],obstacles,g.GARAGE_ROADS),'blocked two-car path '+JSON.stringify(p));
  for(const p of poses.reverse())assert.ok(v.canDriveAt(p,[],obstacles,g.GARAGE_ROADS));
 }
});

test('map frontage is reachable and garage shortcut finds a clear entrance point',()=>{
 const gps=load(root+'verse-gps.ts');
 const route=gps.routeToPin(v.DRIVE_START,g.GARAGE_STREET_APPROACH,city);
 assert.ok(route);
 assert.deepEqual(route.stop,g.GARAGE_STREET_APPROACH);
 const solids=[...nav.verseSolids(city),...g.GARAGE_WALLS,v.vehicleFootprint(g.GARAGE_BAYS[7].pose),v.vehicleFootprint(v.DRIVE_START)];
 const canStand=p=>nav.canWalkVerse(p,solids);
 const spot=g.garageVisitPoint(canStand);
 assert.ok(spot&&g.garageContains(spot)&&canStand(spot));
 const alternate=g.garageVisitPoint(p=>canStand(p)&&Math.hypot(p.x-spot.x,p.z-spot.z)>1);
 assert.ok(alternate&&canStand(alternate));
 assert.equal(g.garageVisitPoint(()=>false),null);
 assert.ok(v.vehicleBoardingPoint(g.GARAGE_BAYS[7].pose,city,[...g.GARAGE_WALLS,v.vehicleFootprint(v.DRIVE_START)]));
});
test('garage marker and controls are connected to the actual runtime status',()=>{
 const dir='src/components/city-v2/district/';
 const runtime=fs.readFileSync(dir+'DistrictWalkthrough.tsx','utf8');
 const atlas=fs.readFileSync(dir+'VerseLayoutMap.tsx','utf8');
 const hud=fs.readFileSync(dir+'VerseNavHud.tsx','utf8');
 assert.match(runtime,/setGarageStatus\(garage\?'ready':'blocked'\)/);
 assert.match(runtime,/setGarageStatus\('failed'\)/);
 assert.match(runtime,/garageVisitPoint\(p=>canWalkVerse\(p,walkSolids\(\)\)\)/);
 assert.match(runtime,/selectPin\(GARAGE_STREET_APPROACH\)/);
 assert.match(runtime,/Go to Imperial/);
 assert.match(runtime,/<VerseNavHud[^>]* garage=\{garageMap\}/);
 assert.match(runtime,/<VerseLayoutMap[^>]* garage=\{garageMap\}/);
 assert.match(atlas,/TROO Garage near TROO ID/);
 assert.match(hud,/<VerseLayoutMap atlas[^>]* garage=\{p.garage\}/);
});
