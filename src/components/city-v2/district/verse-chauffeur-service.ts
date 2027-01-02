import type {Point} from '../../../lib/troo-world/district-layout';
import type {VehicleState} from '../../../lib/troo-world/verse-vehicle';
import {
 advanceChauffeur,type ChauffeurState
} from '../../../lib/troo-world/verse-chauffeur';
import {
 chauffeurDoorClear,
 startChauffeurWalk,
 stepChauffeurWalk,
 type ChauffeurWalkingPlan,
 type ChauffeurWalk
} from '../../../lib/troo-world/verse-chauffeur-walking';
import type {CamilleDriver} from './verse-chauffeur-driver';
import type {ImperialDoorController} from './troo-imperial-doors';

type Clearance=(point:Point)=>boolean;
type Height=(point:Point)=>number;

type ServicePhase=
 'opening-driver'|'exiting-driver'|'closing-driver'|
 'walking-outbound'|'opening-passenger'|'awaiting-passenger'|
 'closing-passenger'|'walking-return'|'opening-driver-return'|
 'entering-driver'|'closing-driver-return'|'done'|'blocked';

type PhysicalEvent=
 'driver-exited'|'door-reached'|'door-opened'|
 'passenger-boarded'|'passenger-exited'|
 'door-closed'|'driver-boarded';

