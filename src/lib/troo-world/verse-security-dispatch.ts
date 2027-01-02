import {SENTINEL_HINGE,SENTINEL_DOOR_ANGLE} from './verse-sentinel-door-mesh';
import {SENTINEL_TRANSFER_SECONDS,sentinelTransfer} from './verse-sentinel-transfer';
import type {Point,Rect} from './district-layout';
import type {VerseLayout} from './verse-layout';
import {createSecurityEscort,beginSecurityEscort,stepSecurityEscort,type SecurityEscort,type SecurityVisitor,type SecurityWatchRequest} from './verse-security-escort';
import {canDriveAt,canEnterVehicle,walkingSolidsWithVehicle,type VehicleState} from './verse-vehicle';
import {canWalkVerse} from './verse-navigation';
import {planChauffeurGarageDeparture,planChauffeurPickup} from './verse-chauffeur-routing';
import {planAutoDrive,planPreciseManeuver,startAutoDrive,stepAutoDrive,type AutoPlan,type AutoProgress} from './verse-autopilot';
import {routeToPin} from './verse-gps';
import {GARAGE_BAYS,GARAGE_ROADS,GARAGE_STREET_APPROACH,GARAGE_WALLS,parkedGarageBay} from './troo-garage-geometry';

type Phase='standby'|'boarding'|'entering'|'outbound'|'exiting'|'escorting'|'recall'|'returning'|'unloading';
type Leg={plan:AutoPlan;garage:boolean};
type Pair=SecurityEscort['posts'];
export type SecurityDispatch={
 phase:Phase;requestId:number;car:VehicleState;home:VehicleState;
 escort:SecurityEscort;doors:Pair;posts:Pair;legs:Leg[];index:number;
 progress:AutoProgress|null;elapsed:number;retry:number;cancelled:boolean;
};
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const rect=(p:Point,r=.65):Rect=>({minX:p.x-r,maxX:p.x+r,minZ:p.z-r,maxZ:p.z+r});
const stopped=(p:VehicleState)=>({...p,speed:0,steer:0});
const local=(p:VehicleState,x:number,z:number)=>({x:p.x+x*Math.cos(p.yaw)+z*Math.sin(p.yaw),z:p.z-x*Math.sin(p.yaw)+z*Math.cos(p.yaw)});
const clear=(a:Point,b:Point,solids:readonly Rect[])=>{
 const n=Math.max(1,Math.ceil(dist(a,b)/.2));
 for(let i=0;i<=n;i++)if(!canWalkVerse({x:a.x+(b.x-a.x)*i/n,z:a.z+(b.z-a.z)*i/n},solids))return false;
 return true;
};
const validAuth=(a:SecurityWatchRequest)=>a.source==='watch'&&a.approvedMember&&a.assetsReady&&a.onFoot;
export const securityOccupied=(s:SecurityDispatch)=>['outbound','returning'].includes(s.phase);
export const securityActive=(s:SecurityDispatch)=>!s.cancelled&&['boarding','entering','outbound','exiting','escorting'].includes(s.phase);
export function securityDoors(car:VehicleState,solids:readonly Rect[],layout:VerseLayout):Pair|null{
 if(Math.abs(car.speed)>.01)return null;
 const environment=[...walkingSolidsWithVehicle(car,layout).slice(0,-1),...solids];
 // Check the swept door panels themselves, not merely the guard's endpoint.
 for(const side of [1,-1])for(let i=0;i<=6;i++){
  const angle=SENTINEL_DOOR_ANGLE*i/6;
  for(const length of [.3,.6,.9,1.22]){
   const p=local(car,side*(SENTINEL_HINGE.x+Math.sin(angle)*length),SENTINEL_HINGE.z-Math.cos(angle)*length);
   if(!canWalkVerse(p,environment))return null;
  }
 }
 const walk=[...walkingSolidsWithVehicle(car,layout),...solids];
 // Front left (+X, the model's steering wheel side), front right (-X).
 // Stay beside the actual vehicle footprint; do not exit onto remote sidewalks.
 for(const radius of [2.2,2.5,2.8,3.2,3.6,4]){
  const ace=local(car,radius,.35),brent=local(car,-radius,.35);
  if(canEnterVehicle(ace,car,true)&&canEnterVehicle(brent,car,true)&&canWalkVerse(ace,walk)&&canWalkVerse(brent,walk))return {ace,brent};
 }
 return null;
}
// Other actors and traffic see the moving panels in addition to the vehicle.
export function securityDoorSolids(state:SecurityDispatch):Rect[]{
 if(state.phase!=='entering'&&state.phase!=='exiting'&&state.phase!=='unloading')return [];
 const angle=SENTINEL_DOOR_ANGLE*sentinelTransfer(state.elapsed,state.phase==='entering').door;
 if(angle<.001)return [];
 return [1,-1].flatMap(side=>[.35,.7,1.05,1.22].map(length=>
  rect(local(state.car,side*(SENTINEL_HINGE.x+Math.sin(angle)*length),SENTINEL_HINGE.z-Math.cos(angle)*length),.16)));
}
export function createSecurityDispatch(layout:VerseLayout,solids:readonly Rect[]):SecurityDispatch|null{
 // Reserve a central garage bay, not Imperial's TG-08.
 for(const index of [3,4,2,5]){
  const car=stopped(GARAGE_BAYS[index].pose);
  if(!canDriveAt(car,[],solids,GARAGE_ROADS))continue;
  const doors=securityDoors(car,solids,layout);if(!doors)continue;
  const walk=[...walkingSolidsWithVehicle(car,layout),...solids];
  const posts={ace:local(car,2.45,3.6),brent:local(car,-2.45,3.6)};
  if(!clear(posts.ace,doors.ace,walk)||!clear(posts.brent,doors.brent,walk))continue;
  const escort=createSecurityEscort({...posts.ace,yaw:car.yaw,motion:'idle'},{...posts.brent,yaw:car.yaw,motion:'idle'});
  return {phase:'standby',requestId:0,car,home:car,escort,doors,posts,legs:[],index:0,progress:null,retry:0,elapsed:0,cancelled:false};
 }
 return null;
}
export function summonSecurity(s:SecurityDispatch,auth:SecurityWatchRequest,v:SecurityVisitor):SecurityDispatch{
 if(!validAuth(auth)||!v.grounded||![v.x,v.z,v.yaw].every(Number.isFinite)||s.phase!=='standby')return s;
 return {...s,requestId:s.requestId+1,phase:'boarding',cancelled:false,retry:0,elapsed:0};
}
export function recallSecurity(s:SecurityDispatch):SecurityDispatch{
 if(!securityActive(s))return s;
 const phase=s.phase==='outbound'?'returning':s.phase==='escorting'?'recall':s.phase;
 return {...s,phase,cancelled:true,car:stopped(s.car),legs:[],index:0,progress:null,retry:0};
}
export function dismissSecurity(s:SecurityDispatch,auth:SecurityWatchRequest,requestId:number){
 return validAuth(auth)&&requestId===s.requestId?recallSecurity(s):s;
}
function end(car:VehicleState,plan:AutoPlan){return stopped({...car,...(plan.segments.at(-1)?.end??car)});}
function routeOut(s:SecurityDispatch,v:SecurityVisitor,layout:VerseLayout,solids:readonly Rect[]):Leg[]|null{
 let car=s.car;const legs:Leg[]=[];
 if(!canDriveAt(car,[],solids)){
  const plan=planChauffeurGarageDeparture(car,layout,[...solids,rect(v)]);
  if(!plan)return null;
  legs.push({plan,garage:true});car=end(car,plan);
 }
 const pickup=planChauffeurPickup(car,v,layout,solids,true);
 if(!pickup)return null;
 const parked=end(car,pickup.plan),doors=securityDoors(parked,[...solids,rect(v)],layout);
 if(!doors)return null;
 legs.push({plan:pickup.plan,garage:false});return legs;
}
function routeHome(s:SecurityDispatch,layout:VerseLayout,solids:readonly Rect[]):Leg[]|null{
 let car=s.car;const legs:Leg[]=[];
 if(canDriveAt(car,[],solids)){
  const route=routeToPin(car,GARAGE_STREET_APPROACH,layout);
  const plan=route&&planAutoDrive(car,route,layout,solids);
  if(!plan)return null;
  legs.push({plan,garage:false});car=end(car,plan);
 }
 // The generic maneuver tolerance can finish near a painted bay edge.
 // Try small alignment corrections, but require actual full-body parking.
 for(const [x,z,yaw] of [[0,0,0],[0,-.45,-.07],[0,.45,.07],[-.4,0,0],[.4,0,0],[0,-.45,0],[0,.45,0]]){
  const goal={x:s.home.x+x,z:s.home.z+z,yaw:s.home.yaw+yaw};
  const park=planPreciseManeuver(car,goal,layout,[...solids,...GARAGE_WALLS],GARAGE_ROADS);
  if(!park||parkedGarageBay(end(car,park))?.id!==parkedGarageBay(s.home)?.id)continue;
  if(!securityDoors(end(car,park),solids,layout))continue;
  legs.push({plan:park,garage:true});return legs;
 }
 return null;
}
function foot(s:SecurityDispatch,v:SecurityVisitor,dt:number,layout:VerseLayout,solids:readonly Rect[],target:Pair){
 const escort=stepSecurityEscort({...s.escort,phase:'returning',posts:target},{...v,grounded:true},dt,p=>canWalkVerse(p,[...walkingSolidsWithVehicle(s.car,layout),...solids]));
 return {...s,escort};
}
function atDoors(s:SecurityDispatch){return dist(s.escort.ace,s.doors.ace)<.48&&dist(s.escort.brent,s.doors.brent)<.48;}
function seatedExit(s:SecurityDispatch,doors:Pair,phase:Phase):SecurityDispatch{
 const pose=(p:Point,side:number)=>({...p,yaw:s.car.yaw+side*Math.PI/2,motion:'idle' as const});
 return {...s,doors,phase,elapsed:0,escort:{...s.escort,phase:'standby',ace:pose(doors.ace,1),brent:pose(doors.brent,-1)}};
}
/** Service uses exactly the same continuous car primitives as Imperial and patrol.
 * No instantaneous car repositioning. A blocked plan is retried from its actual pose. */
