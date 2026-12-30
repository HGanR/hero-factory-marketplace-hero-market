'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const THREE=require('three');
const root=path.resolve(__dirname,'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function load(file,deps={}){
 const source=read(file);
 const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},reportDiagnostics:true});
 assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
 const mod={exports:{}};
 new Function('module','exports','require',out.outputText)(mod,mod.exports,id=>Object.hasOwn(deps,id)?deps[id]:require(id));
 return mod.exports;
}
const helper=load('src/lib/troo-world/visitor-view.ts');
const collision=load('src/lib/troo-world/town-collision.ts');
const bounds=load('src/lib/troo-world/town-mesh-bounds.ts');
const {visitorPose,visitorFollowView,retractVisitorView,TOWN_ARRIVAL_EYE,TOWN_ARRIVAL_POSE}=helper;
const equalPoint=(actual,expected)=>actual.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<1e-6,`${actual} != ${expected}`));
test('arrival portrait and walking eye share the same southern spawn',()=>{
 assert.deepEqual(visitorPose(TOWN_ARRIVAL_EYE,0,2,'world',TOWN_ARRIVAL_POSE).position,TOWN_ARRIVAL_POSE.position);
 assert.equal(visitorPose(TOWN_ARRIVAL_EYE,0,2,'world',TOWN_ARRIVAL_POSE).mode,'standing');
});
test('portrait position changes with movement, not changes in yaw or camera mode',()=>{
 const first=visitorPose([2,2,100],0,2,'world',TOWN_ARRIVAL_POSE);
 assert.equal(first.mode,'walking');assert.deepEqual(first.position,[2,0,100]);
 const turned=visitorPose([2,2,100],Math.PI/2,2,'world',first);
 assert.equal(turned.mode,'standing');assert.deepEqual(turned.position,first.position);
 equalPoint(visitorFollowView([2,2,100],Math.PI/2,0,2,false).position,[6.5,3.2,100]);
});
test('trailing camera is behind the visitor at each cardinal heading',()=>{
 for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2]){
  const eye=[10,2,15];const view=visitorFollowView(eye,yaw,0,2,false);
  assert.ok((view.position[0]-eye[0])*Math.sin(yaw)+(view.position[2]-eye[2])*Math.cos(yaw)>4);
  assert.ok(view.position[1]>eye[1]);assert.ok((view.target[0]-eye[0])*Math.sin(yaw)+(view.target[2]-eye[2])*Math.cos(yaw)<0);
 }
});
test('indoor portrait follows the real floor and scaled office height',()=>{
 const first=visitorPose([4,12.55,8],0,2.55,'office:studio',TOWN_ARRIVAL_POSE);
 equalPoint(first.position,[4,10,8]);assert.equal(first.mode,'standing');
 const moved=visitorPose([4,15.55,9],0,2.55,'office:studio',first);
 equalPoint(moved.position,[4,13,9]);assert.equal(moved.mode,'walking');
 const view=visitorFollowView([4,15.55,9],0,0,2.55,true);
 assert.ok(Math.abs(view.scale-1.5)<1e-6);equalPoint(view.position,[4,16.075,13.2]);
});
test('exterior follow view retracts on the original segment when blocked',()=>{
 const eye=[0,2,0],wanted=visitorFollowView(eye,0,0,2,false).position;
 const safe=collision.constrainTownCamera(eye,wanted,[{min:[-2,0,1],max:[2,5,3]}],false,.2);
 const result=retractVisitorView(eye,wanted,safe);
 assert.ok(result[2]<.801&&result[2]>=0);
 assert.ok(Math.abs((result[1]-2)/1.2-result[2]/4.5)<1e-7);
 assert.deepEqual(eye,[0,2,0]);
});
test('camera retraction handles a completely blocked and clear segment',()=>{
 assert.deepEqual(retractVisitorView([0,2,0],[0,3,4],[0,2,0]),[0,2,0]);
 assert.deepEqual(retractVisitorView([0,2,0],[0,3,4],[0,3,4]),[0,3,4]);
});
function harness(){
 const state={camera:new THREE.PerspectiveCamera(60,1,.1,1000),scene:new THREE.Scene(),gl:{domElement:{}}};
 const frames=[],refs=[],effects=[],events=new Map();
 const mockReact={useMemo:f=>f(),useRef:v=>{const ref={current:v};refs.push(ref);return ref;},useEffect:f=>effects.push(f)};
 const mockFiber={useThree:()=>state,useFrame:(f,priority=0)=>frames.push({f,priority})};
 const deps={'react':mockReact,'@react-three/fiber':mockFiber,'@/lib/troo-world/town-collision':collision,'@/lib/troo-world/town-mesh-bounds':bounds,'@/lib/troo-world/visitor-view':helper,'@/lib/troo-world/touch-navigation':{attachTouchLook:()=>()=>{}}};
 const register=(file,props,extra={})=>load('src/components/green-terrain/'+file+'.tsx',{...deps,...extra}).default(props);
 return {state,frames,refs,effects,events,register,frame:()=>frames.sort((a,b)=>a.priority-b.priority).forEach(({f})=>f(state,.016))};
}
test('actual walking, exterior collision and follow camera run in order without camera feedback',()=>{
 const h=harness(),eye=new THREE.PerspectiveCamera(),volumes={current:[]},show={current:false};
 const oldWindow=global.window,oldDocument=global.document;
 global.window={addEventListener:(name,fn)=>h.events.set(name,fn),removeEventListener:()=>{},matchMedia:()=>({matches:true})};
 global.document={addEventListener:()=>{},removeEventListener:()=>{}};
 try{
  h.register('WorldFirstPersonControls',{active:true,movementCamera:eye,freeLook:false,onFreeLookChange:()=>{}});
  h.register('TownCameraCollision',{active:true,walking:true,revision:{},orbitRef:{current:null},movementCamera:eye,walkingVolumes:volumes});
  h.register('TownWalkingView',{active:true,thirdPerson:true,eyeCamera:eye,eyeHeight:2,inside:false,volumes,showPortrait:show});
  h.effects.forEach(f=>f());
  h.frame();
  equalPoint(eye.position.toArray(),TOWN_ARRIVAL_EYE);
  assert.ok(h.state.camera.position.z>eye.position.z);assert.equal(show.current,true);
  h.events.get('keydown')({code:'KeyW'});
  for(let i=0;i<10;i++)h.frame();
  equalPoint(eye.position.toArray(),[0,2,108-10*12*.016]);
  assert.ok(Math.abs(h.state.camera.position.z-eye.position.z-4.5)<1e-6);
  h.events.get('keyup')({code:'KeyW'});
  const settled=eye.position.clone();
  for(let i=0;i<100;i++)h.frame();
  assert.ok(eye.position.equals(settled));
 }finally{global.window=oldWindow;global.document=oldDocument;}
});
test('walking resumes at a building exit at street level instead of the town spawn',()=>{
 const h=harness(),eye=new THREE.PerspectiveCamera(),resumeAt={current:{position:[40,9,20],lookAt:[40,2,10]}};
 const oldWindow=global.window,oldDocument=global.document;
 global.window={addEventListener:()=>{},removeEventListener:()=>{},matchMedia:()=>({matches:true})};
 global.document={addEventListener:()=>{},removeEventListener:()=>{}};
 try{
  h.register('WorldFirstPersonControls',{active:true,movementCamera:eye,resumeAt,freeLook:false,onFreeLookChange:()=>{}});
  h.effects.forEach(f=>f());h.frame();
  equalPoint(eye.position.toArray(),[40,2,20]);assert.equal(resumeAt.current,null);
 }finally{global.window=oldWindow;global.document=oldDocument;}
});
test('actual interior walking uses its logical eye and existing floor constraints',()=>{
 const h=harness(),eye=new THREE.PerspectiveCamera(),show={current:false};
 const oldWindow=global.window,oldDocument=global.document;
 global.window={addEventListener:(name,fn)=>h.events.set(name,fn),removeEventListener:()=>{},matchMedia:()=>({matches:true})};
 global.document={addEventListener:()=>{},removeEventListener:()=>{}};
 h.state.camera.position.set(20,11.7,8);
 try{
  h.register('FirstPersonControls',{active:true,movementCamera:eye,bounds:{minX:15,maxX:25,minZ:2,maxZ:12,floorY:10},eyeHeight:1.7,freeLook:false,onFreeLookChange:()=>{},floorAt:()=>10});
  h.register('TownWalkingView',{active:true,thirdPerson:true,eyeCamera:eye,eyeHeight:1.7,inside:true,volumes:{current:[]},showPortrait:show});
  h.effects.forEach(f=>f());h.frame();equalPoint(eye.position.toArray(),[20,11.7,8]);
  h.events.get('keydown')({code:'KeyW'});
  for(let i=0;i<10;i++)h.frame();
  equalPoint(eye.position.toArray(),[20,11.7,8-10*6*.016]);
  assert.ok(h.state.camera.position.z>eye.position.z);
  equalPoint(visitorPose(eye.position.toArray(),0,1.7,'nexus',TOWN_ARRIVAL_POSE).position,[20,10,8-10*6*.016]);
 }finally{global.window=oldWindow;global.document=oldDocument;}
});
test('actual interior follow camera retracts against a wall without moving the visitor',()=>{
 const h=harness(),eye=new THREE.PerspectiveCamera(),show={current:false};
 eye.position.set(0,11.7,0);
 const room=new THREE.Group();room.userData.staticBuildingKey='nexus-tower';
 const wall=new THREE.Mesh(new THREE.BoxGeometry(8,5,.2),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
 wall.position.set(0,12,1.35);room.add(wall);h.state.scene.add(room);h.state.scene.updateMatrixWorld(true);
 h.register('TownWalkingView',{active:true,thirdPerson:true,eyeCamera:eye,eyeHeight:1.7,inside:true,interiorKey:'nexus-tower',volumes:{current:[]},showPortrait:show});
 h.frame();
 assert.ok(h.state.camera.position.z<1.25);equalPoint(eye.position.toArray(),[0,11.7,0]);
});
test('first person copies the logical walking eye, not a trailing offset',()=>{
 const h=harness(),eye=new THREE.PerspectiveCamera(),show={current:true};
 eye.position.set(6,2,98);eye.rotation.y=.7;
 h.register('TownWalkingView',{active:true,thirdPerson:false,eyeCamera:eye,eyeHeight:2,inside:false,volumes:{current:[]},showPortrait:show});
 h.frame();assert.ok(h.state.camera.position.equals(eye.position));assert.ok(h.state.camera.quaternion.equals(eye.quaternion));assert.equal(show.current,false);
});
test('actual local portrait follows the resolved eye immediately and preserves fixed seats',()=>{
 for(const fixed of [undefined,{pose:{position:[10,12,14],yaw:0,mode:'seated',zone:'event:test'}}]){
  const h=harness(),eye=new THREE.PerspectiveCamera(),pose={current:TOWN_ARRIVAL_POSE};
  const show={current:true};eye.position.set(3,2,80);
  const jsx=h.register('TownPresenceLayer',{active:true,pose,peers:[],fixed,zone:fixed?'event:test':'world',eyeCamera:eye,trackCamera:true,cameraEyeHeight:2,thirdPerson:true,showPortrait:show},{'./ProfilePortrait':()=>null});
  // Attach the group ref just as React Three Fiber does on mount.
  const group=new THREE.Group();h.refs[0].current=group;
  h.frame();equalPoint(group.position.toArray(),fixed?[10,12,14]:[3,0,80]);assert.equal(group.visible,!fixed);
  eye.position.z=75;h.frame();equalPoint(group.position.toArray(),fixed?[10,12,14]:[3,0,75]);
  assert.equal(pose.current.mode,fixed?'seated':'walking');assert.ok(jsx);
 }
});
test('scene wires shared logical eye, preserves orbit and exposes third person inside and outside',()=>{
 const scene=read('src/components/green-terrain/GreenTerrainExperience.tsx');
 assert.match(scene,/movementCamera=\{worldEye\}/);
 assert.match(scene,/resumeAt=\{returnToStreet\}/);
 assert.match(scene,/movementCamera=\{props.isEditorMode\?undefined:interiorEye\}/);
 assert.match(scene,/trackCamera=\{walking\} eyeCamera=\{walking\?eyeCamera:undefined\}/);
 assert.match(scene,/cameraState==="world"\|\|cameraState==="inside"/);
 assert.match(scene,/<option value="orbit">Orbit View<\/option>/);
 assert.match(scene,/<option value="third">Third Person<\/option>/);
 assert.match(scene,/worldOrbitEnabled\(props.cameraState,props.worldFirstPerson\)/);
 assert.match(scene,/props.thirdPerson&&!presenceLocked/);
});
