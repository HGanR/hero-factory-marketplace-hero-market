const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.resolve(
 'src/lib/troo-world/verse-chauffeur.ts'
);

const source = ts.transpileModule(
 fs.readFileSync(filename,'utf8'),
 {
  compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022
  }
 }
).outputText;

const loaded = new Module(filename,module);
loaded.filename=filename;
loaded._compile(source,filename);

const {
 initialChauffeurState,
 requestImperialPickup,
 advanceChauffeur
}=loaded.exports;

const car={x:20,z:30,yaw:0,speed:0,steer:0};

const request={
 source:'watch',
 approved:true,
 outdoors:true,
 available:true,
 visitor:{x:24,z:30},
 vehicle:car,
 request:1
};

function dispatch(){
 return requestImperialPickup(
  initialChauffeurState(),request
 );
}

function event(state,type,vehicle=car,extra={}){
 return advanceChauffeur(state,{
  request:1,type,vehicle,...extra
 });
}

test('only approved smartwatch summons are accepted',()=>{
 for(const override of [
  {source:'dashboard'},
  {source:'map'},
  {approved:false},
  {outdoors:false},
  {available:false},
  {vehicle:{...car,speed:5}}
 ]){
  const initial=initialChauffeurState();
  assert.equal(
   requestImperialPickup(initial,{...request,...override}),
   initial
  );
 }

 assert.equal(dispatch().phase,'planning-pickup');
});

test('duplicate service request is rejected',()=>{
 const state=dispatch();
 assert.equal(
  requestImperialPickup(state,{...request,request:2}),
  state
 );
});

test('arrival requires actual position and stopped vehicle',()=>{
 const state=event(dispatch(),'route-ready',car,{
  target:{x:car.x,z:car.z}
 });

 assert.equal(state.phase,'driving-pickup');

 assert.equal(event(state,'arrived',{...car,x:40}),state);
 assert.equal(event(state,'arrived',{...car,speed:3}),state);
 assert.equal(event(state,'arrived').phase,'parked-pickup');
});

test('door service cannot proceed away from pickup',()=>{
 let state=event(dispatch(),'route-ready',car,{
  target:{x:car.x,z:car.z}
 });

 state=event(state,'arrived');

 const actions=[
  ['driver-exited','walking-to-door'],
  ['door-reached','opening-door'],
  ['door-opened','awaiting-passenger'],
  ['passenger-boarded','closing-door'],
  ['door-closed','returning-driver'],
  ['driver-boarded','awaiting-destination']
 ];

 for(const [action,phase] of actions){
  assert.equal(
   event(state,action,{...car,x:car.x+10}),state
  );

  assert.equal(
   event(state,action,{...car,speed:2}),state
  );

  state=event(state,action);
  assert.equal(state.phase,phase);
 }

 assert.equal(state.passengerOnboard,true);
});

test('destination cannot be selected before passenger boarding',()=>{
 const state=dispatch();

 assert.equal(
  event(state,'destination-selected',car,{
   destination:'sovereign'
  }),state
 );
});

test('stale service events cannot alter active request',()=>{
 const state=dispatch();

 assert.equal(
  advanceChauffeur(state,{
   request:99,
   type:'stop-requested',
   vehicle:car
  }),state
 );
});
