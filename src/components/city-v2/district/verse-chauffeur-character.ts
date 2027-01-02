import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';

export const CAMILLE_MODEL=
 '/troo-verse/chauffeur/camille-chauffeur.glb';

const EXPECTED_BYTES=5353328;
const EXPECTED_DIGEST=
 '757057a9572de7f09eb8d875f5a5aea014d9eaa0ca413d7cd7c510e41645dd70';

const canonical=(name:string)=>
 name.toLowerCase().replace(/[^a-z0-9]/g,'')
 .replace(/^mixamorig[0-9]*/,'');

function releaseCharacter(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>();
 const materials=new Set<THREE.Material>();
 const textures=new Set<THREE.Texture>();
 const skeletons=new Set<THREE.Skeleton>();

 root.traverse(object=>{
  const mesh=object as THREE.Mesh;

  if(!mesh.isMesh)return;

  geometries.add(mesh.geometry);

  const skin=mesh as THREE.SkinnedMesh;
  if(skin.isSkinnedMesh)skeletons.add(skin.skeleton);

  for(const material of Array.isArray(mesh.material)?
   mesh.material:[mesh.material]){
   materials.add(material);

   for(const value of Object.values(material)){
    if(value&&typeof value==='object'
      &&(value as THREE.Texture).isTexture)
     textures.add(value as THREE.Texture);
   }
  }
 });

 root.removeFromParent();

 for(const skeleton of skeletons)skeleton.dispose();
 for(const texture of textures){
  const image=texture.source.data;

  if(typeof ImageBitmap!=='undefined'
    &&image instanceof ImageBitmap)image.close();

  texture.dispose();
 }

 for(const material of materials)material.dispose();
 for(const geometry of geometries)geometry.dispose();

 root.clear();
}

