const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const THREE=require('three'),ts=require('typescript');
const source=fs.readFileSync('src/components/city-v2/district/verse-driver-pose.ts','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};new Function('require','module','exports',compiled)(require,mod,mod.exports);
const {drivingRig}=mod.exports;
function fixture(){
 const root=new THREE.Group(),model=new THREE.Group();root.add(model);
 function bone(parent,name,x,y,z){const b=new THREE.Bone();b.name=name;b.position.set(x,y,z);parent.add(b);return b;}
 const hips=bone(model,'Hips',0,.92,0),spine=bone(hips,'Spine',0,.24,0),head=bone(spine,'Head',0,.40,0),hands=[];
 for(const [side,sign] of [['Left',1],['Right',-1]]){
  const upper=bone(spine,side+'Arm',sign*.19,.18,0),fore=bone(upper,side+'ForeArm',sign*.27,0,0),hand=bone(fore,side+'Hand',sign*.26,0,0);hands.push(hand);
  const thigh=bone(hips,side+'UpLeg',sign*.095,0,0),shin=bone(thigh,side+'Leg',0,-.4,0);bone(shin,side+'Foot',0,-.38,0);
 }
 root.updateMatrixWorld(true);return {root,model,hips,head,hands};
}
test('synthetic humanoid: seat placement, both hands find the steering rim, steer and restore',()=>{
 const {root,model,hips,head,hands}=fixture(),driver=drivingRig(model,root);
 assert.equal(driver.supported,true);assert.equal(driver.pose(0,0,0,0,false),true);
 const point=b=>b.getWorldPosition(new THREE.Vector3());
 assert.ok(point(hips).distanceTo(new THREE.Vector3(.4,.84,.14))<1e-5);
 const before=hands.map(point);
 for(let i=0;i<2;i++){const sign=i===0?1:-1;assert.ok(before[i].distanceTo(new THREE.Vector3(.4+sign*.15,1.085,.625))<.04,'hand should reach steering rim');}
 assert.equal(driver.pose(0,0,0,.45,true),true);
 assert.ok(hands.every((h,i)=>point(h).distanceTo(before[i])>.02));assert.ok(head.scale.x<.01);
 driver.restore();assert.equal(head.scale.x,1);
 const arm=model.getObjectByName('LeftArm');assert.ok(arm.quaternion.angleTo(new THREE.Quaternion())<1e-5);
});
test('unrecognized skeleton declines driver pose without corrupting the saved avatar',()=>{
 const root=new THREE.Group(),model=new THREE.Group();root.add(model);
 const driver=drivingRig(model,root);assert.equal(driver.supported,false);assert.equal(driver.pose(0,0,0,0,true),false);
});
