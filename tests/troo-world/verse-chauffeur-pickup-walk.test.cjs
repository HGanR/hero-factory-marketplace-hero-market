const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');

const filename=path.resolve(
 'src/lib/troo-world/verse-chauffeur-pickup-walk.ts'
);

const compiled=ts.transpileModule(
 fs.readFileSync(filename,'utf8'),
 {
  compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022
  }
 }
).outputText;

const exported={};

new Function('exports',compiled)(exported);

const {planChauffeurPickupWalk}=exported;

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

test('direct pickup walking route stays direct',()=>{
 const route=planChauffeurPickupWalk(
  {x:0,z:0},{x:10,z:0},()=>true
 );

 assert.ok(route);
 assert.equal(route.distance,10);
 assert.equal(route.points.length,2);
});

test('pickup finds a physical walking detour around a wall',()=>{
 const canWalk=p=>!(
  p.x>=4&&p.x<=6&&Math.abs(p.z)<=3
 );

 const route=planChauffeurPickupWalk(
  {x:0,z:0},{x:10,z:0},canWalk
 );

 assert.ok(route);
 assert.ok(route.distance>10);
 assert.ok(route.points.length>2);

 for(let i=1;i<route.points.length;i++){
  const a=route.points[i-1];
  const b=route.points[i];
  const steps=Math.ceil(distance(a,b)/.1);

  for(let n=0;n<=steps;n++){
   const t=n/steps;

   assert.ok(canWalk({
    x:a.x+(b.x-a.x)*t,
    z:a.z+(b.z-a.z)*t
   }));
  }
 }
});

test('impassable wall is never crossed',()=>{
 const route=planChauffeurPickupWalk(
  {x:0,z:0},
  {x:10,z:0},
  p=>p.x<4||p.x>6,
  30
 );

 assert.equal(route,null);
});

test('pickup walking distance remains bounded',()=>{
 assert.equal(
  planChauffeurPickupWalk(
   {x:0,z:0},{x:80,z:0},()=>true,75
  ),
  null
 );
});

test('blocked and invalid endpoints are rejected',()=>{
 assert.equal(
  planChauffeurPickupWalk(
   {x:0,z:0},{x:10,z:0},
   p=>p.x<9
  ),
  null
 );

 assert.equal(
  planChauffeurPickupWalk(
   {x:NaN,z:0},{x:10,z:0},()=>true
  ),
  null
 );
});
