import * as THREE from 'three';
import {fromInteriorLocal,toInteriorLocal,type InteriorFrame} from './stadium-navigation';

const SURFACE=/^(Slab_[012]|Landing_[012]|Step_[01]_\d+|Studio_Ground_Stair_Approach|Studio_Upper_Stair_Approach|Floor1_Reception__floor_wood)$/;

/**
 * V9 has a 35 cm gap between Slab_1 and the second stair flight.
 * Add a real, visible landing at the slab's height, leading to Step_1_0.
 * The rest of the navigation uses the original model's physical surfaces.
 */
export function addStudioUpperApproach(root:THREE.Object3D){
 if(root.getObjectByName('Studio_Upper_Stair_Approach'))return;
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(2.95,.24,1.04),new THREE.MeshStandardMaterial({color:'#25283b',roughness:.72}));
 mesh.name='Studio_Upper_Stair_Approach';
 mesh.position.set(8.225,4.08,-2.49);
 mesh.receiveShadow=true;
 root.add(mesh);
 return mesh;
}

// The actual V9 shell, production console, mic and stair structure stay in place.
export const STUDIO_V9_FURNITURE=[
 {x0:-7.15,x1:-2.85,z0:1.0,z1:2.8}, // original production desk
 {x0:.55,x1:3.95,z0:6.4,z1:7.85}, // stacked keyboard station
 {x0:-1.0,x1:1.8,z0:-7.9,z1:-6.45}, // rack, electronic pads
 {x0:-6.9,x1:-6.65,z0:-7.35,z1:-3.45}, // booth west
 {x0:-6.9,x1:-2.3,z0:-7.35,z1:-7.10}, // booth rear
 {x0:-2.55,x1:-2.3,z0:-7.35,z1:-3.45}, // booth east
 {x0:-6.9,x1:-4.05,z0:-3.68,z1:-3.45}, // booth window; 1.5m walk-in doorway
] as const;
/** Remove the merged old interior walls/furniture only while inside this building.
 * The original panel meshes sealed the booth opening and crossed the landing.
 */
export function prepareStudioInterior(root:THREE.Object3D){
 const old:Array<[THREE.Object3D,boolean]>=[];
 const names=/^Floor2_(ControlRoom|LiveRoom|VocalBooth)__(?!carpet$)|^Floor3_Penthouse__(purple_panel|velvet_red|metal|green)$/;
 root.traverse(n=>{if(names.test(n.name)){old.push([n,n.visible]);n.visible=false}});
 const marker=new THREE.Group();marker.name='V9_Interior_Refined';root.add(marker);
 return ()=>{marker.removeFromParent();old.forEach(([n,visible])=>{n.visible=visible})};
}

/** V9 uses a 20x18m shell, unlike the smaller legacy studio. */
export function studioV9Walker(frame:InteriorFrame,findModel:()=>THREE.Object3D|undefined,canClimb:()=>boolean=()=>true){
 const ray=new THREE.Raycaster(),origin=new THREE.Vector3(),down=new THREE.Vector3(0,-1,0);
 const normal=new THREE.Vector3(),normalMatrix=new THREE.Matrix3();
 const eye=1.7*frame.scale,maxStep=.30*frame.scale;
 let floor=frame.position[1]+.02*frame.scale,cachedRoot:THREE.Object3D|undefined,surfaces:THREE.Mesh[]=[];
 return {floor:()=>floor,move:(from:[number,number,number],wanted:[number,number,number]):[number,number,number]=>{
  const root=findModel();if(!root)return from;
  if(root!==cachedRoot||!surfaces.length){
   root.updateWorldMatrix(true,true);cachedRoot=root;surfaces=[];
   root.traverse(node=>{if((node as THREE.Mesh).isMesh&&node.visible&&SURFACE.test(node.name))surfaces.push(node as THREE.Mesh)});
  }
  if(!surfaces.length)return from;
  let p=toInteriorLocal(from,frame);const target=toInteriorLocal(wanted,frame);
  floor=from[1]-eye;
  const count=Math.max(1,Math.ceil(Math.hypot(target[0]-p[0],target[2]-p[2])/.08));
  const dx=(target[0]-p[0])/count,dz=(target[2]-p[2])/count;
  const step=(x:number,z:number)=>{
   if(x< -9.5||x>9.5||z< -8.5||z>8.5)return false;
   const w=fromInteriorLocal([x,0,z],frame);
   origin.set(w[0],floor+maxStep+.001*frame.scale,w[2]);
   ray.set(origin,down);ray.far=2*maxStep+.002*frame.scale;
   const hit=ray.intersectObjects(surfaces,false).find(h=>h.face&&normal.copy(h.face.normal).applyMatrix3(normalMatrix.getNormalMatrix(h.object.matrixWorld)).normalize().y>.8&&Math.abs(h.point.y-floor)<=maxStep+.001*frame.scale);
   if(!hit)return false;
   const localFloor=(hit.point.y-frame.position[1])/frame.scale;
   if(root.getObjectByName('V9_Interior_Refined')&&Math.abs(localFloor-4.2)<.08&&
      STUDIO_V9_FURNITURE.some(b=>x>b.x0-.16&&x<b.x1+.16&&z>b.z0-.16&&z<b.z1+.16))return false;
   // On reservation revocation, allow retreat but never climb further into the rooms.
   if(!canClimb()&&hit.point.y>floor+.015*frame.scale&&hit.point.y>frame.position[1]+.30*frame.scale)return false;
   floor=hit.point.y;p=[x,0,z];return true;
  };
  for(let i=0;i<count;i++)if(!step(p[0]+dx,p[2]+dz)){if(!step(p[0]+dx,p[2]))step(p[0],p[2]+dz)}
  const result=fromInteriorLocal(p,frame);result[1]=floor+eye;return result;
 }};
}
