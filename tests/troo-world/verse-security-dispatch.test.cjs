const test=require('node:test'),assert=require('node:assert/strict');
const {registerHooks}=require('node:module');
const hook=registerHooks({resolve(spec,ctx,next){try{return next(spec,ctx)}catch(e){if(spec.startsWith('.')&&!/\.[a-z]+$/.test(spec))return next(spec+'.ts',ctx);throw e}}});
const d=require('../../src/lib/troo-world/verse-security-dispatch.ts');
const {defaultVerseLayout}=require('../../src/lib/troo-world/verse-layout.ts');
const g=require('../../src/lib/troo-world/troo-garage-geometry.ts');
const {SPAWN}=require('../../src/lib/troo-world/district-layout.ts');
const {vehicleFootprint,DRIVE_START,canDriveAt}=require('../../src/lib/troo-world/verse-vehicle.ts');
hook.deregister();
const layout=defaultVerseLayout(),solids=[...g.GARAGE_WALLS,vehicleFootprint(g.GARAGE_BAYS[7].pose),vehicleFootprint(DRIVE_START)];
const auth={source:'watch',approvedMember:true,assetsReady:true,onFoot:true};
const visitor={x:34,z:58,yaw:0,grounded:true};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
test('approved watch authorization, independent Sentinel reserved garage bay',()=>{
 const s=d.createSecurityDispatch(layout,solids);assert(s);
 assert.notEqual(g.parkedGarageBay(s.car).id,'TG-08');
 assert.equal(d.summonSecurity(s,{...auth,approvedMember:false},visitor),s);
 assert.equal(d.summonSecurity(s,auth,{...visitor,grounded:false}),s);
 const next=d.summonSecurity(s,auth,visitor);
 assert.equal(next.phase,'boarding');assert.equal(d.dismissSecurity(next,auth,999),next);
});
test('board, drive, exit, continuously escort, dismiss, reboard and return to garage',()=>{
 let s=d.createSecurityDispatch(layout,solids);const home=s.home;
 s=d.summonSecurity(s,auth,visitor);
 const phases=new Set();let dismissed=false,escortFrames=0,driven=0;
 for(let i=0;i<2800;i++){
  const before=s;
  s=d.stepSecurityDispatch(s,visitor,.1,layout,solids);
  phases.add(s.phase);
  const travel=dist(before.car,s.car);driven+=travel;
  assert(travel<=.56,'vehicle never teleports');
  if(travel>.001){assert(d.securityOccupied(before)||d.securityOccupied(s));assert(canDriveAt(s.car,[],solids,g.GARAGE_ROADS));}
  if(s.phase==='escorting'&&s.escort.phase==='escorting'){
   escortFrames++;
   if(escortFrames===30){s=d.dismissSecurity(s,auth,s.requestId);dismissed=true;}
  }
  if(s.phase==='standby')break;
 }
 assert(dismissed);assert(driven>30);
 for(const phase of ['boarding','entering','outbound','exiting','escorting','recall','returning','unloading','standby'])assert(phases.has(phase),phase);
 assert.equal(s.phase,'standby');assert.equal(g.parkedGarageBay(s.car).id,g.parkedGarageBay(home).id);
});

test('normal world spawn and membership revocation safely return the team',()=>{
 let s=d.createSecurityDispatch(layout,solids);const home=s.home,v={...SPAWN,grounded:true};
 s=d.summonSecurity(s,auth,v);
 let revoked=false;
 for(let i=0;i<2800;i++){
  s=d.stepSecurityDispatch(s,v,.1,layout,solids);
  if(s.phase==='escorting'&&s.escort.phase==='escorting'&&!revoked){
   s=d.recallSecurity(s);revoked=true;
  }
  if(s.phase==='standby')break;
 }
 assert(revoked);assert.equal(s.phase,'standby');
 assert.equal(g.parkedGarageBay(s.car).id,g.parkedGarageBay(home).id);
});
test('blocked exit never releases guards into an occupied door area',()=>{
 const s=d.createSecurityDispatch(layout,solids);
 const occupied={...s,phase:'entering',elapsed:.65};
 const blocked=[...solids,{minX:s.car.x-5,maxX:s.car.x+5,minZ:s.car.z-5,maxZ:s.car.z+5}];
 assert.equal(d.stepSecurityDispatch(occupied,visitor,.1,layout,blocked),occupied);
});

