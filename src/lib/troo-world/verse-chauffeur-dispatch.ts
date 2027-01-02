import {planChauffeurPickupWalk} from './verse-chauffeur-pickup-walk';
import type {
 ChauffeurWalkingPlan
} from './verse-chauffeur-walking';
import type {Point,Rect} from './district-layout';
import {routeToBuilding} from './verse-gps';
import {canWalkVerse,verseSolids} from './verse-navigation';
import {planChauffeurWalking} from './verse-chauffeur-walking';
import type {VerseLayout} from './verse-layout';
import {
 canDriveAt,
 vehicleBoardingPoint,
 vehicleFootprint,
 type VehicleState
} from './verse-vehicle';
import {
 advanceChauffeur,
 requestImperialPickup,
 type ChauffeurState,
 type SummonRequest
} from './verse-chauffeur';
import {
 planChauffeurGarageDeparture,
 planChauffeurPickup
} from './verse-chauffeur-routing';
import {
 planAutoDrive,
 startAutoDrive,
 stepAutoDrive,
 type AutoPlan,
 type AutoProgress
} from './verse-autopilot';
import {
 GARAGE_ROADS,
 GARAGE_WALLS
} from './troo-garage-geometry';

type DispatchLeg={
 kind:'garage'|'street';
 plan:AutoPlan;
};

export type ChauffeurDispatch={
 service?:ChauffeurWalkingPlan;
 lifecycle:ChauffeurState;
 car:VehicleState;
 legs:DispatchLeg[];
 index:number;
 progress:AutoProgress;
 boarding:Point;
 visitor:Point;
 walkingDistance:number;
 walkingPath?:Point[];
};

function protectedVisitor(visitor:Point):Rect{
 return {
  minX:visitor.x-.55,maxX:visitor.x+.55,
  minZ:visitor.z-.55,maxZ:visitor.z+.55
 };
}

/**
 * Authorize and plan the complete pickup before moving.
 * Never reposition the Imperial to the start of a route.
 */
export function beginChauffeurPickup(
 current:ChauffeurState,
 request:SummonRequest,
 layout:VerseLayout,
 obstacles:readonly Rect[]=[],
 garageAvailable=false,
 requireService=false
):ChauffeurDispatch|null{

 let lifecycle=requestImperialPickup(current,request);

 if(lifecycle===current||
    lifecycle.phase!=='planning-pickup')
  return null;

 const car={...request.vehicle};
 let streetStart={...car};
 const legs:DispatchLeg[]=[];

 if(!canDriveAt(streetStart,[],obstacles)){
  if(!garageAvailable)return null;

  const departure=planChauffeurGarageDeparture(
   car,layout,[
    ...obstacles,protectedVisitor(request.visitor)
   ]
  );

  if(!departure)return null;

  legs.push({kind:'garage',plan:departure});

  streetStart={
   ...(departure.segments.at(-1)?.end??car),
   speed:0,steer:0
  };
 }

 const pickup=planChauffeurPickup(
  streetStart,request.visitor,layout,obstacles,requireService
 );

 if(!pickup)return null;

 legs.push({kind:'street',plan:pickup.plan});

 lifecycle=advanceChauffeur(lifecycle,{
  type:'route-ready',
  request:lifecycle.request,
  vehicle:car,
  target:pickup.stop
 });

 if(lifecycle.phase!=='driving-pickup')
  return null;

 return {
  lifecycle,
  car,
  legs,
  index:0,
  progress:startAutoDrive(legs[0].plan),
  boarding:pickup.boarding,
  service:pickup.service,
  visitor:{...request.visitor},
  walkingPath:pickup.walkingPath,
  walkingDistance:pickup.walkingDistance
 };
}

/**
 * Passenger transportation begins only after completed
 * pickup service and verified rear-seat occupancy.
 */
