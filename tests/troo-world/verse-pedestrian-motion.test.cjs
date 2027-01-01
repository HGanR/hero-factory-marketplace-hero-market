const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');

const file='src/lib/troo-world/verse-pedestrian-motion.ts';

const compiled=ts.transpileModule(
 fs.readFileSync(file,'utf8'),
 {compilerOptions:{
  module:ts.ModuleKind.CommonJS,
  target:ts.ScriptTarget.ES2022
 }}
).outputText;

const mod={exports:{}};
new Function('module','exports',compiled)(mod,mod.exports);

const {
 initialPedestrianMotion,
 stepPedestrianMotion,
 PEDESTRIAN_MOTION
}=mod.exports;

const input={
 enabled:true,
 canJump:true,
 moving:false,
 runHeld:false,
 shiftHeld:false,
 jumpHeld:false,
 touchMoving:false
};

const step=(state,change={},dt=.02)=>
 stepPedestrianMotion(state,{...input,...change},dt);

test('pedestrian begins grounded',()=>{
 const r=step(initialPedestrianMotion());
 assert.equal(r.state.height,0);
 assert.equal(r.airborne,false);
 assert.equal(r.speedMultiplier,1);
});

test('jump has natural ascent and gravity-driven landing',()=>{
 let s=initialPedestrianMotion();
 let maximum=0;
 for(let i=0;i<100;i++){
  const r=step(s,{jumpHeld:i===0});
  s=r.state;
  maximum=Math.max(maximum,s.height);
 }
 assert.ok(maximum>.8 && maximum<.9);
 assert.equal(s.height,0);
 assert.equal(s.velocity,0);
});

test('holding jump cannot repeatedly launch avatar',()=>{
 let s=initialPedestrianMotion();
 for(let i=0;i<200;i++){
  s=step(s,{jumpHeld:true}).state;
 }
 assert.equal(s.height,0);
 assert.equal(s.velocity,0);
});

test('airborne jump requests cannot double jump',()=>{
 const s=step(initialPedestrianMotion(),{jumpHeld:true}).state;
 const released=step(s).state;
 const again=step(released,{jumpHeld:true}).state;
 assert.ok(again.velocity<released.velocity);
});

test('jump can be triggered again after landing and release',()=>{
 let s=step(initialPedestrianMotion(),{jumpHeld:true}).state;
 for(let i=0;i<100;i++)s=step(s).state;
 assert.equal(s.height,0);
 assert.equal(step(s,{jumpHeld:true}).airborne,true);
});

test('R toggles running without key-repeat changes',()=>{
 let r=step(initialPedestrianMotion(),{
  moving:true,runHeld:true
 });
 assert.equal(r.running,true);

 r=step(r.state,{moving:true,runHeld:true});
 assert.equal(r.running,true);

 r=step(r.state,{moving:true});
 assert.equal(r.running,true);

 r=step(r.state,{moving:true,runHeld:true});
 assert.equal(r.running,false);
});

test('existing Shift run remains supported',()=>{
 const r=step(initialPedestrianMotion(),{
  moving:true,shiftHeld:true
 });
 assert.equal(r.running,true);
 assert.equal(r.speedMultiplier,PEDESTRIAN_MOTION.runMultiplier);
});

test('mobile movement begins walking and becomes a sprint',()=>{
 let r=step(initialPedestrianMotion(),{
  moving:true,touchMoving:true
 },.1);

 assert.equal(r.running,false);

 for(let i=0;i<7;i++){
  r=step(r.state,{
   moving:true,touchMoving:true
  },.1);
 }

 assert.equal(r.running,true);

 r=step(r.state);
 assert.equal(r.running,false);
 assert.equal(r.state.touchSeconds,0);
});

test('stationary avatar cannot accumulate touch sprint time',()=>{
 let s=initialPedestrianMotion();

 for(let i=0;i<100;i++){
  s=step(s,{touchMoving:true}).state;
 }

 assert.equal(s.touchSeconds,0);
});

test('disabled movement clears run and jump state',()=>{
 const active=step(initialPedestrianMotion(),{
  moving:true,runHeld:true,jumpHeld:true
 }).state;

 const r=step(active,{enabled:false});

 assert.equal(r.running,false);
 assert.equal(r.airborne,false);
 assert.equal(r.state.runToggled,false);
 assert.equal(r.state.height,0);
});

test('restricted surfaces prevent jumping',()=>{
 const r=step(initialPedestrianMotion(),{
  canJump:false,jumpHeld:true
 });

 assert.equal(r.airborne,false);
 assert.equal(r.state.height,0);
});

test('invalid and large elapsed times remain bounded',()=>{
 const s=initialPedestrianMotion();

 assert.equal(
  step(s,{moving:true,touchMoving:true},NaN).state.touchSeconds,
  0
 );

 assert.equal(
  step(s,{moving:true,touchMoving:true},100).state.touchSeconds,
  PEDESTRIAN_MOTION.maximumStep
 );
});
