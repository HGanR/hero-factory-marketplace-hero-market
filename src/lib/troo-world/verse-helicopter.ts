import {AIRPORT_HELIPAD,EXPANSION_BOUNDS,AIRPORT_PEDESTRIAN_SOLIDS} from './verse-expansion';
import {BLOCKS,type Point,type Rect} from './district-layout';
import {canWalkVerse,verseSolids} from './verse-navigation';
import {defaultVerseLayout,placementRect,transformRect,type VerseLayout} from './verse-layout';
export const HELICOPTER_ROUTE='/troo-verse/vehicles/luxury-helicopter.glb';
export const CRUISE_CLEARANCE=60,FLIGHT_CEILING=110,ROTOR_RADIUS=7.2;
export type HelicopterState=Point&{altitude:number;yaw:number;speed:number};
export const HELICOPTER_START:HelicopterState={x:AIRPORT_HELIPAD.x,z:AIRPORT_HELIPAD.z,altitude:0,yaw:0,speed:0};
export type RoofSurface=Rect&{id:string;height:number};
export type FlightTerrain={obstacles:(Rect&{height:number;id?:string})[];roofs:RoofSurface[];solids:readonly Rect[]};
const expand=(p:Point,r:number):Rect=>({minX:p.x-r,maxX:p.x+r,minZ:p.z-r,maxZ:p.z+r});
const overlap=(a:Rect,b:Rect)=>a.minX<b.maxX&&a.maxX>b.minX&&a.minZ<b.maxZ&&a.maxZ>b.minZ;
const contains=(r:Rect,p:Point,pad=0)=>p.x>=r.minX+pad&&p.x<=r.maxX-pad&&p.z>=r.minZ+pad&&p.z<=r.maxZ-pad;
/** Conservative obstacle heights use the actual loaded model bounds when available.
 * Only flat, clear, explicitly measured roof surfaces permit touchdown and walking. */
