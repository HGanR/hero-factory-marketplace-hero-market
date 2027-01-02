const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const THREE=require('three');

function load(file){
 const js=ts.transpileModule(
  fs.readFileSync(file,'utf8'),
  {compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022
  }}
 ).outputText;

 const mod={exports:{}};

 new Function('require','module','exports',js)(
  require,mod,mod.exports
 );

 return mod.exports;
}

const {createWatchRig}=load(
 'src/components/city-v2/district/verse-watch-rig.ts'
);

const {createWatchHologram}=load(
 'src/components/city-v2/district/verse-watch-hologram.ts'
);

function humanoid(){
 const model=new THREE.Group();
 const root=new THREE.Group();

 root.add(model);

 const bone=(name,parent,x,y,z)=>{
  const b=new THREE.Bone();
  b.name=name;
  b.position.set(x,y,z);
  parent.add(b);
  return b;
 };

 const head=bone('Head',model,0,1.58,0);

 const shoulderL=bone('LeftArm',model,.22,1.38,0);
 const elbowL=bone('LeftForeArm',shoulderL,0,-.27,0);
 const wristL=bone('LeftHand',elbowL,0,-.24,0);

 const shoulderR=bone('RightArm',model,-.22,1.38,0);
 const elbowR=bone('RightForeArm',shoulderR,0,-.27,0);
 const wristR=bone('RightHand',elbowR,0,-.24,0);

 const finger=bone('RightHandIndex1',wristR,0,-.05,0);
 bone('RightHandIndex2',finger,0,-.035,0);

 root.updateMatrixWorld(true);

 return {
  root,model,head,shoulderL,elbowL,wristL,
  shoulderR,elbowR,wristR,finger
 };
}

const wp=object=>object.getWorldPosition(
 new THREE.Vector3()
);

test('compatible humanoid receives modeled wrist accessory',()=>{
 const h=humanoid();
 const rig=createWatchRig(h.model,h.root);

 assert.equal(rig.supported,true);
 assert.equal(rig.fingerSupported,true);

 rig.updateAccessory();

 assert.equal(rig.watch.visible,true);
 assert.ok(wp(rig.watch).distanceTo(wp(h.wristL))<.06);
 assert.equal(rig.watch.children.length,3);

 rig.dispose();
});

test('wrist gesture raises left hand and moves right hand toward watch',()=>{
 const h=humanoid();
 const rig=createWatchRig(h.model,h.root);

 rig.updateAccessory();

 const before=wp(h.wristL);
 const previousDistance=wp(h.wristR)
  .distanceTo(rig.projectionOrigin());

 assert.equal(rig.gesture(1),true);

 const after=wp(h.wristL);
 const currentDistance=wp(h.wristR)
  .distanceTo(rig.projectionOrigin());

 assert.ok(after.y>before.y+.12);
 assert.ok(currentDistance<previousDistance);

 rig.dispose();
});

test('original skeletal rotations are restored after interaction',()=>{
 const h=humanoid();

 const affected=[
  h.head,h.shoulderL,h.elbowL,h.wristL,
  h.shoulderR,h.elbowR,h.wristR,h.finger
 ];

 const original=affected.map(b=>b.quaternion.clone());

 const rig=createWatchRig(h.model,h.root);

 rig.gesture(1);
 rig.restoreGesture();

 affected.forEach((bone,i)=>{
  assert.ok(bone.quaternion.angleTo(original[i])<1e-6);
 });

 rig.dispose();
});

test('unsupported avatar remains intact and has a finite projection origin',()=>{
 const root=new THREE.Group();
 const model=new THREE.Group();

 root.add(model);

 const rig=createWatchRig(model,root);

 assert.equal(rig.supported,false);
 assert.equal(rig.gesture(1),false);
 assert.equal(rig.watch.visible,false);

 const p=rig.projectionOrigin();

 assert.ok([p.x,p.y,p.z].every(Number.isFinite));

 rig.dispose();
});

function withHologram(run){
 const previous=global.document;

 global.document={
  createElement(){
   return {
    width:0,height:0,
    getContext(){
     return {
      clearRect(){},
      fillRect(){},
      strokeRect(){},
      fillText(){}
     };
    }
   };
  }
 };

 let hologram;

 try{
  hologram=createWatchHologram();
  run(hologram);
 }finally{
  hologram?.dispose();

  if(previous===undefined)delete global.document;
  else global.document=previous;
 }
}

function camera(){
 const c=new THREE.PerspectiveCamera(65,1,.1,100);
 c.position.set(0,2,4);
 c.lookAt(0,1.5,0);
 c.updateMatrixWorld(true);
 return c;
}

