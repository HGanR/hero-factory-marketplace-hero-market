import type {Point,Rect} from './district-layout';
import {canDriveAt,vehicleExit,type VehicleState} from './verse-vehicle';
import type {GPSRoute} from './verse-gps';
import type {VerseLayout} from './verse-layout';
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
const heading=(a:Point,b:Point)=>Math.atan2(b.x-a.x,b.z-a.z);
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
type Pose=Point&{yaw:number};
type Segment={start:Pose;end:Pose;length:number;direction:1|-1;curvature:number};
export type AutoPlan={segments:Segment[];distance:number;route:GPSRoute};
type Node={p:Pose;cost:number;priority:number;parent?:Node;segment?:Segment};
const STEP=1.5,TURN=.28; // 3.57m minimum turning radius, actual SUV footprint is checked.
function advance(p:Pose,length:number,curvature:number):Pose{
 const yaw=p.yaw+length*curvature;
 if(Math.abs(curvature)<1e-8)return{x:p.x+Math.sin(p.yaw)*length,z:p.z+Math.cos(p.yaw)*length,yaw};
 return{x:p.x+(Math.cos(p.yaw)-Math.cos(yaw))/curvature,z:p.z+(Math.sin(yaw)-Math.sin(p.yaw))/curvature,yaw:wrap(yaw)};
}
function valid(p:Pose,obstacles:readonly Rect[],extraRoads:readonly Rect[]=[]){return canDriveAt({...p,speed:0,steer:0},[],obstacles,extraRoads);}
function segment(p:Pose,length:number,direction:1|-1,curvature:number,obstacles:readonly Rect[],extraRoads:readonly Rect[]=[]):Segment|null{
 const count=Math.ceil(length/.3);
 for(let i=1;i<=count;i++)if(!valid(advance(p,direction*length*i/count,curvature),obstacles,extraRoads))return null;
 return {start:p,end:advance(p,direction*length,curvature),length,direction,curvature};
}
class Heap{
 a:Node[]=[];
 push(n:Node){let i=this.a.length;this.a.push(n);while(i){const p=(i-1)>>1;if(this.a[p].priority<=n.priority)break;this.a[i]=this.a[p];i=p;}this.a[i]=n;}
 pop(){const root=this.a[0],last=this.a.pop();if(this.a.length&&last){let i=0;for(;;){let c=i*2+1;if(c>=this.a.length)break;if(c+1<this.a.length&&this.a[c+1].priority<this.a[c].priority)c++;if(this.a[c].priority>=last.priority)break;this.a[i]=this.a[c];i=c;}this.a[i]=last;}return root;}
}
// Local motion planner, forward and reverse, used to join the route and to negotiate
// intersections. Unlike a position tween, every primitive is a car-like circular arc.
function localPlan(start:Pose,goal:Pose,obstacles:readonly Rect[],budget:{left:number},tolerance=.95,angleTolerance=.25,extraRoads:readonly Rect[]=[]):Segment[]|null{
 const key=(p:Pose,d:number)=>Math.round(p.x/.9)+','+Math.round(p.z/.9)+','+Math.round(wrap(p.yaw)/(Math.PI/12))+','+d;
 const h=(p:Pose)=>dist(p,goal)+2.5*Math.abs(wrap(p.yaw-goal.yaw));
 const open=new Heap(),best=new Map<string,number>();open.push({p:start,cost:0,priority:h(start)});
 const bounds={minX:Math.min(start.x,goal.x)-12,maxX:Math.max(start.x,goal.x)+12,minZ:Math.min(start.z,goal.z)-12,maxZ:Math.max(start.z,goal.z)+12};
 let explored=0;
 while(open.a.length&&budget.left-->0&&explored++<7000){
  const n=open.pop(),p=n.p;if(dist(p,goal)<=tolerance&&Math.abs(wrap(p.yaw-goal.yaw))<angleTolerance){const out:Segment[]=[];let at:Node|undefined=n;while(at?.segment){out.unshift(at.segment);at=at.parent;}return out;}
  for(const direction of [1,-1] as const)for(const curvature of [0,-TURN,TURN,-TURN/2,TURN/2]){
   const len=dist(p,goal)<3?.75:STEP,q=advance(p,direction*len,curvature);
   if(q.x<bounds.minX||q.x>bounds.maxX||q.z<bounds.minZ||q.z>bounds.maxZ)continue;
   const cost=n.cost+len*(direction<0?1.6:1)+Math.abs(curvature)*.35+(n.segment&&n.segment.direction!==direction?2:0),k=key(q,direction);
   if((best.get(k)??Infinity)<=cost)continue;
   const s=segment(p,len,direction,curvature,obstacles,extraRoads);if(!s)continue;
   best.set(k,cost);open.push({p:s.end,cost,priority:cost+1.5*h(s.end),parent:n,segment:s});
  }
 }
 return null;
}
function simplify(points:Point[]){return points.filter((p,i)=>!i||dist(p,points[i-1])>.4);}
export function planAutoDrive(car:VehicleState,route:GPSRoute,layout:VerseLayout,obstacles:readonly Rect[]=[]):AutoPlan|null{
 if(!valid(car,obstacles)||Math.abs(car.speed)>.3||!route.points.length||route.points.length>100)return null;
 const points=simplify([...route.points,route.stop]),segments:Segment[]=[],budget={left:42000};
 let p:Pose={x:car.x,z:car.z,yaw:car.yaw};
 // At every turn, target the outgoing street a few metres AFTER its junction.
 // Long straights are broken into bounded legs, keeping search latency predictable.
 const targets:Pose[]=[];
 for(let i=0;i<points.length-1;i++){
  const a=points[i],b=points[i+1],len=dist(a,b),yaw=heading(a,b);
  if(len<.4)continue;
  const margin=i===points.length-2?0:Math.min(5,len*.28);
  const begin=i===0?Math.min(5,len*.45):Math.min(5,len*.28);
  for(let d=begin;d<len-margin-.5;d+=18){const q=advance({...a,yaw},d,0);const lane={x:q.x-Math.cos(yaw)*1.4,z:q.z+Math.sin(yaw)*1.4,yaw};targets.push(valid(lane,obstacles)?lane:{...q,yaw});}
  if(i===points.length-2)targets.push({...b,yaw});
  else if(len-margin>begin+.5){const q=advance({...a,yaw},len-margin,0),lane={x:q.x-Math.cos(yaw)*1.4,z:q.z+Math.sin(yaw)*1.4,yaw};targets.push(valid(lane,obstacles)?lane:{...q,yaw});}
 }
 if(!targets.length)targets.push({...route.stop,yaw:car.yaw});
 for(const goal of targets){
  if(dist(p,goal)<.7&&Math.abs(wrap(p.yaw-goal.yaw))<.22)continue;
  const leg=localPlan(p,goal,obstacles,budget);if(!leg)return null;
  segments.push(...leg);if(leg.length)p=leg[leg.length-1].end;
 }
 if(dist(p,route.stop)>2||!vehicleExit({...p,speed:0,steer:0},layout,obstacles))return null;
 return {segments,distance:segments.reduce((sum,s)=>sum+s.length,0),route};
}
/**
 * Collision-checked local maneuver with explicit final orientation.
 * Existing GPS autopilot behavior remains unchanged.
 */
