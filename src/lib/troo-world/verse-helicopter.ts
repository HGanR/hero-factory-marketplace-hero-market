import {AIRPORT_HELIPAD,EXPANSION_BOUNDS} from './verse-expansion';
import type {Point} from './district-layout';
import {canWalkVerse} from './verse-navigation';
import type {Rect} from './district-layout';
export const HELICOPTER_ROUTE='/troo-verse/vehicles/luxury-helicopter.glb';
export const CRUISE_CLEARANCE=60,FLIGHT_CEILING=110;
export type HelicopterState=Point&{altitude:number;yaw:number;speed:number};
export const HELICOPTER_START:HelicopterState={x:AIRPORT_HELIPAD.x,z:AIRPORT_HELIPAD.z,altitude:0,yaw:0,speed:0};
/** Eye level above the original, named PilotSeat (.45,1.05,.75). */
export function helicopterCameraPose(p:HelicopterState){
 const c=Math.cos(p.yaw),s=Math.sin(p.yaw),x=p.x+.45*c+.65*s,z=p.z-.45*s+.65*c,y=p.altitude+1.91;
 return {x,y,z,targetX:x+8*s,targetY:y-1.28,targetZ:z+8*c};
}
export type FlightInput={forward:number;turn:number;strafe:number;lift:number};
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
/** Arrows are the primary pilot controls; retain the earlier keyboard aliases. */
export function helicopterInput(keys:ReadonlySet<string>):FlightInput{
 return {forward:Number(keys.has('w')||keys.has(' ')||keys.has('space'))-Number(keys.has('s')),turn:Number(keys.has('a')||keys.has('arrowleft'))-Number(keys.has('d')||keys.has('arrowright')),strafe:Number(keys.has('e'))-Number(keys.has('q')),lift:Number(keys.has('r')||keys.has('arrowup'))-Number(keys.has('f')||keys.has('arrowdown'))};
}
export const overHelipad=(p:Point)=>Math.hypot(p.x-AIRPORT_HELIPAD.x,p.z-AIRPORT_HELIPAD.z)<=1.5;
export function validFlight(p:HelicopterState){
 return [p.x,p.z,p.altitude,p.yaw,p.speed].every(Number.isFinite)&&p.altitude>=0&&p.altitude<=FLIGHT_CEILING&&Math.abs(p.speed)<=22&&p.x>=EXPANSION_BOUNDS.minX+8&&p.x<=EXPANSION_BOUNDS.maxX-8&&p.z>=EXPANSION_BOUNDS.minZ+8&&p.z<=EXPANSION_BOUNDS.maxZ-8&&(p.altitude>=CRUISE_CLEARANCE||overHelipad(p));
}
export function stepHelicopter(p:HelicopterState,input:FlightInput,dt:number):HelicopterState{
 if(!validFlight(p)||!Number.isFinite(dt)||dt<=0||dt>.1||!Object.values(input).every(Number.isFinite))return p;
 const lift=clamp(input.lift,-1,1),yaw=p.yaw+clamp(input.turn,-1,1)*dt*1.25;
 const min=overHelipad(p)?0:CRUISE_CLEARANCE;
 const altitude=clamp(p.altitude+lift*dt*8,min,FLIGHT_CEILING);
 // Approach/departure stays vertical until safely above all currently prepared rooftops.
 if(p.altitude<CRUISE_CLEARANCE||altitude<CRUISE_CLEARANCE)return {...p,altitude,yaw,speed:0};
 const f=clamp(input.forward,-1,1),s=clamp(input.strafe,-1,1),n=Math.max(1,Math.hypot(f,s)),speed=Math.hypot(p.x-AIRPORT_HELIPAD.x,p.z-AIRPORT_HELIPAD.z)<16?5:22;
 const x=clamp(p.x+(Math.sin(yaw)*f+Math.cos(yaw)*s)/n*speed*dt,EXPANSION_BOUNDS.minX+8,EXPANSION_BOUNDS.maxX-8);
 const z=clamp(p.z+(Math.cos(yaw)*f-Math.sin(yaw)*s)/n*speed*dt,EXPANSION_BOUNDS.minZ+8,EXPANSION_BOUNDS.maxZ-8);
 return {...p,x,z,altitude,yaw,speed:Math.min(22,Math.hypot(x-p.x,z-p.z)/dt)};
}
export function helicopterGroundSolid(p:HelicopterState):Rect[]{return p.altitude<4?[{minX:p.x-7.2,maxX:p.x+7.2,minZ:p.z-7.2,maxZ:p.z+7.2}]:[];}
export function canEnterHelicopter(visitor:Point,p:HelicopterState,authorized:boolean){
 return authorized&&validFlight(p)&&p.altitude===0&&p.speed===0&&Number.isFinite(visitor.x)&&Number.isFinite(visitor.z)&&Math.hypot(visitor.x-p.x,visitor.z-p.z)<=11.5;
}
export function helicopterBoardingMessage(visitor:Point,p:HelicopterState,authorized:boolean){
 if(!authorized)return 'Flying requires a signed-in, active and approved member account.';
 if(!validFlight(p)||p.altitude!==0||p.speed!==0)return 'The helicopter must be parked on the helipad.';
 if(!canEnterHelicopter(visitor,p,true))return 'Walk to the aircraft or select Visit helicopter.';
 return 'Ready to board. Select Enter helicopter.';
}
export function helicopterExit(p:HelicopterState,solids:readonly Rect[]){
 if(!validFlight(p)||p.altitude!==0||p.speed!==0)return null;
 for(const radius of [8,9,10,11])for(let i=0;i<16;i++){
  const a=Math.PI/2+i*Math.PI/8,q={x:p.x+Math.sin(a)*radius,z:p.z+Math.cos(a)*radius};
  if(canWalkVerse(q,[...solids,...helicopterGroundSolid(p)]))return q;
 }
 return null;
}
export function flightMessage(p:HelicopterState){
 if(p.altitude===0)return '↑ Lift off from the helipad';
 if(p.altitude<CRUISE_CLEARANCE)return 'Ascend to 60 m for forward flight · ↑ / ↓ altitude';
 if(!overHelipad(p))return 'Cruise · Space / W forward · helipad '+Math.round(Math.hypot(p.x-AIRPORT_HELIPAD.x,p.z-AIRPORT_HELIPAD.z))+' m away · land only at H';
 return 'Space / W forward · ↓ vertical landing';
}
