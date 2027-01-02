import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
 SecurityEscort,
 SecurityGuardId,
 SecurityGuardPose,
 GuardMotion
} from '../../../lib/troo-world/verse-security-escort';

const ASSET_ROOT='/troo-verse/security/';
const MAX_BYTES=32*1024*1024;
const GUARD_HEIGHT=1.88;

function disposeModel(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>();
 const materials=new Set<THREE.Material>();
 const textures=new Set<THREE.Texture>();
 const skeletons=new Set<THREE.Skeleton>();

 root.traverse(object=>{
  if(object instanceof THREE.SkinnedMesh)
   skeletons.add(object.skeleton);

  if(!(object instanceof THREE.Mesh))return;

  geometries.add(object.geometry);

  for(const material of Array.isArray(object.material)
   ?object.material:[object.material]){
   materials.add(material);

   for(const value of Object.values(material)){
    if(value instanceof THREE.Texture)
     textures.add(value);
   }
  }
 });

 for(const skeleton of skeletons)skeleton.dispose();
 for(const geometry of geometries)geometry.dispose();
 for(const material of materials)material.dispose();
 for(const texture of textures)texture.dispose();

 root.removeFromParent();
}

async function loadAsset(name:string,signal:AbortSignal){
 const response=await fetch(ASSET_ROOT+name+'.glb',{
  signal,
  credentials:'same-origin'
 });

 if(!response.ok)
  throw Error('Security asset unavailable: '+name);

 if(Number(response.headers.get('content-length')||0)>MAX_BYTES)
  throw Error('Security asset exceeds size budget.');

 const bytes=await response.arrayBuffer();

 if(bytes.byteLength<20||bytes.byteLength>MAX_BYTES)
  throw Error('Invalid security asset size.');

 const header=new DataView(bytes);

 if(header.getUint32(0,true)!==0x46546c67||
    header.getUint32(4,true)!==2||
    header.getUint32(8,true)!==bytes.byteLength||
    header.getUint32(16,true)!==0x4e4f534a)
  throw Error('Invalid security GLB.');

 const length=header.getUint32(12,true);

 if(length>bytes.byteLength-20)
  throw Error('Invalid security GLB metadata.');

 const metadata=JSON.parse(
  new TextDecoder().decode(
   new Uint8Array(bytes,20,length)
  )
 );

 if([...(metadata.buffers||[]),
     ...(metadata.images||[])].some(
      item=>typeof item.uri==='string'
     ))
  throw Error('Security assets must be self-contained.');

 if(signal.aborted)
  throw Error('Security asset loading cancelled.');

 const gltf=await new GLTFLoader().parseAsync(bytes,'');

 if(signal.aborted){
  disposeModel(gltf.scene);
  throw Error('Security asset loading cancelled.');
 }

 return gltf;
}

async function loadGuard(
 id:SecurityGuardId,
 signal:AbortSignal
){
 const root=new THREE.Group();
 root.name=id==='ace'?'Ace TROO Security':'Brent TROO Security';

 let mixer:THREE.AnimationMixer|undefined;
 let disposed=false;

 const dispose=()=>{
  if(disposed)return;
  disposed=true;
  mixer?.stopAllAction();

  if(mixer)mixer.uncacheRoot(mixer.getRoot());

  disposeModel(root);
  root.clear();
 };

 try{
  const base=await loadAsset(id+'-bodyguard',signal);
  const model=base.scene;
  root.add(model);

  model.updateMatrixWorld(true);

  const bounds=new THREE.Box3().setFromObject(model);
  const size=bounds.getSize(new THREE.Vector3());
  const center=bounds.getCenter(new THREE.Vector3());

  if(bounds.isEmpty()||
     ![size.x,size.y,size.z].every(Number.isFinite)||
     size.y<.001)
   throw Error('Invalid security character dimensions.');

  const scale=GUARD_HEIGHT/size.y;
  const normalized=new THREE.Group();

  normalized.scale.setScalar(scale);
  normalized.position.set(
   -center.x*scale,
   -bounds.min.y*scale,
   -center.z*scale
  );

  normalized.add(model);
  root.add(normalized);

  const clips:THREE.AnimationClip[]=[];

  for(const [suffix,name] of [
   ['walking','Walking'],
   ['running','Running']
  ]){
   const asset=await loadAsset(id+'-'+suffix,signal);

   try{
    const clip=asset.animations.find(a=>a.name===name);

    if(!clip||!Number.isFinite(clip.duration)||clip.duration<=0)
     throw Error('Missing security animation: '+name);

    for(const track of clip.tracks){
     const binding=THREE.PropertyBinding.parseTrackName(track.name);

     if(!THREE.PropertyBinding.findNode(model,binding.nodeName))
      throw Error('Incompatible animation target: '+track.name);
    }

    clips.push(clip.clone());
   }finally{
    disposeModel(asset.scene);
   }
  }

  mixer=new THREE.AnimationMixer(model);

  const actions={
   walk:mixer.clipAction(clips[0]),
   run:mixer.clipAction(clips[1])
  };

  let motion:GuardMotion='idle';
  let active:THREE.AnimationAction|undefined;

  root.visible=false;

  return {
   root,

   pose(
    state:SecurityGuardPose,
    elevation:number,
    dt:number
   ){
    if(disposed)return;

    if(![state.x,state.z,state.yaw,elevation].every(Number.isFinite))
     return;

    root.visible=true;
    root.position.set(state.x,elevation,state.z);
    root.rotation.y=state.yaw+Math.PI;

    if(state.motion!==motion){
     if(state.motion==='idle'){
      active?.stop();
      active=undefined;
     }else{
      const next=actions[state.motion];

      next.reset();
      next.enabled=true;
      next.setEffectiveWeight(1);
      next.setEffectiveTimeScale(1);
      next.setLoop(THREE.LoopRepeat,Infinity);
      next.play();

      if(active&&active!==next)
       active.crossFadeTo(next,.15,false);

      active=next;
     }

     motion=state.motion;
    }

    if(Number.isFinite(dt)&&dt>0)
     mixer?.update(Math.min(dt,.1));
   },

   dispose
  };
 }catch(error){
  dispose();
  throw error;
 }
}

export async function attachSecurityScene(
 scene:THREE.Scene,
 signal:AbortSignal
){
 const ace=await loadGuard('ace',signal);

 try{
  const brent=await loadGuard('brent',signal);

  if(signal.aborted){
   brent.dispose();
   throw Error('Security scene loading cancelled.');
  }

  scene.add(ace.root,brent.root);

  return {
   pose(
    state:SecurityEscort,
    elevation:(p:{x:number;z:number})=>number,
    dt:number
   ){
    ace.pose(state.ace,elevation(state.ace),dt);
    brent.pose(state.brent,elevation(state.brent),dt);
   },

   dispose(){
    ace.dispose();
    brent.dispose();
   }
  };
 }catch(error){
  ace.dispose();
  throw error;
 }
}
