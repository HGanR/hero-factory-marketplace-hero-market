const {test}=require('node:test');const assert=require('node:assert/strict');const ts=require('typescript');const fs=require('node:fs');
function load(file,deps={}){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,k=>deps[k]??require(k));return m.exports;}
const layout=load('src/lib/troo-world/district-layout.ts');const expansion=load('src/lib/troo-world/verse-expansion.ts');const nav=load('src/lib/troo-world/verse-navigation.ts',{'./district-layout':layout,'./verse-expansion':expansion});const v=load('src/lib/troo-world/verse-vehicle.ts',{'./district-layout':layout,'./verse-navigation':nav});const {inspectExpansionGlb}=expansion;
test('signed-in visitor near stationary SUV is eligible; guest, distant or moving vehicle is not',()=>{const p={x:8.5,z:30};assert.ok(v.canEnterVehicle(p,v.DRIVE_START,true));assert.ok(!v.canEnterVehicle(p,v.DRIVE_START,false));assert.ok(!v.canEnterVehicle({x:8.5,z:50},v.DRIVE_START,true));assert.ok(!v.canEnterVehicle(p,{...v.DRIVE_START,speed:1},true));});
test('whole vehicle footprint stays on road and avoids parked cars and pedestrians while allowing intersections',()=>{assert.ok(v.canDriveAt(v.DRIVE_START));assert.ok(!v.canDriveAt({...v.DRIVE_START,x:6}));assert.ok(v.canDriveAt({...v.DRIVE_START,z:-23}));assert.ok(!v.canDriveAt({...v.DRIVE_START,x:-4.45,z:22}));assert.ok(!v.canDriveAt(v.DRIVE_START,[{x:4.45,z:32}]));assert.ok(!v.canDriveAt({...v.DRIVE_START,x:NaN}));for(const turn of [-1,0,1]){let p=v.DRIVE_START;for(let i=0;i<1000;i++){p=v.stepVehicle(p,1,turn,.06);assert.ok(v.canDriveAt(p));assert.ok(Math.abs(p.speed)<=10);}}});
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
 assert.ok(car.yaw>=Math.PI*1.5-.02,'turn passes original intersection');assert.ok(car.x<-5);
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
 for(const item of expansion.POPULATED_ASSETS){const parcel=expansion.PARCELS.find(p=>p.id===item.id),bounds=nav.EXPANSION_MODEL_BOUNDS[item.id];assert.ok(bounds,item.id);const dest=nav.parcelArrival(parcel);assert.ok(dest,item.id);assert.ok(nav.canWalkVerse(dest));assert.ok(!nav.canWalkVerse({x:(bounds.minX+bounds.maxX)/2,z:(bounds.minZ+bounds.maxZ)/2}),item.id);}
 let p={x:0,z:-35};const solids=v.walkingSolidsWithVehicle(v.DRIVE_START);
 for(let i=0;i<100;i++)p=nav.moveVerseWalker(p,1,0,solids);assert.ok(p.x>95,'walk beyond former district boundary');
 // At x42 the eastern avenue provides continuous walking access to Smart Trust's street.
 for(let z=-98;z<=220;z+=1)assert.ok(nav.canWalkVerse({x:42,z},solids));
 const outward=nav.moveVerseWalker({x:204,z:220},2,0,solids);assert.ok(outward.x<205);
});
