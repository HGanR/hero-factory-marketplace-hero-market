import {canStand,DISTRICT_LIMIT,EYE_HEIGHT,walkingHeight,type Point} from './district-layout';
export type CameraMode='orbit'|'first'|'third';
export const CAMERA_MODES:readonly CameraMode[]=['orbit','first','third'];
export const ORBIT_START={yaw:.45,elevation:.92,radius:114};
const bounded=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export function orbitPose(yaw:number,elevation:number,radius:number){
 const r=bounded(radius,55,150),e=bounded(elevation,.35,1.48),horizontal=r*Math.cos(e);
 return {x:Math.sin(yaw)*horizontal,y:r*Math.sin(e),z:Math.cos(yaw)*horizontal,targetX:0,targetY:6,targetZ:0};
}
/** Pull the camera forward to avoid passing through facades, walls, parked cars, and world bounds. */
export function followPose(position:Point,yaw:number,pitch:number, stand:(p:Point)=>boolean=canStand, height:(p:Point)=>number=walkingHeight) {
 const ground=height(position),desired=4.8;
 let distance=0;
 for(let d=.12;d<=desired;d+=.12){
  const next={x:position.x+Math.sin(yaw)*d,z:position.z+Math.cos(yaw)*d};
  if(!stand(next))break;distance=d;
 }
 return {x:position.x+Math.sin(yaw)*distance,y:ground+EYE_HEIGHT+Math.min(1.5,distance*.31),z:position.z+Math.cos(yaw)*distance,targetX:position.x-Math.sin(yaw)*2,targetY:ground+EYE_HEIGHT+Math.tan(bounded(pitch,-.8,.8))*2,targetZ:position.z-Math.cos(yaw)*2,distance};
}
export function districtCameraBounds(){return {width:DISTRICT_LIMIT.maxX-DISTRICT_LIMIT.minX,length:DISTRICT_LIMIT.maxZ-DISTRICT_LIMIT.minZ};}
