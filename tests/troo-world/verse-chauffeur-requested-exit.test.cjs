const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');

require.extensions['.ts']=(module,filename)=>{
 module._compile(
  ts.transpileModule(
   fs.readFileSync(filename,'utf8'),
   {
    compilerOptions:{
     module:ts.ModuleKind.CommonJS,
     target:ts.ScriptTarget.ES2022,
     esModuleInterop:true
    }
   }
  ).outputText,
  filename
 );
};

const {planChauffeurRequestedExit}=require(
 '../../src/lib/troo-world/verse-chauffeur-dispatch.ts'
);

const {defaultVerseLayout}=require(
 '../../src/lib/troo-world/verse-layout.ts'
);

const {streetAxes}=require(
 '../../src/lib/troo-world/verse-gps.ts'
);

const layout=defaultVerseLayout();

function fixture(){
 for(const street of streetAxes()){
  for(let t=street.min+8;t<street.max-8;t+=5){
   for(const direction of [0,Math.PI]){
    const car={
     x:street.axis==='x'?t:street.fixed,
     z:street.axis==='x'?street.fixed:t,
     yaw:(street.axis==='x'?Math.PI/2:0)+direction,
     speed:3,
     steer:0
    };

    const dispatch={
     lifecycle:{
      phase:'driving-destination',
      request:1,
      passengerOnboard:true
     },
     car,
     legs:[],
     index:0,
     progress:{
      index:0,
      offset:0,
      speed:3,
      remaining:20,
      status:'driving'
     },
     boarding:{x:car.x,z:car.z},
     visitor:{x:car.x,z:car.z},
     walkingDistance:0
    };

    const result=planChauffeurRequestedExit(
     dispatch,layout
    );

    if(result?.service)return {dispatch,result};
   }
  }
 }

 throw Error('No verified roadside exit fixture found.');
}

test('passenger can request exit during a journey',()=>{
 const {dispatch,result}=fixture();

 assert.equal(dispatch.car.speed,3);
 assert.equal(result.car.speed,0);
 assert.equal(result.car.x,dispatch.car.x);
 assert.equal(result.car.z,dispatch.car.z);
 assert.equal(result.lifecycle.phase,'parked-destination');
 assert.equal(result.lifecycle.passengerOnboard,true);
 assert.ok(result.service);
});

test('obstructed exit preserves actual moving vehicle',()=>{
 const {dispatch}=fixture();

 const obstacle={
  minX:dispatch.car.x-10,
  maxX:dispatch.car.x+10,
  minZ:dispatch.car.z-10,
  maxZ:dispatch.car.z+10
 };

 assert.equal(
  planChauffeurRequestedExit(
   dispatch,layout,[obstacle]
  ),
  null
 );

 assert.equal(dispatch.car.speed,3);
});

test('exit request requires actual passenger occupancy',()=>{
 const {dispatch}=fixture();

 assert.equal(
  planChauffeurRequestedExit({
   ...dispatch,
   lifecycle:{
    ...dispatch.lifecycle,
    passengerOnboard:false
   }
  },layout),
  null
 );
});