test('outward door sweep is blocked even if outside boarding positions remain clear',()=>{
 const s=d.createSecurityDispatch(layout,solids);
 const {x,z,yaw}=s.car;
 const a=.75,p={x:x+1.7*Math.cos(yaw)+a*Math.sin(yaw),z:z-1.7*Math.sin(yaw)+a*Math.cos(yaw)};
 const obstruction={minX:p.x-.1,maxX:p.x+.1,minZ:p.z-.1,maxZ:p.z+.1};
 assert.equal(d.securityDoors(s.car,[...solids,obstruction],layout),null);
 const base={...s,phase:'exiting',elapsed:1.2};
 assert(d.securityDoorSolids(base).length>0);
 assert.equal(d.securityDoorSolids({...base,phase:'outbound'}).length,0);
});

test('standby security faces garage street rather than the parked SUV heading',()=>{
 const s=d.createSecurityDispatch(layout,solids);
 assert.equal(s.escort.ace.yaw,g.TROO_GARAGE_SITE.yaw);
 assert.equal(s.escort.brent.yaw,g.TROO_GARAGE_SITE.yaw);
 assert.notEqual(s.car.yaw,s.escort.ace.yaw);
});

test('active escort reboards and follows an Imperial, then resumes foot escort',()=>{
 let s=d.summonSecurity(d.createSecurityDispatch(layout,solids),auth,visitor);
 for(let i=0;i<1600&&s.escort.phase!=='escorting';i++)s=d.stepSecurityDispatch(s,visitor,.1,layout,solids);
 assert.equal(s.phase,'escorting');
 const request=s.requestId,lead={x:42,z:75,yaw:0,speed:0,steer:0};
 let phases=new Set(),moved=0;
 for(let i=0;i<1500;i++){
  const before=s;
  if(i>100&&i<240){lead.z+=.12;lead.speed=1.2;}else lead.speed=0;
  const obs=[...solids,vehicleFootprint(lead)];
  s=d.stepSecurityDispatch(s,{...lead,grounded:false},.1,layout,obs,lead);
  phases.add(s.phase);moved+=dist(before.car,s.car);
  assert(dist(before.car,s.car)<=.56);
  assert.equal(s.requestId,request);
  if(s.phase==='convoy'&&i>240&&dist(s.car,lead)<14&&Math.abs(s.car.speed)<.01)break;
 }
 assert(phases.has('boarding')&&phases.has('entering')&&phases.has('convoy'));
 assert(moved>15);assert(dist(s.car,lead)<16);
 const pedestrian={x:34,z:lead.z,yaw:0,grounded:true};
 for(let i=0;i<1600;i++){
  s=d.stepSecurityDispatch(s,pedestrian,.1,layout,[...solids,vehicleFootprint(lead)]);
  if(s.phase==='escorting'&&s.escort.phase==='escorting')break;
 }
 assert.equal(s.phase,'escorting');assert.equal(s.escort.phase,'escorting');assert.equal(s.requestId,request);
});

test('approved member enters actual rear door, Ace drives, early exit brakes, foot escort resumes',()=>{
 let s=d.createSecurityDispatch(layout,solids);
 let v={...d.sentinelRearBoardingPoint(s.car,layout,solids),yaw:0,grounded:true};
 assert(d.canBoardSentinel(s,v,layout,solids));
 assert.equal(d.requestSentinelRide(s,false,v,layout,solids),s);
 s=d.requestSentinelRide(s,true,v,layout,solids);
 const session=s.requestId;
 const phases=new Set();
 for(let i=0;i<500;i++){s=d.stepSecurityDispatch(s,v,.1,layout,solids);phases.add(s.phase);if(s.phase==='ride-ready')break;}
 assert(phases.has('entering')&&phases.has('ride-board'));assert.equal(s.phase,'ride-ready');assert(d.securityOccupied(s));
 const target={x:42,z:90};s=d.chooseSentinelDestination(s,target,layout,solids);assert.equal(s.phase,'ride-driving');
 let traveled=0,requested=false;
 for(let i=0;i<1500;i++){
  const old=s;
  s=d.stepSecurityDispatch(s,v,.1,layout,solids);
  traveled+=dist(old.car,s.car);assert(dist(old.car,s.car)<=.56);
  if(!requested&&traveled>32){s=d.requestSentinelExit(s,layout,solids);requested=true;}
  if(old.phase==='ride-exit'&&s.phase==='exiting')v={...old.ride.point,yaw:0,grounded:true};
  if(s.phase==='escorting'&&s.escort.phase==='escorting')break;
 }
 assert(requested);assert.equal(s.phase,'escorting');assert.equal(s.escort.phase,'escorting');
 assert.equal(s.requestId,session);assert.equal(s.ride,undefined);assert(traveled>32);
});
