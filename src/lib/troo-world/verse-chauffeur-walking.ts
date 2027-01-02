import type {Point} from './district-layout';
import type {VehicleState} from './verse-vehicle';

type Clearance=(point:Point)=>boolean;
type Door='FL'|'RL'|'RR';

const HALF_WIDTH=1.08;
const HALF_LENGTH=2.8;
const WALK_RADIUS=.35;
const WALK_SPEED=1.35;
const SAMPLE_DISTANCE=.08;

const finite=(p:Point)=>
 Number.isFinite(p.x)&&Number.isFinite(p.z);

const stopped=(car:VehicleState)=>
 finite(car)&&Number.isFinite(car.yaw)&&
 Number.isFinite(car.speed)&&Math.abs(car.speed)<.25;

const distance=(a:Point,b:Point)=>
 Math.hypot(a.x-b.x,a.z-b.z);

export function imperialServicePoint(
 car:VehicleState,x:number,z:number
):Point{
 const c=Math.cos(car.yaw),s=Math.sin(car.yaw);

 return {
  x:car.x+x*c+z*s,
  z:car.z-x*s+z*c
 };
}

function localPoint(car:VehicleState,p:Point):Point{
 const dx=p.x-car.x,dz=p.z-car.z;
 const c=Math.cos(car.yaw),s=Math.sin(car.yaw);

 return {
  x:dx*c-dz*s,
  z:dx*s+dz*c
 };
}

function outsideBody(car:VehicleState,p:Point){
 const local=localPoint(car,p);

 return Math.abs(local.x)>=HALF_WIDTH+WALK_RADIUS||
  Math.abs(local.z)>=HALF_LENGTH+WALK_RADIUS;
}

function clearSegment(a:Point,b:Point,clear:Clearance){
 const length=distance(a,b);
 const samples=Math.max(1,Math.ceil(length/SAMPLE_DISTANCE));

 for(let i=0;i<=samples;i++){
  const t=i/samples;

  if(!clear({
   x:a.x+(b.x-a.x)*t,
   z:a.z+(b.z-a.z)*t
  }))return false;
 }

 return true;
}

function clearPath(points:Point[],clear:Clearance){
 return points.length>0&&clear(points[0])&&
  points.slice(1).every((p,i)=>
   clearSegment(points[i],p,clear)
  );
}

const pathLength=(points:Point[])=>
 points.slice(1).reduce((sum,p,i)=>
  sum+distance(points[i],p),0
 );

/**
 * Measured horizontal envelopes from the actual articulated
 * Imperial geometry. The caller supplies external obstacle
 * clearance, excluding the Imperial's own body.
 */
export function chauffeurDoorClear(
 car:VehicleState,door:Door,clear:Clearance
){
 if(!stopped(car))return false;

 const front=door==='FL';
 const sign=door==='RR'?-1:1;

 const hingeX=sign*(front?.956:.968);
 const hingeZ=front?1.124:-.036;
 const length=front?1.308:1.206;
 const inner=front?.406:.352;
 const outer=front?.124:.043;

 const samples=Math.ceil(length/.1);

 for(const degrees of [0,8,16,24,32,40,48,56,62]){
  const angle=-sign*degrees*Math.PI/180;
  const c=Math.cos(angle),s=Math.sin(angle);

  for(let i=0;i<=samples+1;i++){
   const longitudinal=i===samples+1?.03:
    -length*i/samples;

   for(const lateral of [-inner,0,outer]){
    const dx=sign*lateral;

    const p=imperialServicePoint(
     car,
     hingeX+dx*c+longitudinal*s,
     hingeZ-dx*s+longitudinal*c
    );

    if(!clear(p))return false;
   }
  }
 }

 return true;
}

export type ChauffeurWalkingPlan={
 car:VehicleState;
 passengerDoor:'RL'|'RR';
 driverHold:Point;
 passengerHold:Point;
 passengerBoarding:Point;
 outbound:Point[];
 returnPath:Point[];
 passengerApproach:Point[];
};