export function stepSecurityDispatch(s:SecurityDispatch,v:SecurityVisitor,dt:number,layout:VerseLayout,solids:readonly Rect[]):SecurityDispatch{
 if(!Number.isFinite(dt)||dt<=0||s.phase==='standby')return s;
 dt=Math.min(dt,.1);
 const drivingSolids=[...solids,rect(v)];
 if(s.phase==='boarding'||s.phase==='recall'){
  const doors=securityDoors(s.car,[...solids,rect(v)],layout);if(!doors)return s;
  const next=foot({...s,doors},v,dt,layout,solids,doors);
  if(!atDoors(next))return next;
  return {...next,phase:'entering',elapsed:0};
 }
 if(s.phase==='entering'){
  const doors=securityDoors(s.car,drivingSolids,layout);
  if(!doors||dist(doors.ace,s.doors.ace)>.01||dist(doors.brent,s.doors.brent)>.01)return s;
  if(s.elapsed+dt<SENTINEL_TRANSFER_SECONDS)return {...s,elapsed:s.elapsed+dt};
  return {...s,phase:s.cancelled?'returning':'outbound',elapsed:0,legs:[],index:0,progress:null,retry:0};
 }
 if(s.phase==='outbound'||s.phase==='returning'){
  let next=s;
  if(!s.progress){
   if(s.retry>0)return {...s,retry:Math.max(0,s.retry-dt)};
   if(s.phase==='outbound'&&!v.grounded)return s;
   const legs=s.phase==='outbound'?routeOut(s,v,layout,solids):routeHome(s,layout,drivingSolids);
   if(!legs?.length)return {...s,retry:2};
   next={...s,legs,index:0,progress:startAutoDrive(legs[0].plan)};
  }
  const leg=next.legs[next.index];
  const result=stepAutoDrive(next.car,leg.plan,next.progress!,dt,drivingSolids,leg.garage?GARAGE_ROADS:[]);
  next={...next,car:result.car,progress:result.state};
  if(result.state.status==='blocked')return {...next,legs:[],index:0,progress:null,retry:2};
  if(result.state.status!=='arrived')return next;
  const index=next.index+1;
  if(index<next.legs.length)return {...next,index,progress:startAutoDrive(next.legs[index].plan)};
  // Don't let the occupants climb out into a new obstacle or moving visitor.
  const doors=securityDoors(next.car,drivingSolids,layout);
  if(!doors)return next;
  if(next.phase==='outbound'&&(!v.grounded||dist(next.car,v)>30))
   return {...next,legs:[],index:0,progress:null,retry:1};
  return seatedExit(next,doors,next.phase==='outbound'?'exiting':'unloading');
 }
 if(s.phase==='exiting'||s.phase==='unloading'){
  const doors=securityDoors(s.car,drivingSolids,layout);
  if(!doors||dist(doors.ace,s.doors.ace)>.01||dist(doors.brent,s.doors.brent)>.01)return s;
  if(s.elapsed+dt<SENTINEL_TRANSFER_SECONDS)return {...s,elapsed:s.elapsed+dt};
  if(s.phase==='exiting'&&!s.cancelled){
   if(!v.grounded)return s;
   const escort=beginSecurityEscort({...s.escort,phase:'standby'}, {source:'watch',approvedMember:true,assetsReady:true,onFoot:true},v);
   return {...s,phase:'escorting',escort,elapsed:0};
  }
  if(s.phase==='exiting')return {...s,phase:'recall',elapsed:0};
  const next=foot(s,v,dt,layout,solids,s.posts);
  if(dist(next.escort.ace,s.posts.ace)<.48&&dist(next.escort.brent,s.posts.brent)<.48)
   return {...next,phase:'standby',cancelled:false,legs:[],progress:null,elapsed:0};
  return {...next,elapsed:SENTINEL_TRANSFER_SECONDS};
 }
 if(s.phase==='escorting'){
  return {...s,escort:stepSecurityEscort(s.escort,v,dt,p=>canWalkVerse(p,[...walkingSolidsWithVehicle(s.car,layout),...solids]))};
 }
 return s;
}
