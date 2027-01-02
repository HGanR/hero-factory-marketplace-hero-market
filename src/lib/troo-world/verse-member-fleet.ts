import type {Point,Rect} from './district-layout';
import {GARAGE_BAYS,GARAGE_BOUNDS,GARAGE_ROADS,garageContains} from './troo-garage-geometry';
import {canDriveAt,canEnterVehicle,vehicleFootprint,type VehicleState} from './verse-vehicle';
export type MemberCarId='suv'|'imperial';
export type ParkedMemberCars=Partial<Record<MemberCarId,VehicleState>>;
export const MEMBER_CAR_NAMES:Record<MemberCarId,string>={suv:'Luxury SUV',imperial:'TROO Imperial'};
/** The selected car lives in the existing drive state; only inactive cars live here.
 * Swapping changes selection, not physical positions, and never transfers occupancy. */
export function selectMemberCar(active:MemberCarId,current:VehicleState,parked:ParkedMemberCars,target:MemberCarId,locked:boolean){
 if(locked||active===target||Math.abs(current.speed)>=.25)return null;
 const next=parked[target];
 if(!next||!Object.values(next).every(Number.isFinite)||Math.abs(next.speed)>=.25)return null;
 const remaining={...parked,[active]:{...current,speed:0,steer:0}};
 delete remaining[target];
 return {id:target,car:{...next,speed:0,steer:0},parked:remaining};
}
export function inactiveMemberFootprints(parked:ParkedMemberCars):Rect[]{
 return Object.values(parked).map(vehicleFootprint);
}
/** A car across a solid garage wall is not within boarding reach. */
export function memberCarReachable(visitor:Point,car:VehicleState,obstacles:readonly Rect[]){
 if(!canEnterVehicle(visitor,car,true))return false;
 const distance=Math.hypot(visitor.x-car.x,visitor.z-car.z),steps=Math.max(1,Math.ceil(distance/.15));
 for(let i=0;i<=steps;i++){
  const t=i/steps,x=visitor.x+(car.x-visitor.x)*t,z=visitor.z+(car.z-visitor.z)*t;
  if(obstacles.some(r=>x>=r.minX&&x<=r.maxX&&z>=r.minZ&&z<=r.maxZ))return false;
 }
 return true;
}
export function nearestMemberCar(visitor:Point,active:MemberCarId,current:VehicleState,parked:ParkedMemberCars,reachable:(id:MemberCarId,car:VehicleState)=>boolean){
 let best:MemberCarId|null=null,distance=Infinity;
 for(const id of [active,...Object.keys(parked) as MemberCarId[]]){
  const car=id===active?current:parked[id];
  if(!car||!reachable(id,car))continue;
  const d=Math.hypot(visitor.x-car.x,visitor.z-car.z);
  if(d<distance-.15){distance=d;best=id;}
 }
 return best;
}

/** Keep the exterior camera inside the open garage rather than behind a wall.
 * A close overhead view preserves visibility when reversing near a wall. */
export function memberGarageCamera(car:VehicleState){
 if(!garageContains(car))return null;
 const dx=Math.sin(car.yaw),dz=Math.cos(car.yaw);
 const x=Math.max(GARAGE_BOUNDS.minX+.9,Math.min(GARAGE_BOUNDS.maxX-.9,car.x-dx*7));
 const z=Math.max(GARAGE_BOUNDS.minZ+.9,Math.min(GARAGE_BOUNDS.maxZ-.9,car.z-dz*7));
 const distance=Math.hypot(x-car.x,z-car.z);
 return {x,z,y:distance<4?4.85:3.65,targetX:car.x+dx*.8,targetZ:car.z+dz*.8,targetY:1.1};
}

/** The personal SUV is assigned to TG-07; never force a spawn through an obstruction. */
export function personalSuvGarageSpawn(obstacles:readonly Rect[]):VehicleState|null{
 const car={...GARAGE_BAYS[6].pose};
 return canDriveAt(car,[],obstacles,GARAGE_ROADS)?car:null;
}