export function createChauffeurDoorService(
 initial:ChauffeurState,
 plan:ChauffeurWalkingPlan,
 driver:CamilleDriver,
 doors:ImperialDoorController
){
 const dropoff=initial.phase==='parked-destination';

 if((initial.phase!=='parked-pickup'&&!dropoff)||
    !initial.stop||!driver.isSeated()||!doors.allClosed()||
    Math.hypot(
     plan.car.x-initial.stop.x,
     plan.car.z-initial.stop.z
    )>1.5)return null;

 let lifecycle=initial;
 let phase:ServicePhase='opening-driver';
 let walk:ChauffeurWalk|null=null;

 let suspended:{
  phase:ServicePhase;
  lifecycle:ChauffeurState;
 }|null=null;

 const valid=(car:VehicleState)=>
  [car.x,car.z,car.speed,car.yaw].every(Number.isFinite)&&
  Math.abs(car.speed)<.25&&
  Math.hypot(car.x-plan.car.x,car.z-plan.car.z)<.025&&
  Math.abs(Math.atan2(
   Math.sin(car.yaw-plan.car.yaw),
   Math.cos(car.yaw-plan.car.yaw)
  ))<.01;

 function block(car:VehicleState){
  if(phase==='blocked')return false;

  suspended={phase,lifecycle};

  phase='blocked';

  lifecycle=advanceChauffeur(lifecycle,{
   type:'stop-requested',
   request:lifecycle.request,
   vehicle:car
  });

  lifecycle=advanceChauffeur(lifecycle,{
   type:'stopped',
   request:lifecycle.request,
   vehicle:car
  });

  return false;
 }

 function event(type:PhysicalEvent,car:VehicleState){
  const next=advanceChauffeur(lifecycle,{
   type,
   request:lifecycle.request,
   vehicle:car
  });

  if(next===lifecycle)return block(car);

  lifecycle=next;
  return true;
 }

 function moveDoor(
  id:'FL'|'RL'|'RR',
  open:boolean,
  car:VehicleState,
  dt:number,
  clear:Clearance
 ){
  if(!chauffeurDoorClear(car,id,clear))
   return block(car);

  if(!doors.request(id,open,car.speed)||
     !doors.step(dt,car.speed))
   return block(car);

  return doors.isAt(id,open);
 }

 function beginWalk(direction:'outbound'|'return'){
  walk=startChauffeurWalk(plan,direction,{
   x:driver.root.position.x,
   z:driver.root.position.z
  });

  return Boolean(walk);
 }

 function tick(
  car:VehicleState,
  dt:number,
  clear:Clearance,
  height:Height
 ){
  if(phase==='blocked'||phase==='done')return lifecycle;

  if(!valid(car)){
   block(car);
   return lifecycle;
  }

  if(!Number.isFinite(dt)||dt<=0||dt>.1)
   return lifecycle;

  switch(phase){

   case 'opening-driver':
    if(moveDoor('FL',true,car,dt,clear)){
     if(!driver.beginTransfer(
      'exit',car,doors,plan.driverHold,
      height(plan.driverHold),clear
     ))block(car);
     else phase='exiting-driver';
    }
    break;

   case 'exiting-driver':{
    const result=driver.stepTransfer(
     car,doors,dt,clear
    );

    if(result==='blocked')block(car);

    if(result==='arrived'&&event('driver-exited',car))
     phase='closing-driver';

    break;
   }

   case 'closing-driver':
    if(moveDoor('FL',false,car,dt,clear)){
     if(!beginWalk('outbound'))block(car);
     else phase='walking-outbound';
    }
    break;

   case 'walking-outbound':
   case 'walking-return':{
    if(!walk){
     block(car);
     break;
    }

    walk=stepChauffeurWalk(walk,car,dt,clear);

    if(!driver.applyWalking(
     walk,dt,height(walk.position)
    )||walk.status==='blocked'){
     block(car);
     break;
    }

    if(walk.status==='arrived'){
     if(phase==='walking-outbound'){
      if(event('door-reached',car))
       phase='opening-passenger';
     }else phase='opening-driver-return';
    }

    break;
   }

   case 'opening-passenger':
    if(moveDoor(
     plan.passengerDoor,true,car,dt,clear
    )&&event('door-opened',car))
     phase='awaiting-passenger';

    break;

   case 'awaiting-passenger':
    // No timeout or presumed passenger movement.
    // Only a verified physical boarding/exit event proceeds.
    break;

   case 'closing-passenger':
    if(dropoff&&!chauffeurDoorClear(
     car,plan.passengerDoor,clear
    ))break;

    if(moveDoor(
     plan.passengerDoor,false,car,dt,clear
    )&&event('door-closed',car)){
     if(!beginWalk('return'))block(car);
     else phase='walking-return';
    }

    break;

   case 'opening-driver-return':
    if(moveDoor('FL',true,car,dt,clear)){
     if(!driver.beginTransfer(
      'entry',car,doors,plan.driverHold,
      height(plan.driverHold),clear
     ))block(car);
     else phase='entering-driver';
    }

    break;

   case 'entering-driver':{
    const result=driver.stepTransfer(
     car,doors,dt,clear
    );

    if(result==='blocked')block(car);

    if(result==='arrived'&&driver.isSeated())
     phase='closing-driver-return';

    break;
   }

   case 'closing-driver-return':
    if(moveDoor('FL',false,car,dt,clear)&&
       doors.allClosed()&&driver.isSeated()&&
       event('driver-boarded',car))
     phase='done';

    break;
  }

  return lifecycle;
 }

 function canResume(car:VehicleState){
  return Boolean(
   phase==='blocked'&&suspended&&
   suspended.phase!=='done'&&
   suspended.phase!=='blocked'&&
   valid(car)
  );
 }

 function resume(car:VehicleState,clear:Clearance){
  if(!canResume(car)||!suspended)return false;

  const saved=suspended;

  switch(saved.phase){

   case 'opening-driver':
   case 'closing-driver':
   case 'opening-driver-return':
   case 'closing-driver-return':
    if(!chauffeurDoorClear(car,'FL',clear))
     return false;
    break;

   case 'opening-passenger':
   case 'closing-passenger':
    if(!chauffeurDoorClear(
     car,plan.passengerDoor,clear
    ))return false;
    break;

   case 'awaiting-passenger':
    if(!doors.isAt(plan.passengerDoor,true))
     return false;
    break;

   case 'exiting-driver':
   case 'entering-driver':
    if(!driver.resumeTransfer(car,doors,clear))
     return false;
    break;

   case 'walking-outbound':
   case 'walking-return':{
    if(!walk||Math.hypot(
     driver.root.position.x-walk.position.x,
     driver.root.position.z-walk.position.z
    )>.05)return false;

    if(walk.status==='blocked'){
     const resumed:ChauffeurWalk={
      ...walk,status:'walking',speed:0
     };

     // Probe the next walking step without moving the actor.
     const probe=stepChauffeurWalk(
      resumed,car,.02,clear
     );

     if(probe.status==='blocked')return false;

     walk=resumed;
    }

    break;
   }

   default:
    return false;
  }

  lifecycle=saved.lifecycle;
  phase=saved.phase;
  suspended=null;

  return true;
 }

 return {
  tick,

  plan,

  canResume,
  resume,

  phase:()=>phase,

  lifecycle:()=>lifecycle,

  cancel(car:VehicleState){
   block(car);
   return lifecycle;
  },

  canBoard(car:VehicleState,visitor:Point){
   return !dropoff&&valid(car)&&
    phase==='awaiting-passenger'&&
    lifecycle.phase==='awaiting-passenger'&&
    doors.isAt(plan.passengerDoor,true)&&
    Math.hypot(
     visitor.x-plan.passengerBoarding.x,
     visitor.z-plan.passengerBoarding.z
    )<=.75;
  },

  canExit(car:VehicleState){
   return dropoff&&valid(car)&&
    phase==='awaiting-passenger'&&
    lifecycle.phase==='awaiting-exit'&&
    lifecycle.passengerOnboard&&
    doors.isAt(plan.passengerDoor,true);
  },

  confirmPassenger(
   request:number,
   car:VehicleState,
   passengerOnboard:boolean,
   verified:boolean
  ){
   if(!verified||request!==lifecycle.request||
      !valid(car)||phase!=='awaiting-passenger'||
      !doors.isAt(plan.passengerDoor,true)||
      passengerOnboard===dropoff)return false;

   if(!event(
    dropoff?'passenger-exited':'passenger-boarded',
    car
   ))return false;

   phase='closing-passenger';
   return true;
  }
 };
}

export type ChauffeurDoorService=
 NonNullable<ReturnType<typeof createChauffeurDoorService>>;