export function planChauffeurWalking(
 car:VehicleState,
 boarding:Point,
 canStand:Clearance
):ChauffeurWalkingPlan|null{

 if(!stopped(car)||!finite(boarding))return null;

 const clear:Clearance=p=>
  finite(p)&&outsideBody(car,p)&&canStand(p);

 // Clear position behind the front driver's door sweep.
 const driverHold=imperialServicePoint(car,1.65,-.68);

 if(!clear(driverHold)||
    !chauffeurDoorClear(car,'FL',canStand))return null;

 const preferred=localPoint(car,boarding).x<0?-1:1;

 const candidates:ChauffeurWalkingPlan[]=[];

 for(const side of [preferred,-preferred]){
  const passengerDoor=side===1?'RL':'RR';

  if(!chauffeurDoorClear(car,passengerDoor,canStand))
   continue;

  // Camille stands behind the rear door's swing envelope.
  const passengerHold=imperialServicePoint(
   car,side*1.65,-1.78
  );

  // Passenger waits outside the moving door's full reach.
  const passengerBoarding=imperialServicePoint(
   car,side*2.53,-.85
  );

  const options=side===1?
   [[driverHold,passengerHold]]:
   [-3.3,3.3].map(end=>[
    driverHold,
    imperialServicePoint(car,1.65,end),
    imperialServicePoint(car,side*1.65,end),
    passengerHold
   ]);

  // Validate the approach from the previously planned
  // passenger boarding point while the doors are closed.
  const localBoarding=localPoint(car,boarding);

  const approaches=[
   [boarding,passengerBoarding],
   [
    boarding,
    imperialServicePoint(
     car,side*2.53,localBoarding.z
    ),
    passengerBoarding
   ]
  ].filter(points=>clearPath(points,clear));

  approaches.sort((a,b)=>pathLength(a)-pathLength(b));

  if(!approaches.length)continue;

  for(const outbound of options){
   if(!clearPath(outbound,clear))continue;

   candidates.push({
    car:{...car},
    passengerDoor,
    driverHold,
    passengerHold,
    passengerBoarding,
    outbound,
    returnPath:[...outbound].reverse(),
    passengerApproach:approaches[0]
   });
  }
 }

 candidates.sort((a,b)=>{
  const cost=(p:ChauffeurWalkingPlan)=>
   pathLength(p.passengerApproach)*3+
   pathLength(p.outbound);

  return cost(a)-cost(b);
 });

 return candidates[0]??null;
}

export type ChauffeurWalk={
 car:VehicleState;
 waypoints:Point[];
 position:Point;
 index:number;
 heading:number;
 speed:number;
 status:'walking'|'arrived'|'blocked';
};

export function startChauffeurWalk(
 plan:ChauffeurWalkingPlan,
 direction:'outbound'|'return',
 actual:Point
):ChauffeurWalk|null{

 const waypoints=direction==='outbound'?
  plan.outbound:plan.returnPath;

 if(!finite(actual)||!waypoints.length||
    distance(actual,waypoints[0])>.04)return null;

 return {
  car:{...plan.car},
  waypoints:waypoints.map(p=>({...p})),
  position:{...actual},
  index:0,
  heading:plan.car.yaw,
  speed:0,
  status:'walking'
 };
}

export function stepChauffeurWalk(
 state:ChauffeurWalk,
 car:VehicleState,
 dt:number,
 canStand:Clearance
):ChauffeurWalk{

 if(state.status!=='walking')return state;

 if(!Number.isFinite(dt)||dt<=0||dt>.1)
  return state;

 const yawDifference=Math.atan2(
  Math.sin(car.yaw-state.car.yaw),
  Math.cos(car.yaw-state.car.yaw)
 );

 const blocked=():ChauffeurWalk=>({
  ...state,speed:0,status:'blocked'
 });

 // Never perform door service beside a moving vehicle.
 if(!stopped(car)||distance(car,state.car)>.025||
    Math.abs(yawDifference)>.01)return blocked();

 const clear:Clearance=p=>
  finite(p)&&outsideBody(state.car,p)&&canStand(p);

 let position={...state.position};
 let index=state.index,heading=state.heading;
 let budget=WALK_SPEED*dt;
 let travelled=0;

 if(!clear(position))return blocked();

 while(budget>1e-8&&index<state.waypoints.length){
  const target=state.waypoints[index];
  const length=distance(position,target);

  if(length<1e-8){
   index++;
   continue;
  }

  const step=Math.min(length,budget);
  const dx=(target.x-position.x)*step/length;
  const dz=(target.z-position.z)*step/length;

  const next={
   x:position.x+dx,
   z:position.z+dz
  };

  if(!clearSegment(position,next,clear)){
   return {
    ...state,position,index,heading,
    speed:0,status:'blocked'
   };
  }

  position=next;
  heading=Math.atan2(dx,dz);
  travelled+=step;
  budget-=step;

  if(step>=length-1e-8)index++;
 }

 const arrived=index>=state.waypoints.length;

 return {
  ...state,
  position,index,heading,
  speed:arrived?0:travelled/dt,
  status:arrived?'arrived':'walking'
 };
}
