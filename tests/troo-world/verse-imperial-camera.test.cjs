const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const ts=require('typescript');
const THREE=require('three');

require.extensions['.ts']=(module,file)=>{
 const result=ts.transpileModule(
  fs.readFileSync(file,'utf8'),
  {compilerOptions:{
   module:ts.ModuleKind.CommonJS,
   target:ts.ScriptTarget.ES2022,
   esModuleInterop:true
  }}
 );
 module._compile(result.outputText,file);
};

const {
 IMPERIAL_DRIVER_EYE,
 IMPERIAL_PASSENGER_EYE,
 SUV_DRIVER_EYE,
 driverCameraPose,
 imperialPassengerCameraPose
}=require('../../src/lib/troo-world/verse-vehicle.ts');

const data=fs.readFileSync(
 'public/troo-verse/vehicles/troo-imperial-v2.glb'
);

assert.equal(data.toString('ascii',0,4),'glTF');

const jsonLength=data.readUInt32LE(12);
const doc=JSON.parse(
 data.toString('utf8',20,20+jsonLength)
);

const binaryOffset=20+jsonLength+8;

const node=doc.nodes.find(n=>n.name==='Imperial_Body');
assert.ok(node);

const primitive=doc.meshes[node.mesh].primitives[0];

function accessor(index){
 const a=doc.accessors[index];
 const v=doc.bufferViews[a.bufferView];

 const count=a.type==='VEC3'?3:1;
 const size={5126:4,5125:4,5123:2,5121:1}[a.componentType];
 assert.ok(size);

 const stride=v.byteStride??size*count;
 const offset=binaryOffset+(v.byteOffset??0)+(a.byteOffset??0);
 const read={
  5126:'readFloatLE',
  5125:'readUInt32LE',
  5123:'readUInt16LE',
  5121:'readUInt8'
 }[a.componentType];

 const values=[];

 for(let i=0;i<a.count;i++){
  for(let j=0;j<count;j++){
   values.push(data[read](offset+i*stride+j*size));
  }
 }

 return values;
}

const geometry=new THREE.BufferGeometry();

geometry.setAttribute(
 'position',
 new THREE.Float32BufferAttribute(
  accessor(primitive.attributes.POSITION),3
 )
);

geometry.setIndex(accessor(primitive.indices));

const material=new THREE.MeshBasicMaterial({
 side:THREE.DoubleSide
});

const mesh=new THREE.Mesh(geometry,material);
mesh.updateMatrixWorld(true);

function clear(origin,target){
 const a=new THREE.Vector3(...origin);
 const b=new THREE.Vector3(...target);
 const distance=a.distanceTo(b);

 const ray=new THREE.Raycaster(
  a,b.sub(a).normalize(),.015,distance-.001
 );

 assert.equal(
  ray.intersectObject(mesh,false).length,
  0,
  'Imperial body obstructs the camera sightline'
 );
}

const pose={x:0,z:0,yaw:0,speed:0,steer:0};

test('Imperial driver can see dashboard',()=>{
 const e=IMPERIAL_DRIVER_EYE;
 clear([e.x,e.y,e.z],[.40,1.075,.54]);
});

test('Imperial driver can see steering wheel',()=>{
 const e=IMPERIAL_DRIVER_EYE;
 clear([e.x,e.y,e.z],[.40,.99,.34]);
});

test('Imperial driver has clear forward sightline',()=>{
 const e=IMPERIAL_DRIVER_EYE;
 clear([e.x,e.y,e.z],[.40,1.32,3.2]);
});

test('Executive passenger camera is behind driver',()=>{
 assert.ok(IMPERIAL_PASSENGER_EYE.z<IMPERIAL_DRIVER_EYE.z);

 const camera=imperialPassengerCameraPose(pose);

 clear(
  [camera.x,camera.y-.02,camera.z],
  [camera.targetX,camera.targetY-.02,camera.targetZ]
 );
});

test('Existing SUV camera remains the default',()=>{
 assert.deepEqual(
  driverCameraPose(pose),
  driverCameraPose(pose,SUV_DRIVER_EYE)
 );
});

test('Passenger camera rotates with Imperial heading',()=>{
 const a=imperialPassengerCameraPose(pose);

 const b=imperialPassengerCameraPose({
  ...pose,yaw:Math.PI/2
 });

 assert.ok(Math.abs(b.x-a.z)<1e-8);
 assert.ok(Math.abs(b.z+a.x)<1e-8);
});

test('Moving car exit HUD remains hidden',()=>{
 const s=fs.readFileSync(
  'src/components/city-v2/district/DistrictWalkthrough.tsx',
  'utf8'
 );

 assert.ok(s.includes(
  "quickVehicle!=='exit-suv'||Math.abs(car.speed)<.25"
 ));

 assert.ok(!s.includes('Stop to exit safely.'));
});