export function planPreciseManeuver(
 car:VehicleState,
 goal:Point&{yaw:number},
 layout:VerseLayout,
 obstacles:readonly Rect[]=[],
 extraRoads:readonly Rect[]=[],
):AutoPlan|null{
 if(![car.x,car.z,car.yaw,car.speed,
      goal.x,goal.z,goal.yaw].every(Number.isFinite))
  return null;

 if(Math.abs(car.speed)>.01||
    dist(car,goal)>30||
    !valid(car,obstacles,extraRoads)||
    !valid(goal,obstacles,extraRoads))
  return null;

 const start:Pose={
  x:car.x,z:car.z,yaw:car.yaw
 };

 const segments=localPlan(
  start,goal,obstacles,{left:7000},.65,.14,extraRoads
 );

 if(!segments)return null;

 const end=segments.length
  ?segments[segments.length-1].end
  :start;

 if(dist(end,goal)>.65||
    Math.abs(wrap(end.yaw-goal.yaw))>=.14)
  return null;

 const arrival=vehicleExit(
  {...end,speed:0,steer:0},
  layout,obstacles
 );

 if(!arrival)return null;

 const distance=segments.reduce(
  (sum,s)=>sum+s.length,0
 );

 const route:GPSRoute={
  id:'precise-local-maneuver',
  name:'Precise vehicle maneuver',
  points:[start,...segments.map(s=>s.end)],
  distance,
  instruction:'Complete local maneuver',
  arrival,
  stop:{x:goal.x,z:goal.z},
 };

 return {segments,distance,route};
}