export function beginChauffeurDestination(
 dispatch:ChauffeurDispatch,
 destination:string,
 layout:VerseLayout,
 obstacles:readonly Rect[]=[],
 name?:string
):ChauffeurDispatch|null{

 const car={...dispatch.car};

 if((dispatch.lifecycle.phase!=='awaiting-destination'&&
     dispatch.lifecycle.phase!=='blocked')||
    !dispatch.lifecycle.passengerOnboard||
    typeof destination!=='string'||
    !destination.trim()||
    !Object.values(car).every(Number.isFinite)||
    Math.abs(car.speed)>.01||
    !canDriveAt(car,[],obstacles))
  return null;

 const ready=dispatch.lifecycle.phase==='blocked'
  ?advanceChauffeur(dispatch.lifecycle,{
    type:'retry-destination',
    request:dispatch.lifecycle.request,
    vehicle:car
   })
  :dispatch.lifecycle;

 let lifecycle=advanceChauffeur(ready,{
  type:'destination-selected',
  request:dispatch.lifecycle.request,
  vehicle:car,
  destination
 });

 if(lifecycle.phase!=='planning-destination')
  return null;

 const route=routeToBuilding(
  car,destination,layout,name
 );

 if(!route)return null;

 const solids=[
  ...verseSolids(layout),
  ...obstacles
 ];

 function clearPassengerApproach(
  boarding:Point,
  stopped:VehicleState
 ){
  const distance=Math.hypot(
   route!.arrival.x-boarding.x,
   route!.arrival.z-boarding.z
  );

  if(distance>85)return false;

  const walkingSolids=[
   ...solids,
   vehicleFootprint(stopped)
  ];

  const steps=Math.max(1,Math.ceil(distance/.25));

  for(let i=0;i<=steps;i++){
   const t=i/steps;

   if(!canWalkVerse({
    x:boarding.x+(route!.arrival.x-boarding.x)*t,
    z:boarding.z+(route!.arrival.z-boarding.z)*t
   },walkingSolids))
    return false;
  }

  return true;
 }

 let plan=planAutoDrive(
  car,route,layout,obstacles
 );

 let service:ChauffeurWalkingPlan|undefined;
 let boarding:Point|undefined;

 if(plan){
  const end=plan.segments.at(-1)?.end??car;

  const stopped:VehicleState={
   ...end,speed:0,steer:0
  };

  const preferred=vehicleBoardingPoint(
   stopped,layout,obstacles
  );

  const candidates:Point[]=[];

  if(preferred)candidates.push(preferred);

  // Both rear doors are valid service candidates.
  for(const side of [-1,1]){
   const x=side*2.53,z=-.85;

   candidates.push({
    x:stopped.x+x*Math.cos(stopped.yaw)+
      z*Math.sin(stopped.yaw),
    z:stopped.z-x*Math.sin(stopped.yaw)+
      z*Math.cos(stopped.yaw)
   });
  }

  candidates.sort((a,b)=>
   Math.hypot(
    a.x-route.arrival.x,a.z-route.arrival.z
   )-
   Math.hypot(
    b.x-route.arrival.x,b.z-route.arrival.z
   )
  );

  for(const point of candidates){
   const candidate=planChauffeurWalking(
    stopped,point,p=>canWalkVerse(p,solids)
   );

   if(!candidate)continue;

   if(!clearPassengerApproach(
    candidate.passengerBoarding,stopped
   ))continue;

   service=candidate;
   boarding=candidate.passengerBoarding;
   break;
  }
 }

 // If the normal GPS stop has insufficient door clearance,
 // search for another connected roadside service position.
 if(!plan||!service||!boarding){
  const alternate=planChauffeurPickup(
   car,route.arrival,layout,obstacles,true
  );

  if(!alternate?.service)return null;

  const end=alternate.plan.segments.at(-1)?.end??car;

  const stopped:VehicleState={
   ...end,speed:0,steer:0
  };

  if(!clearPassengerApproach(
   alternate.service.passengerBoarding,stopped
  )&&!planChauffeurPickupWalk(
   alternate.service.passengerBoarding,
   route.arrival,
   p=>canWalkVerse(p,[
    ...solids,vehicleFootprint(stopped)
   ]),
   85
  ))return null;

  plan=alternate.plan;
  service=alternate.service;
  boarding=service.passengerBoarding;
 }

 const end=plan.segments.at(-1)?.end??car;

 const stop={x:end.x,z:end.z};

 // The route retains the chosen building's identity,
 // including when an alternate service stop is necessary.
 plan={
  ...plan,
  route:{
   ...plan.route,
   id:route.id,
   name:route.name,
   arrival:route.arrival,
   stop
  }
 };

 lifecycle=advanceChauffeur(lifecycle,{
  type:'route-ready',
  request:lifecycle.request,
  vehicle:car,
  target:stop
 });

 if(lifecycle.phase!=='driving-destination')
  return null;

 return {
  ...dispatch,
  lifecycle,
  car,
  legs:[{kind:'street',plan}],
  index:0,
  progress:startAutoDrive(plan),
  service,
  boarding,
  walkingDistance:Math.hypot(
   boarding.x-route.arrival.x,
   boarding.z-route.arrival.z
  )
 };
}

/**
 * Prepare a voluntary roadside exit at the actual stopped pose.
 * No passenger movement or door opening is presumed here.
 */
