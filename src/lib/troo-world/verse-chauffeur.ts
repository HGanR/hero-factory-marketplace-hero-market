import type {Point} from './district-layout';
import type {VehicleState} from './verse-vehicle';

export type ChauffeurPhase=
 'idle'|
 'planning-pickup'|
 'driving-pickup'|
 'parked-pickup'|
 'walking-to-door'|
 'opening-door'|
 'awaiting-passenger'|
 'closing-door'|
 'returning-driver'|
 'awaiting-destination'|
 'planning-destination'|
 'driving-destination'|
 'parked-destination'|
 'walking-to-exit-door'|
 'opening-exit-door'|
 'awaiting-exit'|
 'closing-exit-door'|
 'returning-after-dropoff'|
 'complete'|
 'stopping'|
 'blocked';

export type ChauffeurState={
 phase:ChauffeurPhase;
 request:number;
 pickup?:Point;
 stop?:Point;
 destination?:string;
 passengerOnboard:boolean;
};

export type SummonRequest={
 source:string;
 approved:boolean;
 outdoors:boolean;
 available:boolean;
 visitor:Point;
 vehicle:VehicleState;
 request:number;
};

export function initialChauffeurState():ChauffeurState{
 return {
  phase:'idle',
  request:0,
  passengerOnboard:false
 };
}

const finitePoint=(p:Point)=>
 Number.isFinite(p.x)&&Number.isFinite(p.z);

const stationary=(p:VehicleState)=>
 finitePoint(p)&&
 Number.isFinite(p.speed)&&
 Number.isFinite(p.yaw)&&
 Math.abs(p.speed)<.25;

/**
 * The runtime must verify current membership and vehicle ownership.
 * Only the smartwatch summon action may initiate a service request.
 */
export function requestImperialPickup(
 state:ChauffeurState,
 input:SummonRequest
):ChauffeurState{
 if(input.source!=='watch'||
    !input.approved||
    !input.outdoors||
    !input.available||
    !finitePoint(input.visitor)||
    !stationary(input.vehicle)||
    !Number.isSafeInteger(input.request)||
    input.request<=state.request||
    state.passengerOnboard||
    (state.phase!=='idle'&&state.phase!=='complete'))
  return state;

 return {
  phase:'planning-pickup',
  request:input.request,
  pickup:{...input.visitor},
  passengerOnboard:false
 };
}

type VehicleEvent={
 request:number;
 vehicle:VehicleState;
};

export type ChauffeurEvent=
 |(VehicleEvent&{
   type:'route-ready';
   target:Point;
  })
 |(VehicleEvent&{
   type:'destination-selected';
   destination:string;
  })
 |(VehicleEvent&{
   type:
    'arrived'|
    'driver-exited'|
    'door-reached'|
    'door-opened'|
    'passenger-boarded'|
    'door-closed'|
    'driver-boarded'|
    'passenger-exited'|
    'stop-requested'|
    'stopped'|
    'retry-destination'|
    'safe-exit-requested'|
    'reset';
  });

/**
 * Runtime events represent completed physical actions, not timers
 * or presumed successful animations.
 */
export function advanceChauffeur(
 state:ChauffeurState,
 event:ChauffeurEvent
):ChauffeurState{
 if(event.request!==state.request)return state;

 const phase=state.phase;
 const next=(phase:ChauffeurPhase):ChauffeurState=>
  ({...state,phase});

 if(event.type==='stop-requested'){
  if(phase==='idle'||phase==='complete'||phase==='blocked')
   return state;
  return next('stopping');
 }

 // Door, boarding, arrival and setup events require a stopped car.
 if(!stationary(event.vehicle))return state;

 // Recovery is available only to an actual onboard passenger.
 if(phase==='blocked'&&
    state.passengerOnboard&&
    event.type==='retry-destination'){
  return {
   ...state,
   phase:'awaiting-destination',
   stop:{
    x:event.vehicle.x,
    z:event.vehicle.z
   }
  };
 }

 // The caller must first verify physical rear-door clearance.
 if((phase==='blocked'||phase==='awaiting-destination')&&
    state.passengerOnboard&&
    event.type==='safe-exit-requested'){
  return {
   ...state,
   phase:'parked-destination',
   stop:{
    x:event.vehicle.x,
    z:event.vehicle.z
   }
  };
 }

 if(event.type==='stopped'&&phase==='stopping')
  return next('blocked');

 if(event.type==='reset'&&
    !state.passengerOnboard&&
    (phase==='blocked'||phase==='complete')){
  return {...initialChauffeurState(),request:state.request};
 }

 if(event.type==='route-ready'&&finitePoint(event.target)){
  if(phase==='planning-pickup'){
   return {
    ...state,
    phase:'driving-pickup',
    stop:{...event.target}
   };
  }

  if(phase==='planning-destination'){
   return {
    ...state,
    phase:'driving-destination',
    stop:{...event.target}
   };
  }
 }

 if(event.type==='arrived'&&state.stop){
  const distance=Math.hypot(
   event.vehicle.x-state.stop.x,
   event.vehicle.z-state.stop.z
  );

  if(distance>1.5)return state;

  if(phase==='driving-pickup')return next('parked-pickup');
  if(phase==='driving-destination')return next('parked-destination');
 }

 // Physical service actions must occur at the verified arrival point.
 if(!state.stop||
    Math.hypot(event.vehicle.x-state.stop.x,event.vehicle.z-state.stop.z)>1.5)
  return state;

 if(event.type==='driver-exited'){
  if(phase==='parked-pickup')return next('walking-to-door');
  if(phase==='parked-destination')return next('walking-to-exit-door');
 }

 if(event.type==='door-reached'){
  if(phase==='walking-to-door')return next('opening-door');
  if(phase==='walking-to-exit-door')return next('opening-exit-door');
 }

 if(event.type==='door-opened'){
  if(phase==='opening-door')return next('awaiting-passenger');
  if(phase==='opening-exit-door')return next('awaiting-exit');
 }

 if(event.type==='passenger-boarded'&&phase==='awaiting-passenger')
  return {...state,phase:'closing-door',passengerOnboard:true};

 if(event.type==='passenger-exited'&&phase==='awaiting-exit')
  return {...state,phase:'closing-exit-door',passengerOnboard:false};

 if(event.type==='door-closed'){
  if(phase==='closing-door')return next('returning-driver');
  if(phase==='closing-exit-door')return next('returning-after-dropoff');
 }

 if(event.type==='driver-boarded'){
  if(phase==='returning-driver'&&state.passengerOnboard)
   return next('awaiting-destination');

  if(phase==='returning-after-dropoff'&&!state.passengerOnboard)
   return next('complete');
 }

 if(event.type==='destination-selected'&&
    phase==='awaiting-destination'&&
    state.passengerOnboard&&
    event.destination.trim()){
  return {
   ...state,
   phase:'planning-destination',
   destination:event.destination,
   stop:undefined
  };
 }

 return state;
}
