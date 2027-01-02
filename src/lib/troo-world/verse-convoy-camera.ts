import type {VehicleState} from './verse-vehicle';
type Point3={x:number;y:number;z:number};
export type ConvoyCamera={eye:Point3;target:Point3};
/** Elevated three-quarter view frames the actual nearby vehicles, rather than teleporting the convoy. */
export function convoyCameraPose(lead:VehicleState,followers:readonly VehicleState[]):ConvoyCamera{
 const group=[lead,...followers.filter(v=>Number.isFinite(v.x)&&Number.isFinite(v.z)&&Math.hypot(v.x-lead.x,v.z-lead.z)<=65)];
 const x=group.reduce((sum,p)=>sum+p.x,0)/group.length,z=group.reduce((sum,p)=>sum+p.z,0)/group.length;
 const radius=Math.max(5,...group.map(p=>Math.hypot(p.x-x,p.z-z)+3.5));
 const back=Math.max(10,radius*1.35),side=Math.max(8,radius*1.25),height=Math.max(7,radius*.93);
 const s=Math.sin(lead.yaw),c=Math.cos(lead.yaw);
 return {eye:{x:x-s*back+c*side,y:height,z:z-c*back-s*side},target:{x,y:1.2,z}};
}
export function smoothConvoyCamera(previous:ConvoyCamera|null,next:ConvoyCamera,dt:number):ConvoyCamera{
 if(!previous)return next;
 const alpha=1-Math.exp(-4*Math.max(0,Math.min(.1,dt)));
 const lerp=(p:Point3,q:Point3)=>({x:p.x+(q.x-p.x)*alpha,y:p.y+(q.y-p.y)*alpha,z:p.z+(q.z-p.z)*alpha});
 return {eye:lerp(previous.eye,next.eye),target:lerp(previous.target,next.target)};
}
