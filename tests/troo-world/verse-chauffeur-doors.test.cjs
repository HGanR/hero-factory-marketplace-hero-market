const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const THREE=require('three');
const ts=require('typescript');

require.extensions['.ts']=(module,file)=>{
 module._compile(ts.transpileModule(
  fs.readFileSync(file,'utf8'),
  {compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022
  }}
 ).outputText,file);
};

const {createImperialDoors,IMPERIAL_DOOR_IDS}=require(
 '../../src/components/city-v2/district/troo-imperial-doors.ts'
);

function fixture(){
 const file=fs.readFileSync(
  'public/troo-verse/vehicles/troo-imperial-chauffeur.glb'
 );

 const model=JSON.parse(
  file.subarray(20,20+file.readUInt32LE(12)).toString()
 );

 const root=new THREE.Group();

 for(const node of model.nodes){
  if(!node.name?.startsWith('Imperial_Door_'))continue;

  const mesh=new THREE.Mesh(
   new THREE.BoxGeometry(1,1,1),
   new THREE.MeshBasicMaterial()
  );

  mesh.name=node.name;
  mesh.position.fromArray(node.translation);
  mesh.userData=node.extras;
  root.add(mesh);
 }

 return {root,doors:createImperialDoors(root)};
}

test('all four Imperial doors begin closed',()=>{
 const {doors}=fixture();
 assert(doors.allClosed());
});

for(const id of IMPERIAL_DOOR_IDS){
 test(id+' physically rotates and closes independently',()=>{
  const {root,doors}=fixture();

  assert(doors.request(id,true,0));
  assert(!doors.allClosed());

  const other=IMPERIAL_DOOR_IDS.find(x=>x!==id);
  assert(!doors.request(other,true,0));

  const mesh=root.getObjectByName('Imperial_Door_'+id);

  doors.step(.1,0);
  assert(Math.abs(mesh.rotation.y)>.01);
  assert(!doors.isAt(id,true));

  for(let i=0;i<100;i++)doors.step(.016,0);

  assert(doors.isAt(id,true));

  const expected=THREE.MathUtils.degToRad(62)*
   mesh.userData.openingSign;

  assert(Math.abs(mesh.rotation.y-expected)<1e-6);

  for(const otherId of IMPERIAL_DOOR_IDS){
   if(otherId===id)continue;
   assert.equal(
    root.getObjectByName(
     'Imperial_Door_'+otherId
    ).rotation.y,0
   );
  }

  assert(doors.request(id,false,0));

  for(let i=0;i<100;i++)doors.step(.016,0);

  assert(doors.isAt(id,false));
  assert(doors.allClosed());
  assert.equal(mesh.rotation.y,0);
 });
}

test('moving Imperial cannot initiate door operations',()=>{
 const {root,doors}=fixture();

 assert(!doors.request('FL',true,5));
 assert(doors.request('RR',true,0));
 assert(!doors.step(.1,2));

 assert.equal(
  root.getObjectByName('Imperial_Door_RR').rotation.y,0
 );
});

test('invalid motion inputs are rejected',()=>{
 const {doors}=fixture();

 assert(!doors.request('RR',true,NaN));
 assert(!doors.step(NaN,0));
 assert(!doors.step(-1,0));
 assert(doors.allClosed());
});
