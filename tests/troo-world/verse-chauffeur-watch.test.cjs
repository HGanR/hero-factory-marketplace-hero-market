const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const ts=require('typescript');
const THREE=require('three');

require.extensions['.ts']=(mod,file)=>{
 mod._compile(ts.transpileModule(
  fs.readFileSync(file,'utf8'),
  {compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022
  }}
 ).outputText,file);
};

global.document={
 createElement(){
  return {
   width:0,
   height:0,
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

const {
 createWatchHologram
}=require('../../src/components/city-v2/district/verse-watch-hologram.ts');

function setup(){
 const watch=createWatchHologram();

 const camera=new THREE.PerspectiveCamera(
  64,1,.1,100
 );

 camera.position.set(0,1.7,4);

 watch.update(new THREE.Vector3(0,1,0),camera,1);

 function hit(name){
  watch.root.updateMatrixWorld(true);

  const object=watch.root.getObjectByName(name);

  assert.ok(object);

  const position=object.getWorldPosition(
   new THREE.Vector3()
  );

  const direction=position.clone()
   .sub(camera.position).normalize();

  return watch.hit(
   new THREE.Raycaster(camera.position,direction)
  );
 }

 return {watch,camera,hit};
}

test('summon starts hidden until chauffeur is ready',()=>{
 const {watch}=setup();

 const mesh=watch.root.getObjectByName(
  'Watch Summon Imperial action'
 );

 assert.equal(mesh.visible,false);
 watch.dispose();
});

test('ready chauffeur exposes actual watch summon action',()=>{
 const {watch,hit}=setup();

 watch.setSummonAvailable(true);

 assert.equal(
  hit('Watch Summon Imperial action'),
  'summon-imperial'
 );

 watch.dispose();
});

test('summon does not replace dashboard or close',()=>{
 const {watch,hit}=setup();

 watch.setSummonAvailable(true);

 assert.equal(hit('Watch Dashboard action'),'dashboard');
 assert.equal(hit('Watch Close action'),'close');

 watch.dispose();
});

test('retracted watch cannot accept a summon',()=>{
 const {watch,hit}=setup();

 watch.setSummonAvailable(true);
 watch.hide();

 assert.equal(
  hit('Watch Summon Imperial action'),null
 );

 watch.dispose();
});

test('unavailable chauffeur disables the summon action again',()=>{
 const {watch,hit}=setup();

 watch.setSummonAvailable(true);
 watch.setSummonAvailable(false);

 assert.notEqual(
  hit('Watch Summon Imperial action'),
  'summon-imperial'
 );

 assert.equal(hit('Watch Dashboard action'),'dashboard');
 assert.equal(hit('Watch Close action'),'close');

 watch.dispose();
});
