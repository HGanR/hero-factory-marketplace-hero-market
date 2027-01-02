const test=require('node:test'),assert=require('node:assert/strict');
const {registerHooks}=require('node:module');
const hook=registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&!/\.[a-z]+$/.test(s))return n(s+'.ts',c);throw e}}});
const d=require('../../src/lib/troo-world/verse-security-dispatch.ts');
const {defaultVerseLayout}=require('../../src/lib/troo-world/verse-layout.ts');
const g=require('../../src/lib/troo-world/troo-garage-geometry.ts');
const {personalSuvGarageSpawn}=require('../../src/lib/troo-world/verse-member-fleet.ts');
const {vehicleFootprint}=require('../../src/lib/troo-world/verse-vehicle.ts');
const {convoyCameraPose,smoothConvoyCamera}=require('../../src/lib/troo-world/verse-convoy-camera.ts');
hook.deregister();
const layout=defaultVerseLayout();
const obstacles=[...g.GARAGE_WALLS,vehicleFootprint(g.GARAGE_BAYS[6].pose),vehicleFootprint(g.GARAGE_BAYS[7].pose)];
const rect=p=>({minX:p.x-.65,maxX:p.x+.65,minZ:p.z-.65,maxZ:p.z+.65});
const detail=s=>[vehicleFootprint(s.car),...d.securityDoorSolids(s),...(!d.securityOccupied(s)?[rect(s.escort.ace),rect(s.escort.brent)]:[])];
test('personal SUV uses TG-07 only when unoccupied; both Sentinel teams reserve distinct bays',()=>{
 assert.equal(g.parkedGarageBay(personalSuvGarageSpawn(g.GARAGE_WALLS)).id,'TG-07');
 assert.equal(personalSuvGarageSpawn(obstacles),null);
 const primary=d.createSecurityDispatch(layout,obstacles);
 assert(primary);
 const support=d.createSecurityDispatch(layout,[...obstacles,...detail(primary)],'support');assert(support);
 const bays=[primary,support].map(s=>g.parkedGarageBay(s.home).id);
 assert.equal(new Set([...bays,'TG-07','TG-08']).size,4);
 assert.equal(support.formationDepth,3);assert.equal(support.convoyGap,23);
});
test('camera tracks actual nearby cars and interpolates without snapping',()=>{
 const lead={x:42,z:75,yaw:0,speed:3,steer:0};
 const a=convoyCameraPose(lead,[]);
 const b=convoyCameraPose(lead,[{...lead,z:63},{...lead,z:52}]);
 assert(b.target.z<lead.z);assert(b.eye.y>a.eye.y);
 assert.deepEqual(convoyCameraPose(lead,[{...lead,z:500}]),a);
 const c=smoothConvoyCamera(a,b,.05);
 assert(c.target.z<a.target.z&&c.target.z>b.target.z);
 for(const p of [c.eye,c.target])assert(Object.values(p).every(Number.isFinite));
});
test('both teams dispatch from separate bays and escort the same visitor without teleporting',()=>{
 const visitor={x:34,z:58,yaw:0,grounded:true},auth={source:'watch',approvedMember:true,assetsReady:true,onFoot:true};
 let a=d.createSecurityDispatch(layout,obstacles),b=d.createSecurityDispatch(layout,[...obstacles,...detail(a)],'support');
 a=d.summonSecurity(a,auth,visitor);b=d.summonSecurity(b,auth,visitor);
 const move=(before,after)=>assert(Math.hypot(before.car.x-after.car.x,before.car.z-after.car.z)<=.56);
 for(let i=0;i<3000;i++){
  let n=d.stepSecurityDispatch(a,visitor,.1,layout,[...obstacles,...detail(b)]);move(a,n);a=n;
  if(!(b.phase==='boarding'&&g.garageContains(b.car)&&d.securityActive(a)&&g.garageContains(a.car))){
   n=d.stepSecurityDispatch(b,visitor,.1,layout,[...obstacles,...detail(a)]);move(b,n);b=n;
  }
  if(a.escort.phase==='escorting'&&b.escort.phase==='escorting')break;
 }
 assert.equal(a.phase,'escorting');assert.equal(b.phase,'escorting');assert.equal(b.escort.phase,'escorting');
 const lead={x:42,z:75,yaw:0,speed:0,steer:0},startA={...a.car},startB={...b.car};
 const phases=[new Set(),new Set()];
 for(let i=0;i<1500;i++){
  if(i>100&&i<240){lead.z+=.12;lead.speed=1.2;}else lead.speed=0;
  const v={...lead,grounded:false},road=[...obstacles,vehicleFootprint(lead)];
  let n=d.stepSecurityDispatch(a,v,.1,layout,[...road,...detail(b)],lead);move(a,n);a=n;phases[0].add(a.phase);
  n=d.stepSecurityDispatch(b,v,.1,layout,[...road,...detail(a)],lead);move(b,n);b=n;phases[1].add(b.phase);
 }
 assert(phases[0].has('convoy'));assert(phases[1].has('convoy'));
 assert(Math.hypot(a.car.x-startA.x,a.car.z-startA.z)>3);assert(Math.hypot(b.car.x-startB.x,b.car.z-startB.z)>3);
 const arrived={x:34,z:lead.z,yaw:0,grounded:true};
 for(let i=0;i<2000;i++){
  a=d.stepSecurityDispatch(a,arrived,.1,layout,[...obstacles,...detail(b)]);
  b=d.stepSecurityDispatch(b,arrived,.1,layout,[...obstacles,...detail(a)]);
  if(a.phase==='escorting'&&a.escort.phase==='escorting'&&b.phase==='escorting'&&b.escort.phase==='escorting')break;
 }
 assert.equal(a.phase,'escorting');assert.equal(b.phase,'escorting');
 a=d.dismissSecurity(a,auth,a.requestId);b=d.dismissSecurity(b,auth,b.requestId);
 for(let i=0;i<4000;i++){
  a=d.stepSecurityDispatch(a,arrived,.1,layout,[...obstacles,...detail(b)]);
  b=d.stepSecurityDispatch(b,arrived,.1,layout,[...obstacles,...detail(a)]);
  if(a.phase==='standby'&&b.phase==='standby')break;
 }
 assert.equal(a.phase,'standby');assert.equal(b.phase,'standby');
});
test('both secondary guards contain embedded walk and run clips, including both foot and toe bones',()=>{
 const fs=require('node:fs'),path=require('node:path');
 for(const id of ['carl','dom']){
  const b=fs.readFileSync(path.join(__dirname,'../../public/troo-verse/security/'+id+'-bodyguard.glb'));
  assert.equal(b.readUInt32LE(0),0x46546c67);assert.equal(b.length,b.readUInt32LE(8));
  const doc=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString());
  assert.equal(doc.skins[0].joints.length,52);
  assert.deepEqual(doc.animations.map(a=>a.name),['Walking','Running']);
  assert(doc.animations.every(a=>a.channels.length===156));
  for(const bone of ['LeftFoot','RightFoot','LeftToeBase','RightToeBase'])assert(doc.nodes.some(n=>n.name==='mixamorig:'+bone));
  assert(b.length<20*1024*1024);
 }
});