function rayTo(c,object){
 return new THREE.Raycaster(
  c.position.clone(),
  wp(object).sub(c.position).normalize()
 );
}

test('hologram uses actual Three.js scene geometry',()=>{
 withHologram(h=>{
  assert.ok(h.root instanceof THREE.Group);

  h.update(new THREE.Vector3(0,1.2,0),camera(),1);

  assert.equal(h.root.visible,true);

  assert.ok(h.root.getObjectByName('Holographic glass'));
  assert.ok(h.root.getObjectByName('Wrist projection beam'));
 });
});

test('dashboard and close are real independent raycast surfaces',()=>{
 withHologram(h=>{
  const c=camera();

  h.update(new THREE.Vector3(0,1.2,0),c,1);

  const dashboard=h.root.getObjectByName(
   'Watch Dashboard action'
  );

  const close=h.root.getObjectByName('Watch Close action');

  assert.equal(h.hit(rayTo(c,dashboard)),'dashboard');
  assert.equal(h.hit(rayTo(c,close)),'close');
 });
});

test('hidden or partially unfolded hologram rejects selection',()=>{
 withHologram(h=>{
  const c=camera();

  h.update(new THREE.Vector3(0,1.2,0),c,.5);

  const dashboard=h.root.getObjectByName(
   'Watch Dashboard action'
  );

  assert.equal(h.hit(rayTo(c,dashboard)),null);

  h.hide();

  assert.equal(h.root.visible,false);
  assert.equal(h.hit(rayTo(c,dashboard)),null);
 });
});

test('hologram projection follows moving wrist',()=>{
 withHologram(h=>{
  const c=camera();

  h.update(new THREE.Vector3(0,1.2,0),c,1);
  const before=h.root.position.clone();

  h.update(new THREE.Vector3(0,1.5,0),c,1);

  assert.ok(h.root.position.y>before.y+.29);
 });
});


test('native wrist panel preserves action visibility, readiness and viewport bounds',()=>{
 const previous=global.document;
 const clicked=[];
 function element(tag){
  return {tag,children:[],style:{setProperty(){}},dataset:{},hidden:false,disabled:false,
   offsetWidth:320,offsetHeight:260,clientWidth:360,clientHeight:420,
   setAttribute(){},appendChild(child){child.parent=this;this.children.push(child);},
   addEventListener(event,callback){this[event]=callback;},
   remove(){this.parent.children=this.parent.children.filter(x=>x!==this);},
   getContext(){return {clearRect(){},fillRect(){},strokeRect(){},fillText(){}};}
  };
 }
 global.document={createElement:element};
 const host=element('host');
 let h;
 try{
  h=createWatchHologram({host,onAction:action=>clicked.push(action)});
  const panel=host.children[0];
  const actions=panel.children[2].children;
  const button=action=>actions.find(b=>b.dataset.watchAction===action);
  const c=camera();
  assert.equal(panel.hidden,true);
  h.setSummonAvailable(true);
  h.setSecurityAction('summon');
  h.update(new THREE.Vector3(0,1.2,0),c,.5);
  assert.equal(panel.hidden,false);
  button('summon-security').click();
  assert.deepEqual(clicked,[]);
  h.update(new THREE.Vector3(0,1.2,0),c,1);
  assert.equal(button('summon-imperial').hidden,false);
  assert.equal(button('summon-security').hidden,false);
  assert.equal(button('dismiss-security').hidden,true);
  button('summon-security').click();
  button('dismiss-security').click();
  assert.deepEqual(clicked,['summon-security']);
  h.setSecurityAction('dismiss');
  button('dismiss-security').click();
  button('summon-security').click();
  assert.deepEqual(clicked,['summon-security','dismiss-security']);
  assert.ok(parseFloat(panel.style.left)>=172);
  assert.ok(parseFloat(panel.style.left)<=188);
  assert.ok(parseFloat(panel.style.top)>=142);
  assert.ok(parseFloat(panel.style.top)<=278);
  assert.equal(h.hit(rayTo(c,h.root.getObjectByName('Watch Dashboard action'))),null);
  h.setSummonAvailable(false);
  assert.equal(button('summon-imperial').hidden,true);
  h.hide();
  button('dismiss-security').click();
  assert.deepEqual(clicked,['summon-security','dismiss-security']);
  assert.equal(panel.hidden,true);
 }finally{
  h?.dispose();
  if(previous===undefined)delete global.document;
  else global.document=previous;
 }
 assert.equal(host.children.length,0);
});
