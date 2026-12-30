'use client';
import {useEffect,useRef,type MutableRefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {townMeshBounds} from '@/lib/troo-world/town-mesh-bounds';
import {constrainTownCamera,type TownBox,type Point3} from '@/lib/troo-world/town-collision';

/** Only marked exterior solids participate; terrain, roads, NPCs, labels and sky do not. */
export function collectTownVolumes(scene:THREE.Object3D,walking=false):TownBox[]{
 const boxes:TownBox[]=[];
 scene.updateWorldMatrix(true,true);
 scene.traverseVisible(root=>{
  if(root.userData.townSolid!==true)return;
  const box=new THREE.Box3();
  root.traverseVisible(node=>{
   const mesh=node as THREE.Mesh;if(!mesh.isMesh)return;
   if(walking&&/ground|patio|plaza|paver|landscap|terrain|sidewalk|road|selection ring|placeholder|^COL_|^TRIGGER_/i.test(mesh.name))return;
   const bounds=townMeshBounds(mesh);
   if(bounds.isEmpty())return;
   if(walking&&(bounds.min.y>2.65||bounds.max.y<0.1))return;
   if(walking&&(root.userData.staticBuildingKey||root.userData.airportPlacementKey)){
    if(bounds.max.y-bounds.min.y<.15)return;
    if([...bounds.min.toArray(),...bounds.max.toArray()].every(Number.isFinite))boxes.push({min:bounds.min.toArray() as Point3,max:bounds.max.toArray() as Point3});
   }else box.union(bounds);
  });
  if(box.isEmpty()||![...box.min.toArray(),...box.max.toArray()].every(Number.isFinite))return;
  boxes.push({min:box.min.toArray() as Point3,max:box.max.toArray() as Point3});
 });
 return boxes;
}
export default function TownCameraCollision({active,walking,revision,orbitRef,movementCamera,walkingVolumes}:{active:boolean;walking:boolean;revision:unknown;orbitRef:React.RefObject<any>;movementCamera?:THREE.Camera;walkingVolumes?:MutableRefObject<TownBox[]>}){
 const {camera:renderCamera,scene}=useThree();const camera=walking&&movementCamera?movementCamera:renderCamera;const previous=useRef<Point3|null>(null),volumes=useRef<TownBox[]>([]),elapsed=useRef(1);
 useEffect(()=>{previous.current=null;elapsed.current=1;},[active,walking,revision]);
 // Registered after the outdoor controller. Drei OrbitControls updates at priority -1.
 // Walk collision precedes the follow camera; orbit collision still runs after OrbitControls.
 useFrame((_,delta)=>{
  if(!active){previous.current=null;return;}
  elapsed.current+=delta;if(elapsed.current>=0.25){volumes.current=collectTownVolumes(scene,walking);elapsed.current=0;if(walking&&walkingVolumes)walkingVolumes.current=volumes.current;}
  const wanted=camera.position.toArray() as Point3;
  const safe=constrainTownCamera(previous.current??wanted,wanted,volumes.current,walking);
  if(safe.some((v,i)=>Math.abs(v-wanted[i])>1e-7)){
   camera.position.fromArray(safe);
   if(!walking&&orbitRef.current){orbitRef.current.update();camera.position.fromArray(safe);camera.lookAt(orbitRef.current.target);}
  }
  previous.current=safe;
 }, walking ? -3 : 0);
 return null;
}
