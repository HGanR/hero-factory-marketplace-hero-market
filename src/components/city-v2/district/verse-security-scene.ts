import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {securityOccupied,type SecurityDispatch} from '../../../lib/troo-world/verse-security-dispatch';
import type {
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
 const response=await fetch(name.startsWith('/')?name:ASSET_ROOT+name+'.glb',{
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

  const boneMap=new Map<string,THREE.Bone>();
  model.traverse(o=>{if(o instanceof THREE.Bone)boneMap.set(o.name.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^mixamorig[0-9]*/,''),o);});
  const bind=[...boneMap.values()].map(b=>({b,p:b.position.clone(),q:b.quaternion.clone(),s:b.scale.clone()}));
  function restore(){for(const {b,p,q,s} of bind){b.position.copy(p);b.quaternion.copy(q);b.scale.copy(s);}}
  function aim(name:string,childName:string,direction:THREE.Vector3){
   const bone=boneMap.get(name),child=boneMap.get(childName);
   if(!bone||!child||!bone.parent)return;
   root.updateWorldMatrix(true,true);
   const current=child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
   const target=direction.normalize().applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
   const delta=new THREE.Quaternion().setFromUnitVectors(current,target);
   const parent=bone.parent.getWorldQuaternion(new THREE.Quaternion());
   bone.quaternion.copy(parent.clone().invert().multiply(delta).multiply(parent).multiply(bone.quaternion));
  }
  let seated=false;
  let motion:GuardMotion|undefined;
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
    if(seated){restore();seated=false;motion=undefined;}
    root.position.set(state.x,elevation,state.z);
    root.rotation.y=state.yaw+Math.PI;

    if(state.motion!==motion){
     if(state.motion==='idle'){
      mixer?.stopAllAction();
      active=undefined;
      restore();
      for(const side of ['left','right']){
       aim(side+'arm',side+'forearm',new THREE.Vector3(side==='left'?.12:-.12,-1,0));
       aim(side+'forearm',side+'hand',new THREE.Vector3(0,-1,-.07));
      }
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

   sit(x:number,z:number,yaw:number,hipY:number){
    root.visible=true;
    root.position.set(x,0,z);
    root.rotation.y=yaw+Math.PI;
    if(!seated){
     mixer?.stopAllAction();active=undefined;restore();
     for(const side of ['left','right']){
      aim(side+'upleg',side+'leg',new THREE.Vector3(0,-.08,-1));
      aim(side+'leg',side+'foot',new THREE.Vector3(0,-1,.15));
      aim(side+'arm',side+'forearm',new THREE.Vector3(side==='left'?.18:-.18,-.6,-.75));
      aim(side+'forearm',side+'hand',new THREE.Vector3(0,id==='ace'?.1:-.6,-1));
     }
     seated=true;
    }
    root.updateWorldMatrix(true,true);
    const hips=boneMap.get('hips');
    if(hips)root.position.y+=hipY-hips.getWorldPosition(new THREE.Vector3()).y;
   },
   dispose
  };
 }catch(error){
  dispose();
  throw error;
 }
}

export async function attachSecurityScene(scene:THREE.Scene,signal:AbortSignal){
 const ace=await loadGuard('ace',signal);
 let brent:Awaited<ReturnType<typeof loadGuard>>|undefined;
 const vehicle=new THREE.Group();
 vehicle.name='TROO Sentinel security SUV';
 try{
  brent=await loadGuard('brent',signal);
  const car=await loadAsset('/troo-verse/vehicles/troo-sentinel-wheel-rig.glb',signal);
  vehicle.add(car.scene);
  const wheelNames=['FL','FR','RL','RR'];
  const wheels=wheelNames.map(id=>car.scene.getObjectByName('Wheel_'+id));
  const pivots=wheelNames.map(id=>car.scene.getObjectByName('Steer_'+id));
  if(wheels.some(w=>!w)||pivots.some(w=>!w)||
    !car.scene.getObjectByName('Seat_FL')||!car.scene.getObjectByName('Seat_FR'))
   throw Error('Sentinel wheel or seat rig incomplete.');
  if(signal.aborted)throw Error('Security scene loading cancelled.');
  scene.add(ace.root,brent.root,vehicle);
  const passenger=brent;
  let spin=0;
  return {
   pose(state:SecurityDispatch,elevation:(p:{x:number;z:number})=>number,dt:number){
    const {car,escort}=state;
    vehicle.position.set(car.x,.015,car.z);
    vehicle.rotation.y=car.yaw;
    spin+=car.speed*dt/.518;
    wheels.forEach(w=>{if(w)w.rotation.x=spin;});
    pivots.forEach((w,i)=>{if(w)w.rotation.y=i<2?car.steer:0;});
    const fraction=securityOccupied(state)?1:state.phase==='entering'?Math.min(1,state.elapsed/.7):
      state.phase==='exiting'||state.phase==='unloading'?Math.max(0,1-state.elapsed/.7):0;
    for(const [id,guard,side] of [['ace',ace,1],['brent',passenger,-1]] as const){
     if(fraction<=0){guard.pose(escort[id],elevation(escort[id]),dt);continue;}
     // Seat_FL is the steering side of the original model. Seat_FR is Brent's.
     const x=side*.47,z=.15,c=Math.cos(car.yaw),s=Math.sin(car.yaw);
     const seat={x:car.x+x*c+z*s,z:car.z-x*s+z*c};
     const from=state.phase==='entering'?escort[id]:state.doors[id];
     guard.sit(THREE.MathUtils.lerp(from.x,seat.x,fraction),THREE.MathUtils.lerp(from.z,seat.z,fraction),
       car.yaw,THREE.MathUtils.lerp(elevation(from)+.95,.91,fraction));
    }
   },
   dispose(){ace.dispose();passenger.dispose();disposeModel(vehicle);}
  };
 }catch(error){ace.dispose();brent?.dispose();disposeModel(vehicle);throw error;}
}
