import * as THREE from 'three';
import {fromInteriorLocal,toInteriorLocal,type InteriorFrame} from './stadium-navigation';

export const NFT_FLOOR=.36;
export const NFT_SECOND=5.125,NFT_THIRD=9.725;
export const NFT_ENTRY=[0,NFT_FLOOR+1.7,7.6] as [number,number,number];
export function nftStudioEntry(frame:InteriorFrame){
 return {position:fromInteriorLocal(NFT_ENTRY,frame),lookAt:fromInteriorLocal([0,1.8,1.8],frame)};
}
type Surface={x0:number;x1:number;z0:number;z1:number;y:number;thickness:number};
const surface=(x0:number,x1:number,z0:number,z1:number,y:number,thickness=.25):Surface=>({x0,x1,z0,z1,y,thickness});
const STEPS=23,FRONT=.3,BACK=-7.75;
// The V4 asset's two flights occupy the same horizontal lane. Split them
// within the existing 3m stairwell and retain the measured slab elevations.
const flight=(upper:boolean)=>Array.from({length:STEPS},(_,i)=>{
 const d=(FRONT-BACK)/STEPS;
 const z=upper?BACK+i*d:FRONT-(i+1)*d;
 const base=upper?NFT_SECOND:NFT_FLOOR,end=upper?NFT_THIRD:NFT_SECOND;
 return surface(upper?9.02:7.55,upper?10.45:8.98,z,z+d,base+(end-base)*(i+1)/STEPS,.22);
});
export const NFT_SURFACES:readonly Surface[]=[
 surface(-11.5,11.5,-9.5,9.5,NFT_FLOOR,.08),
 surface(-11.5,7.5,-9.5,9.5,NFT_SECOND),
 surface(7.5,10.5,.3,9.5,NFT_SECOND),
 surface(7.5,10.5,-9.5,BACK,NFT_SECOND),
 surface(-11.5,7.5,-9.5,9.5,NFT_THIRD),
 surface(7.5,10.5,FRONT,9.5,NFT_THIRD),
 surface(7.5,10.5,-9.5,BACK,NFT_THIRD),
 ...flight(false),...flight(true),
];
export type FurnitureBounds={floor:number;x0:number;x1:number;z0:number;z1:number};
export const NFT_FURNITURE:readonly FurnitureBounds[]=[
 // All ground and gallery desks live west of the dedicated stair aisle.
 ...[NFT_FLOOR,NFT_SECOND,NFT_THIRD].flatMap(floor=>[-6,0,5].map(x=>({floor,x0:x-1.55,x1:x+1.55,z0:-1.65,z1:-.35}))),
 {floor:NFT_FLOOR,x0:-1.9,x1:1.9,z0:1.9,z1:3.1},
];
/** Interior-only replacement of the existing V4 well; no source GLB is mutated. */
export function installNFTStairs(root:THREE.Object3D):()=>void{
 if(root.getObjectByName('NFT_Interior_Stairs'))return ()=>{};
 const original=root.getObjectByName('floor') as THREE.Mesh|undefined;
 if(!original?.isMesh)return ()=>{};
 const savedVisible=original.visible;original.visible=false;
 const group=new THREE.Group();group.name='NFT_Interior_Stairs';
 const mat=new THREE.MeshStandardMaterial({color:'#252c40',roughness:.72,metalness:.18});
 const edge=new THREE.MeshBasicMaterial({color:'#479ac7'});
 const geometry=new THREE.BoxGeometry(1,1,1);
 const box=(x:number,y:number,z:number,w:number,h:number,d:number,material:THREE.Material,name:string)=>{
  const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.position.set(x,y,z);mesh.scale.set(w,h,d);group.add(mesh);
 };
 for(const [i,s] of NFT_SURFACES.entries()){
  if(i===0)continue; // Actual V4 ground slab remains visible.
  box((s.x0+s.x1)/2,s.y-s.thickness/2,(s.z0+s.z1)/2,s.x1-s.x0,s.thickness,s.z1-s.z0,mat,'NFT_Walk_Surface_'+i);
  if(i>=7)box((s.x0+s.x1)/2,s.y+.004,i<7+STEPS?s.z1-.024:s.z0+.024,s.x1-s.x0-.08,.008,.036,edge,'NFT_Stair_Nosing');
 }
 // Remove only the original merged stair rails/nosings inside the well,
 // leaving every facade, sign, exterior pipe and remaining furnishing intact.
 root.updateWorldMatrix(true,true);
 const inverse=root.matrixWorld.clone().invert(),restores:Array<()=>void>=[];
 for(const name of ['trim','cyan','purple','navy','screen']){
  const mesh=root.getObjectByName(name) as THREE.Mesh|undefined;
  if(!mesh?.isMesh)continue;
  const originalGeometry=mesh.geometry,position=originalGeometry.getAttribute('position'),indices=originalGeometry.index;
  const matrix=inverse.clone().multiply(mesh.matrixWorld),v=new THREE.Vector3(),keep:number[]=[];
  const within=(i:number)=>{v.fromBufferAttribute(position,i).applyMatrix4(matrix);const well=['trim','cyan','purple'].includes(name)&&v.x>=7.44&&v.x<=10.56&&v.z>=-7.96&&v.z<=.36&&v.y>.39&&v.y<10.9;
   const desk=NFT_FURNITURE.slice(0,9).some(b=>v.y>b.floor+.10&&v.y<b.floor+2.7&&v.x>=b.x0-.1&&v.x<=b.x1+.1&&v.z>=b.z0-.15&&v.z<=b.z1+.15);
   return well||desk};
  for(let i=0;i<(indices?.count??position.count);i+=3){const a=indices?indices.getX(i):i,b=indices?indices.getX(i+1):i+1,c=indices?indices.getX(i+2):i+2;if(!(within(a)&&within(b)&&within(c)))keep.push(a,b,c)}
  const next=originalGeometry.clone();next.setIndex(keep);mesh.geometry=next;restores.push(()=>{mesh.geometry=originalGeometry;next.dispose()});
 }
 // Protective continuous center divider and exterior-side handrails on
 // each flight. The adjacent full-height slab edge is not a walking path.
 for(const upper of [false,true]){
  const stairs=flight(upper);
  for(const x of upper?[9.02,10.45]:[7.55,8.98]){
   for(let i=0;i<stairs.length;i+=3){const s=stairs[i];box(x,s.y+.49,(s.z0+s.z1)/2,.035,.98,.035,mat,'NFT_Rail_Post')}
   const first=stairs[0],last=stairs[stairs.length-1],a=new THREE.Vector3(x,first.y+.98,(first.z0+first.z1)/2),b=new THREE.Vector3(x,last.y+.98,(last.z0+last.z1)/2);
   const rail=new THREE.Mesh(geometry,mat);rail.name='NFT_Handrail';rail.position.copy(a).lerp(b,.5);rail.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize());rail.scale.set(.055,a.distanceTo(b),.055);group.add(rail);
  }
 }
 // Guard the open slab edges, with the only exits at the actual landings.
 for(const y of [NFT_SECOND,NFT_THIRD]){
  box(7.48,y+.48,(BACK+FRONT)/2,.055,.96,FRONT-BACK,mat,'NFT_Well_Guard');
  box(7.48,y+.99,(BACK+FRONT)/2,.075,.055,FRONT-BACK,edge,'NFT_Well_Guard_Trim');
 }
 // Batch the replacement steps, handrails and trim into two draw calls.
 const parts=group.children.slice() as THREE.Mesh[];
 for(const material of [mat,edge]){
  const matching=parts.filter(m=>m.material===material);
  const batch=new THREE.InstancedMesh(geometry,material,matching.length);
  batch.name=material===mat?'NFT_Stair_Surfaces_Batched':'NFT_Stair_Trim_Batched';
  matching.forEach((mesh,i)=>{mesh.updateMatrix();batch.setMatrixAt(i,mesh.matrix);mesh.removeFromParent()});
  batch.instanceMatrix.needsUpdate=true;batch.computeBoundingSphere();group.add(batch);
 }
 root.add(group);
 return ()=>{group.removeFromParent();original.visible=savedVisible;restores.forEach(fn=>fn());geometry.dispose();mat.dispose();edge.dispose()};
}