export function createCamilleCharacter(
 model:THREE.Object3D,
 clips:THREE.AnimationClip[]
){
 const root=new THREE.Group();
 root.name='TROO Imperial chauffeur Camille';
 root.add(model);
 root.visible=false;

 const bones=new Map<string,THREE.Bone>();
 const skins:THREE.SkinnedMesh[]=[];

 model.traverse(object=>{
  const bone=object as THREE.Bone;
  const skin=object as THREE.SkinnedMesh;

  if(skin.isSkinnedMesh)skins.push(skin);

  if(bone.isBone){
   const name=canonical(bone.name);
   if(bones.has(name))throw Error('Duplicate Camille bone.');
   bones.set(name,bone);
  }
 });

 if(bones.size!==52||skins.length!==1
  ||skins[0].skeleton.bones.length!==52)
  throw Error('Unexpected Camille skeletal rig.');

 function requireBone(name:string){
  const bone=bones.get(name);
  if(!bone)throw Error('Missing Camille bone: '+name);
  return bone;
 }

 const hips=requireBone('hips');

 for(const side of ['left','right']){
  for(const limb of [
   'arm','forearm','hand','upleg','leg','foot'
  ])requireBone(side+limb);
 }

 requireBone('head');
 requireBone('spine');

 const walking=clips.find(c=>c.name==='Walking');

 if(!walking||walking.tracks.length!==156
  ||walking.duration<1||walking.duration>1.1)
  throw Error('Verified Camille walking animation missing.');

 const bind=[...bones.values()].map(bone=>({
  bone,
  position:bone.position.clone(),
  quaternion:bone.quaternion.clone(),
  scale:bone.scale.clone()
 }));

 const hipX=hips.position.x;
 const hipZ=hips.position.z;

 const mixer=new THREE.AnimationMixer(model);
 const action=mixer.clipAction(walking);
 action.setLoop(THREE.LoopRepeat,Infinity);

 let disposed=false;
 let mode:'standing'|'walking'|'skeletal'='skeletal';

 function restoreBind(){
  for(const saved of bind){
   saved.bone.position.copy(saved.position);
   saved.bone.quaternion.copy(saved.quaternion);
   saved.bone.scale.copy(saved.scale);
  }
  root.updateWorldMatrix(true,true);
 }

 // Orient a skeletal limb in model-relative space.
 function aim(
  bone:THREE.Bone,
  child:THREE.Bone,
  direction:THREE.Vector3
 ){
  root.updateWorldMatrix(true,true);

  const current=child.getWorldPosition(new THREE.Vector3())
   .sub(bone.getWorldPosition(new THREE.Vector3()))
   .normalize();

  const forward=direction.normalize().applyQuaternion(
   model.getWorldQuaternion(new THREE.Quaternion())
  );

  const delta=new THREE.Quaternion()
   .setFromUnitVectors(current,forward);

  const parent=bone.parent!
   .getWorldQuaternion(new THREE.Quaternion());

  bone.quaternion.copy(
   parent.clone().invert()
    .multiply(delta)
    .multiply(parent)
    .multiply(bone.quaternion)
  );

  root.updateWorldMatrix(true,true);
 }

 function stand(){
  if(disposed||mode==='standing')return;

  action.stop();
  restoreBind();

  for(const side of ['left','right']){
   const sign=side==='left'?1:-1;

   aim(
    requireBone(side+'arm'),
    requireBone(side+'forearm'),
    new THREE.Vector3(sign*.15,-1,.035)
   );

   aim(
    requireBone(side+'forearm'),
    requireBone(side+'hand'),
    new THREE.Vector3(sign*.04,-1,.12)
   );
  }

  mode='standing';
 }

 function walk(dt:number,speed:number){
  if(disposed||!Number.isFinite(dt)
   ||!Number.isFinite(speed)||dt<=0||speed<0)return false;

  if(speed<.05){
   stand();
   return true;
  }

  if(mode!=='walking'){
   restoreBind();
   action.reset().play();
   mode='walking';
  }

  action.setEffectiveTimeScale(
   THREE.MathUtils.clamp(speed/1.35,.4,2)
  );

  mixer.update(Math.min(dt,.1));

  // Horizontal travel belongs exclusively to the
  // collision-checked world movement controller.
  hips.position.x=hipX;
  hips.position.z=hipZ;

  root.updateWorldMatrix(true,true);
  return true;
 }

 stand();

 return {
  root,
  model,
  stand,
  walk,

  prepareSkeletalPose(){
   if(disposed)return false;

   action.stop();
   restoreBind();
   mode='skeletal';

   return true;
  },

  getMode(){
   return mode;
  },

  dispose(){
   if(disposed)return;
   disposed=true;

   mixer.stopAllAction();
   mixer.uncacheRoot(model);

   releaseCharacter(root);
  }
 };
}

export type CamilleCharacter=
 ReturnType<typeof createCamilleCharacter>;

export async function loadCamilleCharacter(signal:AbortSignal){
 const response=await fetch(CAMILLE_MODEL,{
  signal,
  redirect:'error'
 });

 if(!response.ok||!response.body)
  throw Error('Camille character unavailable.');

 const reader=response.body.getReader();
 const data=new Uint8Array(EXPECTED_BYTES);
 let offset=0;

 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;

   if(offset+value.byteLength>EXPECTED_BYTES){
    await reader.cancel();
    throw Error('Camille exceeds asset budget.');
   }

   data.set(value,offset);
   offset+=value.byteLength;
  }
 }finally{
  reader.releaseLock();
 }

 if(offset!==EXPECTED_BYTES||signal.aborted)
  throw Error('Incomplete Camille character.');

 const digest=Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256',data))
 ).map(v=>v.toString(16).padStart(2,'0')).join('');

 if(digest!==EXPECTED_DIGEST)
  throw Error('Camille asset integrity verification failed.');

 if(signal.aborted)throw Error('Camille loading cancelled.');

 const gltf=await new GLTFLoader().parseAsync(data.buffer,'');

 try{
  if(signal.aborted)
   throw Error('Camille loading cancelled.');

  const character=createCamilleCharacter(
   gltf.scene,gltf.animations
  );

  return character;
 }catch(error){
  releaseCharacter(gltf.scene);
  throw error;
 }
}
