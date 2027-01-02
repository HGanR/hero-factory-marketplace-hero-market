import {PARKED_CARS,type Point,type Rect} from './district-layout';
import {canWalkVerse,verseSolids,onRoad,bodyBounds,bodyOverlapsRect,roadCoversBody} from './verse-navigation';
import {defaultVerseLayout,STREET_SOLIDS,ROAD_RECTS,type VerseLayout} from './verse-layout';
export const SUV_ROUTE='/troo-verse/vehicles/luxury-suv-v2.glb';
export const SUV_PARKED_ROUTE='/troo-verse/vehicles/luxury-suv-parked-v2.glb';
export const SUV_PALETTES=['#162d39','#e9e2d3','#713b3c','#667b79','#1f232d'] as const;
export const VEHICLE_START_INDEX=0;
export type VehicleState=Point&{yaw:number;speed:number;steer:number};
// Northbound lane: double-yellow outer edge .15 m to
// the parked vehicle envelope at 5.05 - 1.27 = 3.78 m. Offset slightly toward the curb for boarding. No steering snap.
export const VERSE_PARKED_CARS=PARKED_CARS.map((p,i)=>({x:i===VEHICLE_START_INDEX?2.2:Math.sign(p.x)*5.05,z:p.z}));
export const DRIVE_START:VehicleState={...VERSE_PARKED_CARS[VEHICLE_START_INDEX],yaw:Math.PI,speed:0,steer:0};
// The supplied DriverSeat marker is (.4,.76,.1), with +Z forward.
export const SUV_DRIVER_EYE={x:.4,y:1.64,z:-.10,pitch:-.20} as const;
// Measured original Imperial seat clearance.
// +Z is forward; all three sampled driver sightlines are clear.
export const IMPERIAL_DRIVER_EYE={
 x:.40,y:1.35,z:.05,pitch:-.25
} as const;

// Dedicated executive rear-seat camera for chauffeur service.
export const IMPERIAL_PASSENGER_EYE={
 x:-.20,y:1.38,z:-1.25,pitch:-.018
} as const;

export type DriverEye={
 x:number;y:number;z:number;pitch:number
};

export function driverCameraPose(
 p:VehicleState,
 eye:DriverEye=SUV_DRIVER_EYE
){
 const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
 const x=p.x+eye.x*c+eye.z*s,z=p.z-eye.x*s+eye.z*c,y=eye.y+.02;
 return {x,y,z,targetX:x+8*s,targetY:y+8*eye.pitch,targetZ:z+8*c};
}
/**
 * Rear passenger view toward the gap between the front seats.
 * This profile is separate from manual vehicle operation.
 */
export function imperialPassengerCameraPose(p:VehicleState){
 const pose=driverCameraPose(p,IMPERIAL_PASSENGER_EYE);
 const offset=.36;

 return {
  ...pose,
  targetX:pose.targetX+offset*Math.cos(p.yaw),
  targetZ:pose.targetZ-offset*Math.sin(p.yaw)
 };
}

export const MAX_DRIVE_SPEED=10,MAX_BOOST_SPEED=17,MAX_TURN_SPEED=2.5;
const body=(p:VehicleState)=>({...p,halfWidth:1.27,halfLength:3.02});
export function vehicleFootprint(p:VehicleState){return bodyBounds(body(p));}
const parkedRects=VERSE_PARKED_CARS.filter((_,i)=>i!==VEHICLE_START_INDEX).map(p=>vehicleFootprint({...p,yaw:0,speed:0,steer:0}));
export function canDriveAt(p:VehicleState,pedestrians:readonly Point[]=[],obstacles:readonly Rect[]=[],extraRoads:readonly Rect[]=[]){
 if(![p.x,p.z,p.yaw,p.speed,p.steer].every(Number.isFinite))return false;
 const b=body(p);
 if(!roadCoversBody(b,extraRoads)||STREET_SOLIDS.some(r=>bodyOverlapsRect(b,r))||parkedRects.some(r=>bodyOverlapsRect(b,r))||obstacles.some(r=>bodyOverlapsRect(b,r)))return false;
 // Test the actual oriented car body against a pedestrian safety radius.
 const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
 return !pedestrians.some(q=>{if(!Number.isFinite(q.x)||!Number.isFinite(q.z))return true;
  const dx=q.x-p.x,dz=q.z-p.z,side=Math.max(0,Math.abs(dx*c-dz*s)-b.halfWidth),front=Math.max(0,Math.abs(dx*s+dz*c)-b.halfLength);
  return side*side+front*front<.8*.8;
 });
}
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export const IMPERIAL_SPEED_LIMITS={
 garage:5*.44704,
 city:25*.44704,
 open:50*.44704,
 boost:60*.44704
} as const;

