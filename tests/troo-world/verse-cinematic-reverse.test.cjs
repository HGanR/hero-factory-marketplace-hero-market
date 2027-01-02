const test=require('node:test'),assert=require('node:assert/strict');
const {registerHooks}=require('node:module');
const hook=registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&!/\.[a-z]+$/.test(s))return n(s+'.ts',c);throw e}}});
const {freshReverseView,stepReverseView}=require('../../src/lib/troo-world/district-camera.ts');
const {createSecurityEscort,stepSecurityEscort}=require('../../src/lib/troo-world/verse-security-escort.ts');
hook.deregister();
test('tap Down turns avatar toward camera without walking; hold walks and sweeps camera behind',()=>{
 let r=stepReverseView(freshReverseView(),0,true,false,.06);
 assert.equal(r.forward,0);assert(Math.abs(Math.abs(r.yaw)-Math.PI)<1e-6);assert.equal(r.state.cameraYaw,0);assert(r.faceOnly);
 r=stepReverseView(r.state,r.yaw,false,false,.06);assert.equal(r.state.cameraYaw,0);assert(r.faceOnly);
 const again=stepReverseView(r.state,r.yaw,true,false,.06);assert(Math.abs(Math.abs(again.yaw)-Math.PI)<1e-6);assert.equal(again.forward,0);
 let held=stepReverseView(freshReverseView(),0,true,false,.06),moved=false,swiveled=false;
 for(let i=0;i<35;i++){held=stepReverseView(held.state,held.yaw,true,false,.06);moved ||= held.forward===1;swiveled ||= held.state.cameraYaw!==0;}
 assert(moved&&swiveled);assert.equal(held.state.cameraYaw,null);
});
test('idle formation turns toward the same view without swapping guard positions',()=>{
 let s=createSecurityEscort({x:1.7,z:-1.3,yaw:0,motion:'idle'},{x:-1.7,z:-1.3,yaw:0,motion:'idle'});
 s={...s,phase:'escorting'};
 const next=stepSecurityEscort(s,{x:0,z:0,yaw:Math.PI,grounded:true,faceOnly:true},.1,()=>true);
 for(const id of ['ace','brent']){assert.equal(next[id].x,s[id].x);assert.equal(next[id].z,s[id].z);assert.equal(next[id].yaw,Math.PI);assert.equal(next[id].motion,'idle');}
});
