'use client';
import { useMemo, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { constrainTownCamera, type Point3, type TownBox } from '@/lib/troo-world/town-collision';
import { retractVisitorView, visitorFollowView } from '@/lib/troo-world/visitor-view';

/** Presentation only: the walking controller and all collision/pose consumers use eyeCamera. */
export default function TownWalkingView({active,thirdPerson,eyeCamera,eyeHeight,inside,volumes,interiorKey,officeKey,showPortrait}:{
  active:boolean;thirdPerson:boolean;eyeCamera:THREE.Camera;eyeHeight:number;inside:boolean;
  volumes:MutableRefObject<TownBox[]>;interiorKey?:string;officeKey?:string|null;
  showPortrait:MutableRefObject<boolean>;
}) {
  const {camera,scene}=useThree();
  const {rotation,ray,origin,direction}=useMemo(()=>({
    rotation:new THREE.Euler(0,0,0,'YXZ'),ray:new THREE.Raycaster(),
    origin:new THREE.Vector3(),direction:new THREE.Vector3(),
  }),[]);
  useFrame(()=>{
    showPortrait.current=false;
    if(!active)return;
    camera.position.copy(eyeCamera.position);
    camera.quaternion.copy(eyeCamera.quaternion);
    if(thirdPerson){
      rotation.setFromQuaternion(eyeCamera.quaternion,'YXZ');
      const eye=eyeCamera.position.toArray() as Point3;
      const {position,target,scale}=visitorFollowView(eye,rotation.y,rotation.x,eyeHeight,inside);
      let safe=position;
      if(!inside){
        // The same cached exterior solids used by the visitor, with a smaller camera clearance.
        safe=retractVisitorView(eye,position,constrainTownCamera(eye,position,volumes.current,false,.2));
      }else{
        // Raycast the current interior only. Never call the stateful floor/walking solver for the camera.
        let root:THREE.Object3D|undefined;
        if(officeKey)root=scene.getObjectByName('Imported '+officeKey);
        else if(interiorKey)scene.traverseVisible(node=>{if(node.userData.staticBuildingKey===interiorKey)root=node;});
        if(root){
          origin.fromArray(eye);
          direction.fromArray(position).sub(origin);
          const length=direction.length();
          ray.set(origin,direction.normalize());
          ray.near=.02*scale;ray.far=length;
          const hit=ray.intersectObject(root,true).find(h=>{
            if(/^COL_(?:wall|.*rail|.*divider|.*parapet|.*column)/i.test(h.object.name))return true;
            for(let node:THREE.Object3D|null=h.object;node;node=node.parent){
              if(!node.visible)return false;
              if(node===root)break;
            }
            return true;
          });
          if(hit)safe=origin.clone().addScaledVector(direction,Math.max(0,hit.distance-.22*scale)).toArray() as Point3;
        }
      }
      camera.position.fromArray(safe);
      if(camera.position.distanceTo(eyeCamera.position)>.65*scale){
        camera.lookAt(...target);
        showPortrait.current=true;
      }else{
        // Very tight corners (or an elevator) may have no room for a trailing camera.
        camera.position.copy(eyeCamera.position);
        camera.quaternion.copy(eyeCamera.quaternion);
      }
    }
    camera.updateMatrixWorld(true);
  },-2);
  return null;
}