const IMPERIAL_BRAKING=8;

/**
 * Determine a forward speed limit from the actual street geometry,
 * intersection approaches and existing full-body collision checks.
 * All values are meters per second.
 */
export function imperialSpeedLimit(
 p:VehicleState,
 turn:number,
 boost:boolean,
 pedestrians:readonly Point[]=[],
 obstacles:readonly Rect[]=[],
 extraRoads:readonly Rect[]=[]
){
 const limits=IMPERIAL_SPEED_LIMITS;

 if(![p.x,p.z,p.yaw,p.speed,p.steer,turn]
  .every(Number.isFinite))return 0;

 if(extraRoads.some(r=>bodyOverlapsRect(body(p),r)))
  return limits.garage;

 if(Math.abs(turn)>.15)return limits.city;

 const dx=Math.sin(p.yaw);
 const dz=Math.cos(p.yaw);
 const horizontal=Math.abs(dx)>Math.abs(dz);

 // Higher speeds are restricted to aligned, straight roads.
 if(Math.max(Math.abs(dx),Math.abs(dz))<.985)
  return limits.city;

 const longitudinal=horizontal?p.x:p.z;
 const lateral=horizontal?p.z:p.x;
 const positive=(horizontal?dx:dz)>0;

 const dimensions=(r:Rect)=>{
  const lo=horizontal?r.minX:r.minZ;
  const hi=horizontal?r.maxX:r.maxZ;
  const left=horizontal?r.minZ:r.minX;
  const right=horizontal?r.maxZ:r.maxX;
  return {lo,hi,left,right,along:hi-lo,across:right-left};
 };

 const roads=ROAD_RECTS.map(dimensions);

 const parallel=roads.filter(r=>
  r.along>r.across*2&&
  longitudinal>=r.lo&&longitudinal<=r.hi&&
  lateral>=r.left&&lateral<=r.right
 );

 if(!parallel.length)return limits.city;

 let limit=boost?limits.boost:limits.open;

 // Find the nearest upcoming intersection.
 let junction=Infinity;

 for(const r of roads){
  if(r.across<=r.along*2||
     lateral<r.left||lateral>r.right)continue;

  const entry=positive?r.lo-longitudinal:longitudinal-r.hi;
  const departure=positive?r.hi-longitudinal:longitudinal-r.lo;

  if(departure< -4)continue;

  junction=Math.min(junction,Math.max(0,entry-4));
 }

 limit=Math.min(limit,Math.sqrt(
  limits.city*limits.city+2*IMPERIAL_BRAKING*junction
 ));

 // Check the clear road ahead using existing oriented collision
 // envelopes, including parked cars, garage walls and pedestrians.
 const horizon=limits.boost*limits.boost/
  (2*IMPERIAL_BRAKING)+8;

 for(let distance=2.5;distance<=horizon;distance+=2.5){
  const sample={
   ...p,
   x:p.x+dx*distance,
   z:p.z+dz*distance,
   speed:0,
   steer:0
  };

  if(!canDriveAt(sample,pedestrians,obstacles,extraRoads)){
   const clear=Math.max(0,distance-4.5);
   limit=Math.min(limit,Math.sqrt(2*IMPERIAL_BRAKING*clear));
   break;
  }
 }

 return limit;
}

