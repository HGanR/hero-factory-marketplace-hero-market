import * as THREE from 'three';
import {drivingRig} from './verse-driver-pose';
import {createJumpPose} from './verse-jump-pose';
import {createWatchRig} from './verse-watch-rig';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {inspectCharacterGlb} from '../../../lib/agents/character-glb';

import {clipForMotion,MAX_WALKING_AVATAR_BYTES,type Locomotion} from '../../../lib/troo-world/verse-avatar-motion';
function isAvatarMesh(o:THREE.Object3D):o is THREE.Mesh{
 return o instanceof THREE.Mesh;
}
function isAvatarSkinnedMesh(o:THREE.Object3D):o is THREE.SkinnedMesh{
 return o instanceof THREE.SkinnedMesh;
}
function isAvatarTexture(value:unknown):value is THREE.Texture{
 return value instanceof THREE.Texture;
}
type AvatarTextureImage={
 width?:number;
 height?:number;
 close?:()=>void;
};
function disposeModel(model:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>(),skeletons=new Set<THREE.Skeleton>();
 model.traverse(o=>{
  if(isAvatarSkinnedMesh(o))skeletons.add(o.skeleton);
  if(isAvatarMesh(o)){
   geometries.add(o.geometry);
   for(const m of Array.isArray(o.material)?o.material:[o.material]){
    materials.add(m);
    for(const value of Object.values(m))if(isAvatarTexture(value))textures.add(value);
   }
  }
 });
 for(const s of skeletons)s.dispose();
 for(const g of geometries)g.dispose();
 for(const m of materials)m.dispose();
 for(const t of textures){t.dispose();const image=t.image as AvatarTextureImage|null|undefined;if(image&&typeof image.close==='function')image.close();}
 model.removeFromParent();
}
function budget(model:THREE.Object3D){
 let triangles=0,meshes=0;
 const textures=new Set<THREE.Texture>();
 model.traverse(o=>{
  if(!isAvatarMesh(o))return;
  meshes++;
  triangles+=(o.geometry.index?.count??o.geometry.attributes.position?.count??0)/3;
  for(const m of Array.isArray(o.material)?o.material:[o.material])for(const v of Object.values(m))if(isAvatarTexture(v))textures.add(v);
 });
 let pixels=0;
 for(const t of textures){const image=t.image as AvatarTextureImage|null|undefined;if(image){pixels+=(Number(image.width)||0)*(Number(image.height)||0);}}
 if(meshes>128||triangles>250000||pixels>32*1024*1024)throw new Error('Character exceeds the city rendering budget.');
}

export async function loadPlayerAvatar(id:string,signal:AbortSignal){
 const response=await fetch('/api/app/agents/'+encodeURIComponent(id)+'/character/model',{credentials:'same-origin',cache:'no-store',signal,redirect:'error'});
 if(!response.ok)throw new Error('Saved character could not be restored. Check AI Agency.');
 const bytes=await response.arrayBuffer();
 if(bytes.byteLength>MAX_WALKING_AVATAR_BYTES)throw new Error('Character exceeds the city size budget.');
 inspectCharacterGlb(bytes);
 if(signal.aborted)throw new Error('Avatar load cancelled.');
 const gltf=await new GLTFLoader().parseAsync(bytes,'');
 const model=gltf.scene;
 try{
  if(signal.aborted)throw new Error('Avatar load cancelled.');
  budget(model);
  model.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3()),middle=bounds.getCenter(new THREE.Vector3());
  if(![size.x,size.y,size.z,middle.x,middle.y,middle.z].every(Number.isFinite)||size.y<.001||Math.max(size.x,size.z)>size.y*4)throw new Error('Character has invalid walking bounds.');
  const scale=1.75/size.y;
  const root=new THREE.Group();root.name='Local Agency player avatar';root.visible=false;
  const normalized=new THREE.Group();normalized.scale.setScalar(scale);normalized.position.set(-middle.x*scale,-bounds.min.y*scale,-middle.z*scale);
  normalized.add(model);root.add(normalized);
  const mixer=new THREE.AnimationMixer(model),names=gltf.animations.map(a=>a.name);
  let action:THREE.AnimationAction|undefined,motionIndex=-2,driving=false,lastDrive='';
  const driver=drivingRig(model,root);
  const jump=createJumpPose(model,root);
  const watch=createWatchRig(model,root);
  return {
   root,
   animated:names.some(n=>/walk|run|jog|sprint/i.test(n)),
   driverSupported:driver.supported,
   watchSupported:watch.supported,
   watchFingerSupported:watch.fingerSupported,
   watchGesture(progress:number){return watch.gesture(progress);},
   watchOrigin(){return watch.projectionOrigin();},
   releaseWatch(){watch.restoreGesture();watch.updateAccessory();},
   drive(x:number,z:number,yaw:number,steer:number,cockpit:boolean){
    const signature=[x,z,yaw,steer,cockpit].join(':');
    if(driving&&signature===lastDrive)return false;
    if(!driving){jump.restore();watch.restoreGesture();action?.stop();action=undefined;motionIndex=-2;driving=true;}
    lastDrive=signature;root.visible=driver.pose(x,z,yaw,steer,cockpit);watch.updateAccessory();return true;
   },
   pose(x:number,y:number,z:number,yaw:number,motion:Locomotion,dt:number,visible:boolean,
    jumpVelocity=0){
    watch.restoreGesture();
    if(driving){driver.restore();driving=false;lastDrive='';motionIndex=-2;}
    root.visible=visible;if(!visible)return false;
    root.position.set(x,y,z);root.rotation.y=yaw+Math.PI;
    const index=clipForMotion(names,motion);
    if(motion!=='jump'||index>=0)jump.restore();
    if(index!==motionIndex){
     action?.stop();action=undefined;motionIndex=index;
     if(index>=0){const nextAction:THREE.AnimationAction=mixer.clipAction(gltf.animations[index]);nextAction.reset();
       if(motion==='jump'){
        nextAction.setLoop(THREE.LoopOnce,1);
        nextAction.clampWhenFinished=true;
       }else{
        nextAction.setLoop(THREE.LoopRepeat,Infinity);
        nextAction.clampWhenFinished=false;
       }
       nextAction.play();action=nextAction;}
    }
    if(action)mixer.update(dt);
    if(motion==='jump'&&index<0){
     jump.pose(jumpVelocity);
    }
    watch.updateAccessory();
    return true;
   },
   dispose(){jump.restore();watch.dispose();mixer.stopAllAction();mixer.uncacheRoot(model);root.removeFromParent();disposeModel(model);root.clear();}
  };
 }catch(error){disposeModel(model);throw error;}
}
