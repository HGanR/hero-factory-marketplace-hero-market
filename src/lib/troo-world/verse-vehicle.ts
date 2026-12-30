import {PARKED_CARS,type Point} from './district-layout';
import {canWalkVerse,verseSolids,onRoad,roadCovers} from './verse-navigation';
import {defaultVerseLayout,STREET_SOLIDS,intersects,type VerseLayout} from './verse-layout';
export const SUV_ROUTE='/troo-verse/vehicles/luxury-suv-v2.glb';
export const SUV_PARKED_ROUTE='/troo-verse/vehicles/luxury-suv-parked-v2.glb';
export const SUV_PALETTES=['#162d39','#e9e2d3','#713b3c','#667b79','#1f232d'] as const;
export const VEHICLE_START_INDEX=0;
export type VehicleState=Point&{yaw:number;speed:number;steer:number};
export const DRIVE_START:VehicleState={...PARKED_CARS[VEHICLE_START_INDEX],yaw:Math.PI,speed:0,steer:0};
/** Full connected road network, with conservative collision footprint. */
export function vehicleFootprint(p:VehicleState){
 const c=Math.abs(Math.cos(p.yaw)),s=Math.abs(Math.sin(p.yaw)),hx=c*1.27+s*3.02,hz=s*1.27+c*3.02;
 return {minX:p.x-hx,maxX:p.x+hx,minZ:p.z-hz,maxZ:p.z+hz};
}
export function canDriveAt(p:VehicleState,pedestrians:readonly Point[]=[]){
 if(![p.x,p.z,p.yaw,p.speed,p.steer].every(Number.isFinite))return false;
 const b=vehicleFootprint(p);
 if(!roadCovers(b)||STREET_SOLIDS.some(r=>intersects(b,r)))return false;
 if(PARKED_CARS.some((q,i)=>i!==VEHICLE_START_INDEX&&b.minX<q.x+1.27&&b.maxX>q.x-1.27&&b.minZ<q.z+3.02&&b.maxZ>q.z-3.02))return false;
 return !pedestrians.some(q=>!Number.isFinite(q.x)||!Number.isFinite(q.z)||(q.x>b.minX-.8&&q.x<b.maxX+.8&&q.z>b.minZ-.8&&q.z<b.maxZ+.8));
}
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export function stepVehicle(p:VehicleState,throttle:number,turn:number,dt:number,pedestrians:readonly Point[]=[]):VehicleState{
 if(!Number.isFinite(dt)||dt<=0||dt>.1||!Number.isFinite(throttle)||!Number.isFinite(turn)||!canDriveAt(p,pedestrians))return {...p,speed:0};
 const force=clamp(throttle,-1,1),speed=force?clamp(p.speed+force*dt*(force<0?6:4),-3,10):Math.sign(p.speed)*Math.max(0,Math.abs(p.speed)-2.4*dt);
 const steer=clamp(turn,-1,1)*(.42+.30*Math.max(0,1-Math.abs(speed)/6)),yaw=p.yaw+Math.tan(steer)*speed*dt/3.2;
 const next={x:p.x+Math.sin(yaw)*speed*dt,z:p.z+Math.cos(yaw)*speed*dt,yaw,speed,steer};
 return canDriveAt(next,pedestrians)?next:{...p,speed:0,steer};
}
export function canEnterVehicle(visitor:Point,car:VehicleState,authenticated:boolean){
 return authenticated&&Number.isFinite(visitor.x)&&Number.isFinite(visitor.z)&&Math.hypot(visitor.x-car.x,visitor.z-car.z)<=4.7&&Math.abs(car.speed)<.25;
}
export function vehicleExit(car:VehicleState,layout:VerseLayout=defaultVerseLayout()){
 if(Math.abs(car.speed)>=.25)return null;
 // Find the closest safe non-road exit around the car, including horizontal streets.
 const solids=walkingSolidsWithVehicle(car,layout);
 for(let radius=2.2;radius<=14;radius+=.6)for(let i=0;i<16;i++){
  const a=car.yaw+Math.PI/2+(i%2?1:-1)*Math.ceil(i/2)*Math.PI/8,p={x:car.x+Math.sin(a)*radius,z:car.z+Math.cos(a)*radius};
  if(!onRoad(p)&&canWalkVerse(p,solids))return p;
 }
 return null;
}

export function walkingSolidsWithVehicle(car:VehicleState,layout:VerseLayout=defaultVerseLayout()){
 const staticRects=PARKED_CARS.filter((_,i)=>i!==VEHICLE_START_INDEX).map(p=>vehicleFootprint({...p,yaw:0,speed:0,steer:0}));
 return [...verseSolids(layout),...staticRects,vehicleFootprint(car)];
}