export type AutoProgress={index:number;offset:number;speed:number;remaining:number;status:'driving'|'arrived'|'blocked'};
export const startAutoDrive=(plan:AutoPlan):AutoProgress=>({index:0,offset:0,speed:0,remaining:plan.distance,status:plan.segments.length?'driving':'arrived'});
export function stepAutoDrive(car:VehicleState,plan:AutoPlan,state:AutoProgress,dt:number,obstacles:readonly Rect[]=[],extraRoads:readonly Rect[]=[],speedLimit=Infinity):{car:VehicleState;state:AutoProgress}{
 if(state.status!=='driving'||!Number.isFinite(dt)||dt<=0||dt>.1)return{car,state};
 let {index,offset,speed,remaining}=state;const current=plan.segments[index];if(!current)return{car:{...car,speed:0,steer:0},state:{...state,speed:0,status:'arrived'}};
 const expected=advance(current.start,current.direction*offset,current.curvature);
 if(dist(expected,car)>.15||Math.abs(wrap(expected.yaw-car.yaw))>.1||!valid(car,obstacles,extraRoads))return{car:{...car,speed:0,steer:0},state:{...state,speed:0,status:'blocked'}};
 // Brake before sharp bends, gear changes, and destination. Speed is metres/sec.
 let untilChange=current.length-offset;
 for(let i=index+1;i<plan.segments.length&&plan.segments[i].direction===current.direction;i++){if(Math.abs(plan.segments[i].curvature)>.14)break;untilChange+=plan.segments[i].length;}
 const onExtraRoad=extraRoads.some(r=>
  car.x>=r.minX&&car.x<=r.maxX&&
  car.z>=r.minZ&&car.z<=r.maxZ
 );
 const normalCap=current.direction<0?1.7:Math.abs(current.curvature)>.14?2.5:5.5;
 const cap=onExtraRoad?Math.min(normalCap,2.2352):normalCap;
 const target=Math.min(cap,Math.max(0,speedLimit),Math.max(.4,Math.sqrt(2*3*Math.min(untilChange,remaining))));
 speed=clamp(target,speed-3.8*dt,speed+2.3*dt);
 let delta=Math.min(speed*dt,current.length-offset),pose=advance(current.start,current.direction*(offset+delta),current.curvature);
 if(!segment(expected,delta,current.direction,current.curvature,obstacles,extraRoads))return{car:{...car,speed:0,steer:0},state:{...state,speed:0,status:'blocked'}};
 remaining=Math.max(0,remaining-delta);offset+=delta;
 if(offset>=current.length-1e-7){index++;offset=0;if(plan.segments[index]?.direction!==current.direction)speed=0;}
 const arrived=index>=plan.segments.length;
 return{car:{...pose,speed:arrived?0:speed*current.direction,steer:arrived?0:Math.atan(3.2*current.curvature)},state:{index,offset,speed:arrived?0:speed,remaining:arrived?0:remaining,status:arrived?'arrived':'driving'}};
}