export function beginChauffeurSafeExit(
 dispatch:ChauffeurDispatch,
 layout:VerseLayout,
 obstacles:readonly Rect[]=[]
):ChauffeurDispatch|null{

 const car={...dispatch.car};

 if((dispatch.lifecycle.phase!=='blocked'&&
     dispatch.lifecycle.phase!=='awaiting-destination')||
    !dispatch.lifecycle.passengerOnboard||
    !Object.values(car).every(Number.isFinite)||
    Math.abs(car.speed)>.01||
    !canDriveAt(car,[],obstacles))
  return null;

 const solids=[
  ...verseSolids(layout),...obstacles
 ];

 const candidates:Point[]=[];

 const preferred=vehicleBoardingPoint(
  car,layout,obstacles
 );

 if(preferred)candidates.push(preferred);

 for(const side of [-1,1]){
  const x=side*2.53,z=-.85;

  candidates.push({
   x:car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),
   z:car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw)
  });
 }

 for(const point of candidates){

  const service=planChauffeurWalking(
   car,point,p=>canWalkVerse(p,solids)
  );

  if(!service)continue;

  if(!canWalkVerse(service.passengerBoarding,[
   ...solids,vehicleFootprint(car)
  ]))continue;

  const lifecycle=advanceChauffeur(
   dispatch.lifecycle,{
    type:'safe-exit-requested',
    request:dispatch.lifecycle.request,
    vehicle:car
   }
  );

  if(lifecycle.phase!=='parked-destination')
   return null;

  return {
   ...dispatch,
   lifecycle,
   car,
   legs:[],
   index:0,
   progress:{
    index:0,
    offset:0,
    speed:0,
    remaining:0,
    status:'arrived'
   },
   service,
   boarding:service.passengerBoarding,
   walkingDistance:0
  };
 }

 return null;
}

export function planChauffeurRequestedExit(
 dispatch:ChauffeurDispatch,
 layout:VerseLayout,
 obstacles:readonly Rect[]=[]
):ChauffeurDispatch|null{

 if(!dispatch.lifecycle.passengerOnboard)
  return null;

 const candidate=
  dispatch.lifecycle.phase==='driving-destination'
   ?stopChauffeurDispatch(dispatch)
   :dispatch;

 return beginChauffeurSafeExit(
  candidate,layout,obstacles
 );
}

export function stopChauffeurDispatch(
 dispatch:ChauffeurDispatch
):ChauffeurDispatch{

 if(dispatch.lifecycle.phase!=='driving-pickup'&&
    dispatch.lifecycle.phase!=='driving-destination')
  return dispatch;

 const car={...dispatch.car,speed:0,steer:0};

 let lifecycle=advanceChauffeur(dispatch.lifecycle,{
  type:'stop-requested',
  request:dispatch.lifecycle.request,
  vehicle:car
 });

 lifecycle=advanceChauffeur(lifecycle,{
  type:'stopped',
  request:lifecycle.request,
  vehicle:car
 });

 return {
  ...dispatch,
  car,
  lifecycle,
  progress:{
   ...dispatch.progress,
   speed:0,
   status:'blocked'
  }
 };
}

/**
 * Advance only through the collision-checked driving engine.
 * Garage and city route segments share the actual vehicle pose.
 */
export function stepChauffeurDispatch(
 dispatch:ChauffeurDispatch,
 dt:number,
 obstacles:readonly Rect[]=[]
):ChauffeurDispatch{

 if((dispatch.lifecycle.phase!=='driving-pickup'&&
     dispatch.lifecycle.phase!=='driving-destination')||
    !Number.isFinite(dt)||dt<=0||dt>.1)
  return dispatch;

 const leg=dispatch.legs[dispatch.index];

 if(!leg)return stopChauffeurDispatch(dispatch);

 const garage=leg.kind==='garage';

 const solids=[
  ...obstacles,
  ...(dispatch.lifecycle.phase==='driving-pickup'
   ?[protectedVisitor(dispatch.visitor)]
   :[]),
  ...(garage?GARAGE_WALLS:[])
 ];

 const result=stepAutoDrive(
  dispatch.car,
  leg.plan,
  dispatch.progress,
  dt,
  solids,
  garage?GARAGE_ROADS:[]
 );

 const next={
  ...dispatch,
  car:result.car,
  progress:result.state
 };

 if(result.state.status==='blocked')
  return stopChauffeurDispatch(next);

 if(result.state.status!=='arrived')
  return next;

 const index=dispatch.index+1;

 if(index<dispatch.legs.length){
  return {
   ...next,
   index,
   progress:startAutoDrive(
    dispatch.legs[index].plan
   )
  };
 }

 const lifecycle=advanceChauffeur(
  dispatch.lifecycle,{
   type:'arrived',
   request:dispatch.lifecycle.request,
   vehicle:result.car
  }
 );

 const expectedArrival=
  dispatch.lifecycle.phase==='driving-pickup'
   ?'parked-pickup':'parked-destination';

 if(lifecycle.phase!==expectedArrival)
  return stopChauffeurDispatch(next);

 return {...next,lifecycle};
}
