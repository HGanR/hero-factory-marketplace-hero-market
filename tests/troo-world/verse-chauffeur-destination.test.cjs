const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');

require.extensions['.ts']=(module,file)=>{
 const source=fs.readFileSync(file,'utf8');
 const compiled=ts.transpileModule(source,{
  compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022,
   esModuleInterop:true
  }
 }).outputText;
 module._compile(compiled,file);
};

const root=path.resolve(
 __dirname,'../../src/lib/troo-world'
);

const {
 beginChauffeurDestination,
 beginChauffeurSafeExit,
 stepChauffeurDispatch,
 stopChauffeurDispatch
}=require(path.join(
 root,'verse-chauffeur-dispatch.ts'
));

const {
 DRIVE_START,canDriveAt
}=require(path.join(root,'verse-vehicle.ts'));

const {
 defaultVerseLayout
}=require(path.join(root,'verse-layout.ts'));

const {
 gpsDestinations
}=require(path.join(root,'verse-gps.ts'));

const fixture=()=>({
 lifecycle:{
  phase:'awaiting-destination',
  request:42,
  stop:{x:DRIVE_START.x,z:DRIVE_START.z},
  passengerOnboard:true
 },
 car:{...DRIVE_START,speed:0,steer:0},
 legs:[],
 index:0,
 progress:{
  index:0,
  offset:0,
  speed:0,
  remaining:0,
  status:'arrived'
 },
 boarding:{x:DRIVE_START.x,z:DRIVE_START.z},
 visitor:{x:DRIVE_START.x,z:DRIVE_START.z},
 walkingDistance:0
});

let approvedJourney;

function journey(){
 if(approvedJourney)return approvedJourney;

 const layout=defaultVerseLayout();
 const start=fixture();

 for(const destination of gpsDestinations(layout)){
  const result=beginChauffeurDestination(
   start,destination.id,layout,[],destination.name
  );

  if(!result||result.progress.remaining<5)
   continue;

  approvedJourney=result;

  console.log(
   'Verified destination:',
   destination.id,
   'Distance:',
   result.progress.remaining.toFixed(1),'m'
  );

  return result;
 }

 assert.fail(
  'No real building destination passed physical service validation.'
 );
}

test('destination requires completed pickup and actual passenger occupancy',()=>{
 const layout=defaultVerseLayout();
 const start=fixture();

 assert.equal(beginChauffeurDestination({
  ...start,
  lifecycle:{
   ...start.lifecycle,
   passengerOnboard:false
  }
 },'sovereign',layout),null);

 assert.equal(beginChauffeurDestination({
  ...start,
  lifecycle:{
   ...start.lifecycle,
   phase:'returning-driver'
  }
 },'sovereign',layout),null);
});

test('moving Imperial cannot initiate a new destination',()=>{
 const start=fixture();

 assert.equal(beginChauffeurDestination({
  ...start,car:{...start.car,speed:3}
 },'sovereign',defaultVerseLayout()),null);
});

test('invalid destinations are rejected',()=>{
 assert.equal(
  beginChauffeurDestination(
   fixture(),'nonexistent-building',defaultVerseLayout()
  ),
  null
 );
});

test('actual destination requires physical rear-door clearance',()=>{
 const result=journey();

 assert.ok(result.service);
 assert.ok(result.boarding);
 assert.ok(result.lifecycle.passengerOnboard);

 assert.equal(
  result.lifecycle.phase,'driving-destination'
 );

 assert.equal(
  result.legs[0].plan.route.id,
  result.lifecycle.destination
 );

 assert.deepEqual(result.car,fixture().car);
});

test('onboard passenger pickup location does not obstruct vehicle departure',()=>{
 const result=journey();

 const next=stepChauffeurDispatch({
  ...result,
  visitor:{
   x:result.car.x,z:result.car.z
  }
 },.05,[]);

 assert.equal(
  next.lifecycle.phase,'driving-destination'
 );

 assert.notEqual(next.progress.status,'blocked');
});

