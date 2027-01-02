const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');

require.extensions['.ts']=(module,file)=>{
 module._compile(ts.transpileModule(
  fs.readFileSync(file,'utf8'),
  {compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022
  }}
 ).outputText,file);
};

const {
 planChauffeurWalking,
 startChauffeurWalk,
 stepChauffeurWalk,
 chauffeurDoorClear,
 imperialServicePoint
}=require(
 '../../src/lib/troo-world/verse-chauffeur-walking.ts'
);

const car={x:0,z:0,yaw:0,speed:0,steer:0};
const clear=()=>true;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

test('same-side passenger uses the rear driver-side door',()=>{
 const plan=planChauffeurWalking(
  car,{x:2.3,z:-1},clear
 );

 assert(plan);
 assert.equal(plan.passengerDoor,'RL');
 assert.equal(plan.outbound.length,2);
});

test('opposite-side pickup walks around the actual car',()=>{
 const plan=planChauffeurWalking(
  car,{x:-2.3,z:-1},clear
 );

 assert(plan);
 assert.equal(plan.passengerDoor,'RR');
 assert(plan.outbound.some(p=>p.z<=-3.3));
});

test('obstructed rear route selects the front route',()=>{
 const plan=planChauffeurWalking(
  car,{x:-2.3,z:-1},
  p=>!(p.z<-3.05&&Math.abs(p.x)<.8)
 );

 assert(plan);
 assert(plan.outbound.some(p=>p.z>=3.3));
});

test('blocked front and rear routes reject service',()=>{
 const plan=planChauffeurWalking(
  car,{x:-2.3,z:-1},
  p=>!(Math.abs(p.z)>3.05&&Math.abs(p.x)<.8)
 );

 assert.equal(plan,null);
});

test('obstructions within real door swing reject opening',()=>{
 assert(chauffeurDoorClear(car,'FL',clear));

 assert(!chauffeurDoorClear(
  car,'FL',
  p=>distance(p,{x:1.6,z:.5})>.3
 ));
});

test('walking cannot start from an unrelated position',()=>{
 const plan=planChauffeurWalking(
  car,{x:-2.3,z:-1},clear
 );

 assert.equal(startChauffeurWalk(
  plan,'outbound',{x:100,z:100}
 ),null);
});

test('Camille continuously walks to the door and returns',()=>{
 const plan=planChauffeurWalking(
  car,{x:-2.3,z:-1},clear
 );

 let walk=startChauffeurWalk(
  plan,'outbound',plan.driverHold
 );

 for(let i=0;i<1500&&walk.status==='walking';i++){
  const previous=walk.position;

  walk=stepChauffeurWalk(walk,car,.016,clear);

  assert(distance(previous,walk.position)<.022);

  assert(
   Math.abs(walk.position.x)>=1.43||
   Math.abs(walk.position.z)>=3.15
  );
 }

 assert.equal(walk.status,'arrived');
 assert(distance(walk.position,plan.passengerHold)<.001);

 walk=startChauffeurWalk(
  plan,'return',walk.position
 );

 for(let i=0;i<1500&&walk.status==='walking';i++){
  walk=stepChauffeurWalk(walk,car,.016,clear);
 }

 assert.equal(walk.status,'arrived');
 assert(distance(walk.position,plan.driverHold)<.001);
});

test('unexpected pedestrian obstacle stops walking',()=>{
 const plan=planChauffeurWalking(
  car,{x:-2.3,z:-1},clear
 );

 let walk=startChauffeurWalk(
  plan,'outbound',plan.driverHold
 );

 const obstruction={x:1.65,z:-1.5};

 for(let i=0;i<1500&&walk.status==='walking';i++){
  walk=stepChauffeurWalk(
   walk,car,.016,
   p=>distance(p,obstruction)>.4
  );
 }

 assert.equal(walk.status,'blocked');
 assert(distance(walk.position,obstruction)>.4);
 assert.equal(walk.speed,0);
});

test('moving or displaced Imperial suspends service',()=>{
 assert.equal(planChauffeurWalking(
  {...car,speed:1},{x:2.3,z:-1},clear
 ),null);

 const plan=planChauffeurWalking(
  car,{x:2.3,z:-1},clear
 );

 const walk=startChauffeurWalk(
  plan,'outbound',plan.driverHold
 );

 assert.equal(stepChauffeurWalk(
  walk,{...car,speed:1},.016,clear
 ).status,'blocked');

 assert.equal(stepChauffeurWalk(
  walk,{...car,x:.1},.016,clear
 ).status,'blocked');
});

test('service follows the actual Imperial heading',()=>{
 const rotated={
  ...car,x:32,z:17,yaw:Math.PI/2
 };

 const boarding=imperialServicePoint(
  rotated,-2.3,-1
 );

 const plan=planChauffeurWalking(
  rotated,boarding,clear
 );

 assert(plan);
 assert.equal(plan.passengerDoor,'RR');

 assert(distance(
  plan.passengerBoarding,
  imperialServicePoint(rotated,-2.53,-.85)
 )<.001);
});
