import * as THREE from 'three';
import {terrainLibraryAssetForModel} from './terrain-library';
import {fromInteriorLocal,toInteriorLocal,type InteriorFrame} from './stadium-navigation';
import {STOREFRONT,LEVEL2_STORE,storefrontForModel} from '../world-assets/storefront';
export const isRecordingStudio=(p:{glbUrl:string})=>p.glbUrl.split(/[?#]/)[0]==='/models/world-assets/troo_town_recording_studio.glb';
export const isStudioV9=(p:{glbUrl:string})=>p.glbUrl.split(/[?#]/)[0]==='/models/world-assets/TROO-Studio-V9-Materials.glb';
export const isOffice=(p:{glbUrl:string})=>!!storefrontForModel(p.glbUrl)||isRecordingStudio(p)||isStudioV9(p);
export const BUILDING_NAMES:Record<string,string>={'nexus-tower':'Nexus Tower','meridian-tower':'Meridian Tower','troothhertz-tower':'Troothhertz Tower','stadium-elyseum':'TROOTHHERTZ Stadium','veritas-school':'Veritas'};
export function importedBuildingName(p:{glbUrl:string;elementKey:string}){return storefrontForModel(p.glbUrl)?.name??terrainLibraryAssetForModel(p.glbUrl)?.name??(p.elementKey.startsWith('airport-')?'Airport':p.elementKey);}
export function officeEntry(frame:InteriorFrame&{glbUrl?:string}){if(frame.glbUrl&&(isRecordingStudio({glbUrl:frame.glbUrl})||isStudioV9({glbUrl:frame.glbUrl})))return{position:fromInteriorLocal([0,1.72,3.8],frame),lookAt:fromInteriorLocal([-2.5,1.2,-2.6],frame)};return{position:fromInteriorLocal([4.5,2.15,2.8],frame),lookAt:fromInteriorLocal([0,2.15,-2],frame)};}
/** Read the supplied model's walkable collision meshes, including its sloping stair ramps. */
export function officeWalker(frame:InteriorFrame&{glbUrl?:string},findModel:()=>THREE.Object3D|undefined){
 if(frame.glbUrl&&(isRecordingStudio({glbUrl:frame.glbUrl})||isStudioV9({glbUrl:frame.glbUrl}))){
  const eye=1.7*frame.scale;let floor=frame.position[1]+.02*frame.scale;
  const ray=new THREE.Raycaster(),origin=new THREE.Vector3(),down=new THREE.Vector3(0,-1,0);
  return{floor:()=>floor,move:(from:[number,number,number],wanted:[number,number,number]):[number,number,number]=>{
   const root=findModel();if(!root)return from;root.updateWorldMatrix(true,true);
   const surfaces:THREE.Object3D[]=[];const v9=isStudioV9({glbUrl:frame.glbUrl!});root.traverse(n=>{if((n as THREE.Mesh).isMesh&&(/^(Stairs__concrete|Floor1_Reception__floor_wood|Floor2_(ControlRoom|LiveRoom|VocalBooth)__carpet|Floor3_Penthouse__floor_wood)$/.test(n.name)||(v9&&/^(Step_[01]_\d+|Landing_[012]|Studio_Ground_Stair_Approach)$/.test(n.name))))surfaces.push(n)});
   let p=toInteriorLocal(from,frame);const target=toInteriorLocal(wanted,frame);floor=from[1]-eye;
   const count=Math.max(1,Math.ceil(Math.hypot(target[0]-p[0],target[2]-p[2])/.1)),dx=(target[0]-p[0])/count,dz=(target[2]-p[2])/count;
   const step=(x:number,z:number)=>{if(Math.abs(x)>5.85||Math.abs(z)>4.85)return false;const w=fromInteriorLocal([x,0,z],frame);origin.set(w[0],floor+.32*frame.scale,w[2]);ray.set(origin,down);ray.far=.64*frame.scale;const hit=ray.intersectObjects(surfaces,false).find(h=>h.face&&h.face.normal.y>.5);if(!hit)return false;floor=hit.point.y;p=[x,0,z];return true;};
   for(let i=0;i<count;i++){if(!step(p[0]+dx,p[2]+dz)){if(!step(p[0]+dx,p[2]))step(p[0],p[2]+dz)}}
   const result=fromInteriorLocal(p,frame);result[1]=floor+eye;return result;
  }};
 }
 const exteriorTower=frame.glbUrl===LEVEL2_STORE.modelUrl;
 let floor=frame.position[1]+.45*frame.scale;const eye=1.7*frame.scale,ray=new THREE.Raycaster();
 const surface=(x:number,z:number,y:number)=>{
  const root=findModel();if(!root)return undefined;root.updateWorldMatrix(true,true);
  const meshes:THREE.Object3D[]=[];root.traverse(n=>{if((n as THREE.Mesh).isMesh&&(exteriorTower?/^COL_(plaza|plinth|floor[23]_slab|roof_slab|balcony_f[23]_floor|tower_s[123]_(?:lane[AB]_ramp|mid_landing|platform)|entry_steps_ramp)$/:/^COL_(plinth|floor[23]_slab|stairs_.*(?:ramp|landing)|entry_steps_ramp)$/).test(n.name))meshes.push(n)});
  ray.set(new THREE.Vector3(x,y+.3*frame.scale,z),new THREE.Vector3(0,-1,0));ray.far=.7*frame.scale;
  return ray.intersectObjects(meshes,false)[0]?.point.y;
 };
 return{
  floor:()=>floor,
  move:(from:[number,number,number],wanted:[number,number,number]):[number,number,number]=>{
   let p=toInteriorLocal(from,frame);const end=toInteriorLocal(wanted,frame);floor=from[1]-eye;
   const count=Math.max(1,Math.ceil(Math.hypot(end[0]-p[0],end[2]-p[2])/.15)),dx=(end[0]-p[0])/count,dz=(end[2]-p[2])/count;
   const step=(x:number,z:number)=>{
    const maxZ=(floor-frame.position[1])/frame.scale<3.3?3.7:6.55;
    x=Math.max(exteriorTower?-13.1:-7.65,Math.min(exteriorTower?13.1:7.65,x));z=Math.max(exteriorTower?-8.1:-5.65,Math.min(exteriorTower?12.1:maxZ,z));
    if(exteriorTower){
     const root=findModel();if(!root)return false;root.updateWorldMatrix(true,true);const blockers:THREE.Object3D[]=[];root.traverse(n=>{if((n as THREE.Mesh).isMesh&&/^COL_(wall_|.*rail|tower_(?:outer_wall|far_wall|divider|column_)|.*platform_guard|roof_parapet_|pool|roof_service|tree_)/.test(n.name))blockers.push(n)});
     const start=fromInteriorLocal([p[0],0,p[2]],frame),end=fromInteriorLocal([x,0,z],frame),direction=new THREE.Vector3(end[0]-start[0],0,end[2]-start[2]),length=direction.length();
     if(length>0){ray.set(new THREE.Vector3(start[0],floor+.8*frame.scale,start[2]),direction.normalize());ray.far=length+.16*frame.scale;if(ray.intersectObjects(blockers,false).length)return false;}
    }
    const target=fromInteriorLocal([x,0,z],frame),height=surface(target[0],target[2],floor);
    if(height===undefined||Math.abs(height-floor)>.31*frame.scale)return false;
    p=[x,0,z];floor=height;return true;
   };
   for(let i=0;i<count;i++){if(!step(p[0]+dx,p[2]+dz)){if(!step(p[0]+dx,p[2]))step(p[0],p[2]+dz)}}
   const result=fromInteriorLocal(p,frame);result[1]=floor+eye;return result;
  },
 };
}
