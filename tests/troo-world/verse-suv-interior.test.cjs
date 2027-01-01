const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const THREE=require('three'),ts=require('typescript');
const {GLTFLoader}=require('three/examples/jsm/loaders/GLTFLoader.js');
const source=fs.readFileSync('src/components/city-v2/district/vehicle-fleet.ts','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
// Only the cockpit function is exercised: no database, route, network or DOM.
new Function('require','module','exports',compiled)(id=>id.startsWith('three')?require(id):{},mod,mod.exports);
test('original SUV GLB: interior door liners occlude both sides and hinge with the driver door',async()=>{
 const bytes=fs.readFileSync('public/troo-verse/vehicles/luxury-suv-v2.glb');
 const {scene:model}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 const wheel=mod.exports.prepareCockpit(model);
 model.updateMatrixWorld(true);
 assert.equal(wheel.name,'SUV cockpit steering pivot');
 const liners=[];model.traverse(o=>{if(o.name==='SUV opaque inner door liner')liners.push(o);});
 assert.equal(liners.length,4);
 const left=model.getObjectByName('DoorPivot'),front=liners.find(m=>m.parent===left);assert.ok(front);
 const hits=(side,z)=>new THREE.Raycaster(new THREE.Vector3(.74*side,.91,z),new THREE.Vector3(side,0,0),0,.4).intersectObjects(liners,false);
 for(const side of [-1,1])for(const z of [.42,-.65])assert.ok(hits(side,z).length,'inside ray must hit opaque door trim');
 const before=front.getWorldPosition(new THREE.Vector3());left.rotation.y=-.95;model.updateMatrixWorld(true);
 assert.ok(front.getWorldPosition(new THREE.Vector3()).distanceTo(before)>.3);
});
