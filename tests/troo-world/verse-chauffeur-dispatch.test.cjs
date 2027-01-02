const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const ts=require('typescript');

require.extensions['.ts']=(mod,file)=>{
 mod._compile(ts.transpileModule(
  fs.readFileSync(file,'utf8'),
  {compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022
  }}
 ).outputText,file);
};

const root='../../src/lib/troo-world/';

const {
 beginChauffeurPickup,
 stepChauffeurDispatch,
 stopChauffeurDispatch
}=require(root+'verse-chauffeur-dispatch.ts');

const {
 initialChauffeurState
}=require(root+'verse-chauffeur.ts');

const {
 planChauffeurGarageDeparture,
 planChauffeurPickup
}=require(root+'verse-chauffeur-routing.ts');

const {
 GARAGE_BAYS,GARAGE_WALLS,GARAGE_ROADS
}=require(root+'troo-garage-geometry.ts');

const {
 canDriveAt,vehicleFootprint,vehicleBoardingPoint
}=require(root+'verse-vehicle.ts');

const {
 defaultVerseLayout
}=require(root+'verse-layout.ts');

const {streetAxes}=require(root+'verse-gps.ts');

const layout=defaultVerseLayout();
const car={...GARAGE_BAYS[7].pose};

const obstacles=[
 ...GARAGE_WALLS,
 vehicleFootprint(GARAGE_BAYS[0].pose)
];

let fixture;

function dispatchFixture(){
 if(fixture)return fixture;

 const departure=planChauffeurGarageDeparture(
  car,layout,obstacles
 );

 assert.ok(departure);

 const start={
  ...departure.segments.at(-1).end,
  speed:0,steer:0
 };

 const candidates=[];

 for(const street of streetAxes()){
  for(let t=street.min+8;t<street.max-8;t+=15){
   const point=street.axis==='x'
    ?{x:t,z:street.fixed}
    :{x:street.fixed,z:t};

   const d=Math.hypot(
    point.x-start.x,point.z-start.z
   );

   if(d<25||d>75)continue;

   const pose={
    ...point,
    yaw:street.axis==='x'?Math.PI/2:0,
    speed:0,steer:0
   };

   if(!canDriveAt(pose,[],obstacles))continue;

   const visitor=vehicleBoardingPoint(
    pose,layout,obstacles
   );

   if(visitor)candidates.push({visitor,d});
  }
 }

 candidates.sort((a,b)=>a.d-b.d);

 for(const {visitor} of candidates.slice(0,8)){
  if(!planChauffeurPickup(
   start,visitor,layout,obstacles
  ))continue;

  const request={
   source:'watch',
   approved:true,
   outdoors:true,
   available:true,
   visitor,
   vehicle:car,
   request:1
  };

  const dispatch=beginChauffeurPickup(
   initialChauffeurState(),
   request,layout,obstacles,true
  );

  if(dispatch){
   fixture={dispatch,request};
   return fixture;
  }
 }

 throw Error('No complete physical pickup route found');
}

test('complete journey starts at actual Imperial bay',()=>{
 const {dispatch}=dispatchFixture();

 assert.deepEqual(dispatch.car,car);
 assert.equal(dispatch.legs[0].kind,'garage');
 assert.equal(dispatch.legs[1].kind,'street');
 assert.equal(dispatch.lifecycle.phase,'driving-pickup');
});

test('continuous dispatch reaches verified passenger pickup',()=>{
 const {dispatch}=dispatchFixture();
 let current=dispatch,steps=0;

 while(
  current.lifecycle.phase==='driving-pickup'&&
  steps++<25000
 ){
  const prior=current.car;

  current=stepChauffeurDispatch(
   current,.05,obstacles
  );

  assert.ok(
   Math.hypot(
    current.car.x-prior.x,
    current.car.z-prior.z
   )<=.30
  );

  assert.ok(canDriveAt(
   current.car,[],obstacles,GARAGE_ROADS
  ));
 }

 assert.equal(
  current.lifecycle.phase,'parked-pickup'
 );

 assert.equal(current.car.speed,0);

 assert.ok(Math.hypot(
  current.car.x-current.lifecycle.stop.x,
  current.car.z-current.lifecycle.stop.z
 )<=.15);
});

test('unexpected obstruction stops autonomous dispatch',()=>{
 const {dispatch}=dispatchFixture();

 const blocked=stepChauffeurDispatch(
  dispatch,.05,[
   ...obstacles,
   {
    minX:car.x-1,maxX:car.x+1,
    minZ:car.z-1,maxZ:car.z+1
   }
  ]
 );

 assert.equal(blocked.lifecycle.phase,'blocked');
 assert.equal(blocked.car.speed,0);
 assert.equal(blocked.car.x,dispatch.car.x);
 assert.equal(blocked.car.z,dispatch.car.z);
});

test('dispatch cancellation preserves physical position',()=>{
 const {dispatch}=dispatchFixture();

 const stopped=stopChauffeurDispatch(dispatch);

 assert.equal(stopped.lifecycle.phase,'blocked');
 assert.equal(stopped.car.x,dispatch.car.x);
 assert.equal(stopped.car.z,dispatch.car.z);

 assert.equal(
  stepChauffeurDispatch(stopped,.05,obstacles),
  stopped
 );
});

test('watch authorization is still mandatory',()=>{
 const {request}=dispatchFixture();

 for(const override of [
  {source:'dashboard'},
  {approved:false},
  {available:false}
 ]){
  assert.equal(beginChauffeurPickup(
   initialChauffeurState(),
   {...request,...override},
   layout,obstacles,true
  ),null);
 }
});