/** Local surface steps correspond exactly to the installed physical surfaces. */
export function nftStudioWalker(frame:InteriorFrame,findModel:()=>THREE.Object3D|undefined){
 let floor=frame.position[1]+NFT_FLOOR*frame.scale;
 const eye=1.7*frame.scale,stepLimit=.27;
 return {floor:()=>floor,move:(from:[number,number,number],wanted:[number,number,number]):[number,number,number]=>{
  const root=findModel();if(!root)return from;
  const fitted=!!root.getObjectByName('NFT_Interior_Stairs');
  let p=toInteriorLocal(from,frame);let height=p[1]-1.7;
  const target=toInteriorLocal(wanted,frame),dx=target[0]-p[0],dz=target[2]-p[2];
  const count=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.08));
  const step=(x:number,z:number)=>{
   if(x< -10.5||x>10.5||z< -9.2||z>8.8)return false;
   const surfaces=fitted?NFT_SURFACES:NFT_SURFACES.slice(0,1);
   const candidate=surfaces.filter(s=>x>=s.x0&&x<=s.x1&&z>=s.z0&&z<=s.z1&&Math.abs(s.y-height)<=stepLimit).sort((a,b)=>b.y-a.y)[0];
   if(!candidate)return false;
   // Keep the visitor clear of the open-well guard except at its ends.
   if(height>4.85&&Math.abs(p[0]-7.5)>.001&&(p[0]-7.5)*(x-7.5)<=0&&z>BACK&&z<FRONT)return false;
   if(z>BACK+.02&&z<FRONT-.02&&height>NFT_FLOOR+.27&&height<NFT_THIRD-.12&&(p[0]-9)*(x-9)<=0&&Math.abs(p[0]-9)>.001)return false;
   if(NFT_FURNITURE.some(b=>Math.abs(candidate.y-b.floor)<.05&&x>b.x0-.14&&x<b.x1+.14&&z>b.z0-.14&&z<b.z1+.14))return false;
   height=candidate.y;p=[x,height+1.7,z];return true;
  };
  for(let i=0;i<count;i++)if(!step(p[0]+dx/count,p[2]+dz/count)){if(!step(p[0]+dx/count,p[2]))step(p[0],p[2]+dz/count)}
  floor=frame.position[1]+height*frame.scale;const result=fromInteriorLocal(p,frame);result[1]=floor+eye;return result;
 }};
}
