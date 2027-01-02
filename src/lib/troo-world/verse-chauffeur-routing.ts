import {planChauffeurPickupWalk} from './verse-chauffeur-pickup-walk';
import {
 planChauffeurWalking,type ChauffeurWalkingPlan
} from './verse-chauffeur-walking';
import type {Rect} from './district-layout';
import type {VerseLayout} from './verse-layout';
import {
 canDriveAt,
 type VehicleState
} from './verse-vehicle';
import {
 GARAGE_ROADS,
 GARAGE_WALLS,
 GARAGE_STREET_APPROACH,
 TROO_GARAGE_SITE
} from './troo-garage-geometry';
import {
 planPreciseManeuver,
 type AutoPlan
} from './verse-autopilot';

/**
 * Depart from the Imperial's actual parked position.
 * The normal GPS route begins only after the vehicle
 * has physically reached the connected city street.
 */
export function planChauffeurGarageDeparture(
 car:VehicleState,
 layout:VerseLayout,
 obstacles:readonly Rect[]=[]
):AutoPlan|null{
 if(!Object.values(car).every(Number.isFinite)||
    Math.abs(car.speed)>.01)
  return null;

 const inGarage=GARAGE_ROADS.some(r=>
  car.x>=r.minX&&car.x<=r.maxX&&
  car.z>=r.minZ&&car.z<=r.maxZ
 );

 if(!inGarage)return null;

 const walls=[...GARAGE_WALLS,...obstacles];

 for(const side of [1,-1]){
  const goal={
   ...GARAGE_STREET_APPROACH,
   yaw:TROO_GARAGE_SITE.yaw+side*Math.PI/2
  };

  if(!canDriveAt({...goal,speed:0,steer:0},[],walls))
   continue;

  const plan=planPreciseManeuver(
   car,goal,layout,walls,GARAGE_ROADS
  );

  if(!plan)continue;

  const end=plan.segments.at(-1)?.end??car;

  if(!canDriveAt({...end,speed:0,steer:0},[],walls))
   continue;

  return plan;
 }

 return null;
}


import type {Point} from './district-layout';
import {
 routeToPin,
 streetAxes
} from './verse-gps';
import {
 planAutoDrive
} from './verse-autopilot';
import {
 canWalkVerse,
 verseSolids
} from './verse-navigation';
import {
 vehicleFootprint,
 vehicleBoardingPoint
} from './verse-vehicle';
import {
 memberCarReachable
} from './verse-member-fleet';

export type ChauffeurPickupPlan={
 service?:ChauffeurWalkingPlan;
 plan:AutoPlan;
 stop:Point;
 boarding:Point;
 walkingDistance:number;
 walkingPath?:Point[];
};

const distance=(a:Point,b:Point)=>
 Math.hypot(a.x-b.x,a.z-b.z);

function clearWalkingPath(
 from:Point,to:Point,solids:readonly Rect[]
){
 const steps=Math.max(1,Math.ceil(distance(from,to)/.25));

 for(let i=0;i<=steps;i++){
  const t=i/steps;
  if(!canWalkVerse({
   x:from.x+(to.x-from.x)*t,
   z:from.z+(to.z-from.z)*t
  },solids))return false;
 }

 return true;
}

/**
 * Select a reachable pickup stop on the connected city roads.
 * The Imperial must reach this stop by continuous driving.
 */
export function planChauffeurPickup(
 car:VehicleState,
 visitor:Point,
 layout:VerseLayout,
 obstacles:readonly Rect[]=[],
 requireService=false
):ChauffeurPickupPlan|null{

 const preferred=findChauffeurPickup(
  car,visitor,layout,obstacles,requireService,false
 );

 if(preferred||!requireService)return preferred;

 return findChauffeurPickup(
  car,visitor,layout,obstacles,true,true
 );
}

function findChauffeurPickup(
 car:VehicleState,
 visitor:Point,
 layout:VerseLayout,
 obstacles:readonly Rect[],
 requireService:boolean,
 expanded:boolean
):ChauffeurPickupPlan|null{

 if(![visitor.x,visitor.z,...Object.values(car)]
    .every(Number.isFinite)||
    Math.abs(car.speed)>.01||
    !canDriveAt(car,[],obstacles))
  return null;

 const solids=[
  ...verseSolids(layout),
  ...obstacles
 ];

 if(!canWalkVerse(visitor,solids))return null;

 // Protect the requesting visitor during route planning.
 const drivingObstacles=[
  ...obstacles,
  {
   minX:visitor.x-.55,maxX:visitor.x+.55,
   minZ:visitor.z-.55,maxZ:visitor.z+.55
  }
 ];

 // Preserve the original non-service routing profile.
 const pickupRadius=expanded?55:20;
 const walkingLimit=expanded?75:25;
 const attemptLimit=expanded?28:8;

 const candidates:Point[]=[visitor];

 for(const street of streetAxes()){
  for(const offset of (
   expanded
    ?[0,-5,5,-10,10,-16,16,-24,24,-36,36,-48,48]
    :[0,-5,5,-10,10]
  )){
   const coordinate=street.axis==='x'?visitor.x:visitor.z;
   const t=Math.max(
    street.min+3.1,
    Math.min(street.max-3.1,coordinate+offset)
   );

   const point=street.axis==='x'
    ?{x:t,z:street.fixed}
    :{x:street.fixed,z:t};

   if(distance(visitor,point)<=pickupRadius)
    candidates.push(point);
  }
 }

 candidates.sort(
  (a,b)=>distance(a,visitor)-distance(b,visitor)
 );

 const seen=new Set<string>();
 let attempts=0;

 for(const pin of candidates){
  const route=routeToPin(car,pin,layout);
  if(!route||distance(route.stop,visitor)>pickupRadius)
   continue;

  const key=route.stop.x.toFixed(2)+','+
   route.stop.z.toFixed(2);

  if(seen.has(key))continue;
  seen.add(key);

  if(++attempts>attemptLimit)break;

  const plan=planAutoDrive(
   car,route,layout,drivingObstacles
  );

  if(!plan)continue;

  const end=plan.segments.at(-1)?.end??car;

  const stopped:VehicleState={
   ...end,speed:0,steer:0
  };

  const boarding=vehicleBoardingPoint(
   stopped,layout,obstacles
  );

  if(!boarding||
     !memberCarReachable(boarding,stopped,solids))
   continue;

  const walkingSolids=[
   ...solids,vehicleFootprint(stopped)
  ];

  const directDistance=distance(visitor,boarding);

  if(directDistance>walkingLimit)continue;

  const walking=expanded?
   planChauffeurPickupWalk(
    visitor,boarding,
    p=>canWalkVerse(p,walkingSolids),
    walkingLimit
   ):clearWalkingPath(
    visitor,boarding,walkingSolids
   )?{
    points:[visitor,boarding],
    distance:directDistance
   }:null;

  if(!walking)continue;

  const walkingDistance=walking.distance;

  const service=requireService?
   planChauffeurWalking(
    stopped,boarding,p=>canWalkVerse(p,solids)
   ):undefined;

  if(requireService&&!service)continue;

  return {
   plan,
   stop:{x:end.x,z:end.z},
   boarding,
   walkingDistance,
   walkingPath:walking.points,
   service:service??undefined
  };
 }

 return null;
}