test('chauffeur physically drives the passenger to the verified destination',()=>{
 let result=journey();
 let distance=0;
 let steps=0;

 while(
  result.lifecycle.phase==='driving-destination'&&
  steps++<20000
 ){
  const previous=result.car;

  result=stepChauffeurDispatch(result,.05,[]);

  const movement=Math.hypot(
   result.car.x-previous.x,
   result.car.z-previous.z
  );

  assert.ok(movement<.7,'Vehicle position jumped.');
  assert.ok(canDriveAt(result.car,[],[]));

  distance+=movement;
 }

 assert.equal(
  result.lifecycle.phase,'parked-destination'
 );

 assert.equal(result.car.speed,0);
 assert.ok(result.lifecycle.passengerOnboard);
 assert.ok(distance>5);

 assert.ok(
  Math.hypot(
   result.car.x-result.lifecycle.stop.x,
   result.car.z-result.lifecycle.stop.z
  )<=1.5
 );

 console.log(
  'Continuous passenger journey:',
  distance.toFixed(1),'m;',
  steps,'simulation steps'
 );
});

test('unexpected obstruction stops chauffeur without discarding passenger',()=>{
 const result=journey();

 const obstacle={
  minX:result.car.x-.7,
  maxX:result.car.x+.7,
  minZ:result.car.z-.7,
  maxZ:result.car.z+.7
 };

 const stopped=stepChauffeurDispatch(
  result,.05,[obstacle]
 );

 assert.equal(stopped.lifecycle.phase,'blocked');
 assert.equal(stopped.car.speed,0);
 assert.ok(stopped.lifecycle.passengerOnboard);
});

test('destination cancellation preserves actual vehicle position and passenger occupancy',()=>{
 const result=journey();

 const stopped=stopChauffeurDispatch(result);

 assert.equal(stopped.lifecycle.phase,'blocked');
 assert.equal(stopped.car.speed,0);
 assert.equal(stopped.car.x,result.car.x);
 assert.equal(stopped.car.z,result.car.z);
 assert.ok(stopped.lifecycle.passengerOnboard);
});


test('blocked passenger journey can be rerouted from its actual position',()=>{
 const stopped=stopChauffeurDispatch(journey());

 const recovered=beginChauffeurDestination(
  stopped,
  stopped.lifecycle.destination,
  defaultVerseLayout(),
  []
 );

 assert.ok(recovered);

 assert.equal(
  recovered.lifecycle.phase,'driving-destination'
 );

 assert.deepEqual(recovered.car,stopped.car);

 assert.ok(recovered.lifecycle.passengerOnboard);

 assert.equal(
  recovered.lifecycle.request,
  stopped.lifecycle.request
 );
});

test('blocked passenger can request a collision-checked physical exit',()=>{
 const stopped=stopChauffeurDispatch(journey());

 const planned=beginChauffeurSafeExit(
  stopped,defaultVerseLayout(),[]
 );

 assert.ok(planned);
 assert.ok(planned.service);
 assert.ok(planned.boarding);

 assert.equal(
  planned.lifecycle.phase,'parked-destination'
 );

 assert.deepEqual(planned.car,stopped.car);
 assert.ok(planned.lifecycle.passengerOnboard);

 assert.equal(planned.legs.length,0);
});

test('obstructed exit rejects unsafe door service',()=>{
 const stopped=stopChauffeurDispatch(journey());

 const obstacle={
  minX:stopped.car.x-5,
  maxX:stopped.car.x+5,
  minZ:stopped.car.z-5,
  maxZ:stopped.car.z+5
 };

 assert.equal(
  beginChauffeurSafeExit(
   stopped,defaultVerseLayout(),[obstacle]
  ),
  null
 );

 assert.equal(
  beginChauffeurDestination(
   stopped,
   stopped.lifecycle.destination,
   defaultVerseLayout(),
   [obstacle]
  ),
  null
 );
});

test('safe exit cannot initiate with a moving or unoccupied vehicle',()=>{
 const stopped=stopChauffeurDispatch(journey());

 assert.equal(
  beginChauffeurSafeExit({
   ...stopped,
   car:{...stopped.car,speed:1}
  },defaultVerseLayout(),[]),
  null
 );

 assert.equal(
  beginChauffeurSafeExit({
   ...stopped,
   lifecycle:{
    ...stopped.lifecycle,
    passengerOnboard:false
   }
  },defaultVerseLayout(),[]),
  null
 );
});