export function stepVehicle(p:VehicleState,throttle:number,turn:number,dt:number,pedestrians:readonly Point[]=[],obstacles:readonly Rect[]=[],boost=false,extraRoads:readonly Rect[]=[],profile:'suv'|'imperial'='suv'):VehicleState{
 if(!Number.isFinite(dt)||dt<=0||dt>.1||!Number.isFinite(throttle)||!Number.isFinite(turn)||!canDriveAt(p,pedestrians,obstacles,extraRoads))return {...p,speed:0};
 const force=clamp(throttle,-1,1),input=clamp(turn,-1,1),turning=Math.abs(input)>.15;
 const inGarage=extraRoads.some(r=>bodyOverlapsRect(body(p),r));
 const limit=profile==='imperial'
  ?imperialSpeedLimit(
   p,input,boost&&force>0,pedestrians,obstacles,extraRoads
  )
  :inGarage?3:boost&&!turning&&force>0?MAX_BOOST_SPEED:MAX_DRIVE_SPEED;

 const braking=profile==='imperial'?IMPERIAL_BRAKING:5;
 const reverseLimit=profile==='imperial'&&inGarage
  ?-IMPERIAL_SPEED_LIMITS.garage:-3;
 let speed=force?clamp(p.speed+force*dt*(force<0?6:boost&&!turning?7:4),reverseLimit,Math.max(limit,p.speed-braking*dt)):Math.sign(p.speed)*Math.max(0,Math.abs(p.speed)-2.4*dt);
 // Enforce adaptive limits even while coasting.
 if(profile==='imperial'&&speed>limit){
  speed=Math.min(speed,Math.max(limit,p.speed-braking*dt));
 }
 // Keep regular road speed on straight segments; active steering smoothly brakes to
 // a walking-speed turn instead of fighting the collision boundary at 22 mph.
 if(turning){
  const limit=Math.abs(input)>.55?MAX_TURN_SPEED:5;
  if(Math.abs(speed)>limit)speed=Math.sign(speed)*Math.max(limit,Math.abs(p.speed)-14*dt);
 }
 const steer=input*(.42+.38*Math.max(0,1-Math.abs(speed)/8));
 // Integrate in short substeps to avoid crossing obstacles or concave curb corners.
 const count=Math.max(1,Math.ceil(Math.max(dt/.025,Math.abs(speed)*dt/.25)));let current={...p,speed,steer};
 for(let i=0;i<count;i++){
  const ds=speed*dt/count,yaw=current.yaw+Math.tan(steer)*ds/3.2;
  const next={x:current.x+Math.sin(yaw)*ds,z:current.z+Math.cos(yaw)*ds,yaw,speed,steer};
  if(!canDriveAt(next,pedestrians,obstacles,extraRoads))return {...current,speed:0,steer};
  current=next;
 }
 return current;
}
export function canEnterVehicle(visitor:Point,car:VehicleState,authenticated:boolean){
 return authenticated&&Number.isFinite(visitor.x)&&Number.isFinite(visitor.z)&&Math.hypot(visitor.x-car.x,visitor.z-car.z)<=4.7&&Math.abs(car.speed)<.25;
}
/** A close, collision-free door approach for the Go to SUV shortcut.
 * Unlike exiting to a sidewalk, boarding may start on the road alongside the parked car. */
export function vehicleBoardingPoint(car:VehicleState,layout:VerseLayout=defaultVerseLayout(),extraSolids:readonly Rect[]=[]){
 if(Math.abs(car.speed)>=.25)return null;
 const solids=[...walkingSolidsWithVehicle(car,layout),...extraSolids];
 for(const radius of [2.2,2.8,3.4,4,4.6])for(const offset of [Math.PI/2,-Math.PI/2,Math.PI/4,-Math.PI/4,3*Math.PI/4,-3*Math.PI/4]){
  const a=car.yaw+offset,p={x:car.x+Math.sin(a)*radius,z:car.z+Math.cos(a)*radius};
  if(canWalkVerse(p,solids)&&canEnterVehicle(p,car,true))return p;
 }
 return null;
}
export function vehicleExit(car:VehicleState,layout:VerseLayout=defaultVerseLayout(),extraSolids:readonly Rect[]=[]){
 if(Math.abs(car.speed)>=.25)return null;
 // Find the closest safe non-road exit around the car, including horizontal streets.
 const solids=[...walkingSolidsWithVehicle(car,layout),...extraSolids];
 for(let radius=2.2;radius<=14;radius+=.6)for(let i=0;i<16;i++){
  const a=car.yaw+Math.PI/2+(i%2?1:-1)*Math.ceil(i/2)*Math.PI/8,p={x:car.x+Math.sin(a)*radius,z:car.z+Math.cos(a)*radius};
  if(!onRoad(p)&&canWalkVerse(p,solids))return p;
 }
 return null;
}

export function walkingSolidsWithVehicle(car:VehicleState,layout:VerseLayout=defaultVerseLayout()){
 return [...verseSolids(layout),...parkedRects,vehicleFootprint(car)];
}
