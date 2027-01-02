const test=require('node:test'),assert=require('node:assert/strict');
const {createSecurityEscort,beginSecurityEscort,dismissSecurityEscort,stepSecurityEscort}=require('../../src/lib/troo-world/verse-security-escort.ts');
const pose=(x,z)=>({x,z,yaw:0,motion:'idle'});
const point=(x,z,yaw=0)=>({x,z,yaw,grounded:true});
const auth={source:'watch',approvedMember:true,assetsReady:true,onFoot:true};
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function start(v=point(0,0)){return beginSecurityEscort(createSecurityEscort(pose(-4,-6),pose(4,-6)),auth,v);}
const open=()=>true;
function step(s,v,fn=open,n=120){for(let i=0;i<n;i++)s=stepSecurityEscort(s,v,.05,fn);return s;}
test('watch and approved membership required',()=>{
 const s=createSecurityEscort(pose(-4,-6),pose(4,-6));
 for(const change of [{source:'keyboard'},{approvedMember:false},{onFoot:false},{assetsReady:false}])
  assert.equal(beginSecurityEscort(s,{...auth,...change},point(0,0)),s);
 assert.equal(beginSecurityEscort(s,auth,{...point(0,0),grounded:false}),s);
 assert.equal(beginSecurityEscort(s,auth,point(0,0)).phase,'approaching');
});
test('guards walk and run continuously into opposite-side formation',()=>{
 const visitor=point(0,0);let s=start(visitor);
 let seen=new Set();
 for(let i=0;i<180;i++){const n=stepSecurityEscort(s,visitor,.05,open);
 for(const id of ['ace','brent']){assert.ok(dist(n[id],s[id])<=7.4*.05+1e-8);seen.add(n[id].motion);}
 assert.ok(dist(n.ace,n.brent)>=1.05-1e-8);s=n;}
 assert.equal(s.phase,'escorting');assert.ok(s.ace.x>1&&s.brent.x<-1);
 assert.ok(seen.has('run')&&seen.has('walk')&&seen.has('idle'));
});
test('follows continuous walking then sprinting, keeping distance and identity',()=>{
 let visitor=point(0,0),s=step(start(),visitor),ran=false;
 for(let i=0;i<240;i++){
  visitor=point(0,visitor.z+.05*(i<120?3.7:6.5));
  const n=stepSecurityEscort(s,visitor,.05,open);
  for(const id of ['ace','brent']){
   assert.ok(dist(n[id],s[id])<=7.4*.05+1e-8,'no teleport');
   assert.ok(dist(n[id],visitor)<5.5,'guard follows moving visitor');
   ran ||= n[id].motion==='run';
  }
  assert.ok(dist(n.ace,n.brent)>=1.05-1e-8);
  assert.ok(dist(n.ace,visitor)>=.85-1e-8&&dist(n.brent,visitor)>=.85-1e-8);
  s=n;
 }
 assert.ok(ran);s=step(s,visitor);assert.equal(s.phase,'escorting');
 assert.ok(s.ace.x>1&&s.brent.x<-1);
});
test('walk around a blocking obstacle without crossing it',()=>{
 let s=start(point(0,4));const clear=p=>!(Math.abs(p.x)<1.6&&p.z>-3&&p.z<1);
 for(let i=0;i<300;i++){s=stepSecurityEscort(s,point(0,4),.06,clear);assert.ok(clear(s.ace)&&clear(s.brent));}
 assert.equal(s.phase,'escorting');assert.ok(dist(s.ace,point(0,4))<4&&dist(s.brent,point(0,4))<4);
});
test('watch dismissal is session scoped and returns both to posts',()=>{
 let s=step(start(),point(0,0));
 assert.equal(dismissSecurityEscort(s,auth,s.requestId+1),s);
 assert.equal(dismissSecurityEscort(s,{...auth,source:'keyboard'},s.requestId),s);
 s=dismissSecurityEscort(s,auth,s.requestId);assert.equal(s.phase,'returning');
 s=step(s,point(0,0),open,300);assert.equal(s.phase,'standby');
 assert.ok(dist(s.ace,s.posts.ace)<.48&&dist(s.brent,s.posts.brent)<.48);
});
test('blocked or airborne visitor pauses without dismissing or teleporting',()=>{
 let s=step(start(),point(0,0));const old=s;
 s=stepSecurityEscort(s,{...point(5,5),grounded:false},.05,open);
 assert.ok(dist(s.ace,old.ace)===0&&dist(s.brent,old.brent)===0);assert.equal(s.phase,'escorting');
 s=stepSecurityEscort(s,point(5,5),100,()=>false);
 assert.ok(dist(s.ace,old.ace)===0&&dist(s.brent,old.brent)===0);
});

test('escort heading follows actual travel and aligns with visitor at a settled formation',()=>{
 const v=point(0,0,0);
 let s=start(v);
 for(let i=0;i<200;i++){
  const before=s;
  s=stepSecurityEscort(s,v,.05,open);
  for(const id of ['ace','brent']){
   const dx=s[id].x-before[id].x,dz=s[id].z-before[id].z;
   if(Math.hypot(dx,dz)>1e-6)assert(dx*Math.sin(s[id].yaw)+dz*Math.cos(s[id].yaw)>0,'moving forward');
  }
 }
 assert.equal(s.phase,'escorting');
 assert.equal(s.ace.motion,'idle');assert.equal(s.brent.motion,'idle');
 assert.equal(s.ace.yaw,v.yaw);assert.equal(s.brent.yaw,v.yaw);
});