export function flightTerrain(layout:VerseLayout,solids:readonly Rect[]=verseSolids(layout),heights:Readonly<Record<string,number>>={}):FlightTerrain{
 const obstacles:FlightTerrain['obstacles']=solids.map(r=>({...r,height:6}));
 const roofs:RoofSurface[]=[];
 for(const p of layout.placements){if(!p.enabled)continue;
  if(p.id==='airport'){for(const r of AIRPORT_PEDESTRIAN_SOLIDS)obstacles.push({...transformRect(r,p),height:23,id:p.id});continue;}
  const block=BLOCKS.find(b=>b.id===p.id),height=heights[p.id]??((block?4.5+block.floors*3.45+6:({veritas:12.3,troothhurtz:17,stadium:12} as Record<string,number>)[p.id]??65)*(p.scale??1));
  obstacles.push({...placementRect(p),height,id:p.id});
  // Roof rectangles deliberately exclude parapets, entrance canopies and the edge.
  if(p.id==='veritas')roofs.push({...transformRect({minX:78-18.4,maxX:78+18.4,minZ:192-12,maxZ:192+5.8},p),height:15.5*.74*(p.scale??1),id:p.id});
  if(p.id==='troothhurtz')roofs.push({...transformRect({minX:-78-14,maxX:-78+14,minZ:192-11,maxZ:192+11},p),height:8.7*1.95*(p.scale??1),id:p.id});
 }
 return {obstacles,roofs,solids};
}
const defaults=()=>flightTerrain(defaultVerseLayout());
export function roofAt(p:Point,terrain:FlightTerrain,pad=ROTOR_RADIUS){return terrain.roofs.find(r=>contains(r,p,pad));}
export function landingHeight(p:Point,terrain:FlightTerrain):number|null{
 const roof=roofAt(p,terrain);
 if(roof&& !terrain.obstacles.some(r=>r.id!==roof.id&&r.height>roof.height&&overlap(r,expand(p,ROTOR_RADIUS))))return roof.height;
 return terrain.obstacles.some(r=>overlap(r,expand(p,ROTOR_RADIUS)))?null:0;
}
function clearance(p:Point,terrain:FlightTerrain){
 const land=landingHeight(p,terrain);if(land!==null)return land;
 return Math.max(0,...terrain.obstacles.filter(r=>overlap(r,expand(p,ROTOR_RADIUS))).map(r=>r.height+4));
}
export function helicopterCameraPose(p:HelicopterState){
 const c=Math.cos(p.yaw),s=Math.sin(p.yaw),x=p.x+.45*c+.65*s,z=p.z-.45*s+.65*c,y=p.altitude+1.91;
 return {x,y,z,targetX:x+8*s,targetY:y-1.28,targetZ:z+8*c};
}
export type FlightInput={forward:number;turn:number;strafe:number;lift:number};
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
export function helicopterInput(keys:ReadonlySet<string>):FlightInput{
 return {forward:Number(keys.has('f')||keys.has('w')||keys.has(' ')||keys.has('space'))-Number(keys.has('b')||keys.has('s')),turn:Number(keys.has('a')||keys.has('arrowleft'))-Number(keys.has('d')||keys.has('arrowright')),strafe:Number(keys.has('e'))-Number(keys.has('q')),lift:Number(keys.has('r')||keys.has('arrowup'))-Number(keys.has('arrowdown'))};
}
export const overHelipad=(p:Point)=>Math.hypot(p.x-AIRPORT_HELIPAD.x,p.z-AIRPORT_HELIPAD.z)<=1.5;
export function validFlight(p:HelicopterState){
 return [p.x,p.z,p.altitude,p.yaw,p.speed].every(Number.isFinite)&&p.altitude>=0&&p.altitude<=FLIGHT_CEILING&&Math.abs(p.speed)<=22&&p.x>=EXPANSION_BOUNDS.minX+8&&p.x<=EXPANSION_BOUNDS.maxX-8&&p.z>=EXPANSION_BOUNDS.minZ+8&&p.z<=EXPANSION_BOUNDS.maxZ-8;
}
export function stepHelicopter(p:HelicopterState,input:FlightInput,dt:number,terrain:FlightTerrain=defaults()):HelicopterState{
 if(!validFlight(p)||!Number.isFinite(dt)||dt<=0||dt>.1||!Object.values(input).every(Number.isFinite))return p;
 const lift=clamp(input.lift,-1,1),yaw=p.yaw+clamp(input.turn,-1,1)*dt*1.25;
 const floor=clearance(p,terrain),altitude=clamp(p.altitude+lift*dt*8,Math.min(floor,Math.max(p.altitude,0)),FLIGHT_CEILING);
 // Horizontal motion starts TWO meters above clear terrain, not at 60 m.
 // Test both the proposed footprint and the swept midpoint against obstacles.
 if(altitude<floor+2||p.altitude<floor+2)return {...p,altitude,yaw,speed:0};
 const f=clamp(input.forward,-1,1),s=clamp(input.strafe,-1,1),n=Math.max(1,Math.hypot(f,s)),speed=altitude<25?9:22;
 const x=clamp(p.x+(Math.sin(yaw)*f+Math.cos(yaw)*s)/n*speed*dt,EXPANSION_BOUNDS.minX+8,EXPANSION_BOUNDS.maxX-8);
 const z=clamp(p.z+(Math.cos(yaw)*f-Math.sin(yaw)*s)/n*speed*dt,EXPANSION_BOUNDS.minZ+8,EXPANSION_BOUNDS.maxZ-8);
 if(altitude<Math.max(clearance({x,z},terrain),clearance({x:(x+p.x)/2,z:(z+p.z)/2},terrain))+2)return {...p,altitude,yaw,speed:0};
 return {...p,x,z,altitude,yaw,speed:Math.min(22,Math.hypot(x-p.x,z-p.z)/dt)};
}
export function helicopterGroundSolid(p:HelicopterState):Rect[]{return p.altitude<4?[expand(p,ROTOR_RADIUS)]:[];}
export function isLanded(p:HelicopterState,terrain:FlightTerrain=defaults()){
 const h=landingHeight(p,terrain);return validFlight(p)&&h!==null&&Math.abs(p.altitude-h)<.015&&p.speed===0;
}
export function canEnterHelicopter(visitor:Point,p:HelicopterState,authorized:boolean,terrain:FlightTerrain=defaults(),visitorHeight=0){
 return authorized&&isLanded(p,terrain)&&Math.abs(visitorHeight-p.altitude)<.2&&Number.isFinite(visitor.x)&&Number.isFinite(visitor.z)&&Math.hypot(visitor.x-p.x,visitor.z-p.z)<=11.5;
}
export function helicopterBoardingMessage(visitor:Point,p:HelicopterState,authorized:boolean,terrain:FlightTerrain=defaults(),visitorHeight=0){
 if(!authorized)return 'Flying requires a signed-in, active and approved member account.';
 if(!isLanded(p,terrain))return 'The helicopter must be stopped on a clear landing surface.';
 if(!canEnterHelicopter(visitor,p,true,terrain,visitorHeight))return 'Walk to the aircraft or select Visit helicopter.';
 return 'Ready to board. Select Enter helicopter.';
}
export function helicopterExit(p:HelicopterState,solids:readonly Rect[],terrain:FlightTerrain=defaults()){
 if(!isLanded(p,terrain))return null;
 const roof=roofAt(p,terrain);
 for(const radius of [8,9,10,11])for(let i=0;i<16;i++){
  const a=Math.PI/2+i*Math.PI/8,q={x:p.x+Math.sin(a)*radius,z:p.z+Math.cos(a)*radius};
  if(roof?contains(roof,q,.45)&&!contains(expand(p,ROTOR_RADIUS),q,.0):canWalkVerse(q,[...solids,...helicopterGroundSolid(p)]))return q;
 }
 return null;
}
export function canWalkRoof(p:Point,roof:RoofSurface,helicopter:HelicopterState){
 return contains(roof,p,.45)&&(!isNearRoofAircraft(roof,helicopter)||!contains(expand(helicopter,ROTOR_RADIUS+.34),p));
}
function isNearRoofAircraft(roof:RoofSurface,p:HelicopterState){return Math.abs(p.altitude-roof.height)<4;}
export function flightMessage(p:HelicopterState,terrain:FlightTerrain=defaults()){
 if(isLanded(p,terrain))return 'Landed · ↑ lift off · F forward / B reverse';
 const h=landingHeight(p,terrain);
 return h===null?'Obstacle below · ascend or move to a clear landing site · F / B':h>0?'Flat rooftop below · ↓ land · F / B':'F forward · B reverse · ↓ land on clear ground';
}
