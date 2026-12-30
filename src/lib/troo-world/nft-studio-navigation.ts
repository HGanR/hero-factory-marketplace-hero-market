import * as THREE from 'three';
import {fromInteriorLocal,toInteriorLocal,type InteriorFrame} from './stadium-navigation';
export const NFT_FLOOR=.36;
export const NFT_ENTRY=[0,NFT_FLOOR+1.7,7.6] as [number,number,number];
export function nftStudioEntry(frame:InteriorFrame){
 return {position:fromInteriorLocal(NFT_ENTRY,frame),lookAt:fromInteriorLocal([0,1.8,1.8],frame)};
}
/** Ground-level gallery in the existing V4 shell. Bounds and floor measured from the actual GLB. */
export function nftStudioWalker(frame:InteriorFrame,findModel:()=>THREE.Object3D|undefined){
 const ray=new THREE.Raycaster(),direction=new THREE.Vector3(),side=new THREE.Vector3();
 const floor=frame.position[1]+NFT_FLOOR*frame.scale,eye=1.7*frame.scale;
 let cached:THREE.Object3D|undefined,blockers:THREE.Mesh[]=[];
 return {floor:()=>floor,move:(from:[number,number,number],wanted:[number,number,number]):[number,number,number]=>{
  const root=findModel();if(!root)return from;
  root.updateWorldMatrix(true,true);
  if(root!==cached){cached=root;blockers=[];root.traverse(n=>{if((n as THREE.Mesh).isMesh&&n.visible)blockers.push(n as THREE.Mesh)})}
  let p=toInteriorLocal(from,frame);const target=toInteriorLocal(wanted,frame);
  const dx=target[0]-p[0],dz=target[2]-p[2],count=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.10));
  const step=(x:number,z:number)=>{
   if(x< -10.5||x>10.5||z< -8.3||z>8.8)return false;
   const start=fromInteriorLocal([p[0],0,p[2]],frame),end=fromInteriorLocal([x,0,z],frame);
   direction.set(end[0]-start[0],0,end[2]-start[2]);const length=direction.length();if(length<1e-8)return true;
   direction.normalize();side.set(-direction.z,0,direction.x);
   for(const h of [.55,1.0,1.55])for(const offset of [-.17,0,.17]){
    ray.set(new THREE.Vector3(start[0],floor+h*frame.scale,start[2]).addScaledVector(side,offset*frame.scale),direction);ray.far=length+.17*frame.scale;
    if(ray.intersectObjects(blockers,false).length)return false;
   }
   p=[x,0,z];return true;
  };
  for(let i=0;i<count;i++)if(!step(p[0]+dx/count,p[2]+dz/count)){if(!step(p[0]+dx/count,p[2]))step(p[0],p[2]+dz/count)}
  const result=fromInteriorLocal(p,frame);result[1]=floor+eye;return result;
 }};
}
