// Independent, in-world two-character escort. All coordinates use metres.
export type SecurityPoint={x:number;z:number};
export type SecurityGuardId='ace'|'brent';
export type GuardMotion='idle'|'walk'|'run';
export type SecurityGuardPose=SecurityPoint&{yaw:number;motion:GuardMotion};
export type SecurityVisitor=SecurityPoint&{yaw:number;grounded:boolean;faceOnly?:boolean;formationDepth?:number};
export type SecurityEscort={
 requestId:number; phase:'standby'|'approaching'|'escorting'|'returning';
 ace:SecurityGuardPose;brent:SecurityGuardPose;
 posts:Record<SecurityGuardId,SecurityPoint>;
};
export type SecurityWatchRequest={
 source:'watch';approvedMember:boolean;assetsReady:boolean;onFoot:boolean;
};
type Stand=(p:SecurityPoint)=>boolean;
const distance=(a:SecurityPoint,b:SecurityPoint)=>Math.hypot(a.x-b.x,a.z-b.z);
const finite=(p:SecurityPoint)=>Number.isFinite(p.x)&&Number.isFinite(p.z);
const ids:SecurityGuardId[]=['ace','brent'];
const WALK=3.7,RUN=7.4,MIN_VISITOR=.85,MIN_TEAM=1.05;
const allowed=(r:SecurityWatchRequest)=>r.source==='watch'&&r.approvedMember&&r.assetsReady&&r.onFoot;
const idle=(p:SecurityGuardPose):SecurityGuardPose=>({...p,motion:'idle'});
const settled=(p:SecurityGuardPose,goal:SecurityPoint)=>distance(p,goal)<.48;
export function createSecurityEscort(ace:SecurityGuardPose,brent:SecurityGuardPose):SecurityEscort{
 if(!finite(ace)||!finite(brent)||!Number.isFinite(ace.yaw)||!Number.isFinite(brent.yaw)||distance(ace,brent)<MIN_TEAM)throw Error('Invalid security posts');
 return {requestId:0,phase:'standby',ace:idle(ace),brent:idle(brent),posts:{ace:{x:ace.x,z:ace.z},brent:{x:brent.x,z:brent.z}}};
}
// The world must supply actual grounded, dismounted poses. No spawn or teleport.
export function beginSecurityEscort(s:SecurityEscort,auth:SecurityWatchRequest,visitor:SecurityVisitor):SecurityEscort{
 if(!allowed(auth)||!visitor.grounded||!finite(visitor)||!Number.isFinite(visitor.yaw)||s.phase!=='standby')return s;
 return {...s,requestId:s.requestId+1,phase:'approaching'};
}
export function dismissSecurityEscort(s:SecurityEscort,auth:SecurityWatchRequest,requestId:number):SecurityEscort{
 if(!allowed(auth)||requestId!==s.requestId||s.phase==='standby'||s.phase==='returning')return s;
 return {...s,phase:'returning'};
}
function offset(v:SecurityVisitor,x:number,z:number):SecurityPoint{
 const c=Math.cos(v.yaw),s=Math.sin(v.yaw);return {x:v.x+x*c+z*s,z:v.z-x*s+z*c};
}
function clearSegment(a:SecurityPoint,b:SecurityPoint,canStand:Stand){
 const d=distance(a,b),n=Math.max(1,Math.ceil(d/.14));
 for(let i=1;i<=n;i++)if(!canStand({x:a.x+(b.x-a.x)*i/n,z:a.z+(b.z-a.z)*i/n}))return false;
 return true;
}
// Opposite sides first; single-file fallback keeps a narrow passage clear.
function goalFor(id:SecurityGuardId,v:SecurityVisitor,canStand:Stand,other:SecurityPoint){
 const side=id==='ace'?1:-1;
 const depth=Math.max(0,Math.min(5,v.formationDepth??0));
 const slots=[[side*1.65,-1.25],[side*1.35,-2.3],[side*.65,id==='ace'?-1.85:-3.1],[0,id==='ace'?-1.8:-3.1]];
 return slots.map(([x,z])=>offset(v,x,z-depth)).find(p=>canStand(p)&&distance(p,v)>=MIN_VISITOR&&distance(p,other)>=MIN_TEAM)??null;
}
// Bounded local A*: only when the direct segment is blocked. It never crosses an
// obstacle between grid points, and is deliberately capped for frame-budget safety.
function nextWaypoint(from:SecurityPoint,to:SecurityPoint,canStand:Stand):SecurityPoint|null{
 if(clearSegment(from,to,canStand))return to;
 const h=.65,range=12,limit=1000,k=(x:number,z:number)=>x+','+z;
 type Node={x:number;z:number;g:number;estimate:number;parent:string|null};
 const origin=from,point=(x:number,z:number)=>({x:origin.x+x*h,z:origin.z+z*h});
 const start:Node={x:0,z:0,g:0,estimate:distance(from,to),parent:null};
 const best=new Map<string,Node>([['0,0',start]]),open:Node[]=[start],closed=new Set<string>();
 let nearest=start,nearestD=distance(from,to);
 for(let count=0;count<limit&&open.length;count++){
  open.sort((a,b)=>b.estimate-a.estimate);
  const n=open.pop()!,key=k(n.x,n.z);if(closed.has(key)||best.get(key)!==n)continue;
  closed.add(key);const here=point(n.x,n.z),d=distance(here,to);
  if(d<nearestD){nearest=n;nearestD=d;}
  if(d<1.1&&clearSegment(here,to,canStand)){nearest=n;break;}
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
   const x=n.x+dx,z=n.z+dz,key2=k(x,z);
   if(Math.abs(x)>range||Math.abs(z)>range||closed.has(key2))continue;
   const p=point(x,z),g=n.g+h*Math.hypot(dx,dz);
   if((best.get(key2)?.g??Infinity)<=g||!clearSegment(here,p,canStand))continue;
   const next={x,z,g,estimate:g+distance(p,to),parent:key};best.set(key2,next);open.push(next);
  }
 }
 if(nearest===start)return null;
 let step=nearest;
 while(step.parent&&step.parent!=='0,0'){const prev=best.get(step.parent);if(!prev)return null;step=prev;}
 return point(step.x,step.z);
}
function advance(p:SecurityGuardPose,target:SecurityPoint|null,dt:number,canStand:Stand):SecurityGuardPose{
 if(!target||!finite(target)||!canStand(p)||settled(p,target))return idle(p);
 const waypoint=nextWaypoint(p,target,canStand);if(!waypoint)return idle(p);
 const d=distance(p,waypoint),remaining=distance(p,target);
 const speed=remaining>3.2?RUN:WALK;
 const travel=Math.min(speed*dt,d,Math.max(0,remaining-.2));if(travel<=.0001)return idle(p);
 const dx=(waypoint.x-p.x)*travel/d,dz=(waypoint.z-p.z)*travel/d,next={x:p.x+dx,z:p.z+dz};
 if(!clearSegment(p,next,canStand))return idle(p);
 return {...next,yaw:Math.atan2(dx,dz),motion:speed===RUN?'run':'walk'};
}
/** Keep the session active when the visitor pauses, jumps or enters a restricted surface.
 * No clock or watch-closing event dismisses the team. */
export function stepSecurityEscort(s:SecurityEscort,visitor:SecurityVisitor,elapsed:number,walkable:Stand):SecurityEscort{
 if(s.phase==='standby')return s;
 if(!finite(visitor)||!Number.isFinite(visitor.yaw)||!visitor.grounded||!Number.isFinite(elapsed)||elapsed<=0)return {...s,ace:idle(s.ace),brent:idle(s.brent)};
 if(visitor.faceOnly&&s.phase==='escorting')return {...s,ace:{...idle(s.ace),yaw:visitor.yaw},brent:{...idle(s.brent),yaw:visitor.yaw}};
 const dt=Math.min(.1,elapsed),next={...s};
 const returning=s.phase==='returning';
 for(const id of ids){
  const other=id==='ace'?next.brent:next.ace,pose=next[id];
  const canStand:Stand=p=>finite(p)&&walkable(p)&&distance(p,visitor)>=MIN_VISITOR&&distance(p,other)>=MIN_TEAM;
  const goal=returning?s.posts[id]:goalFor(id,visitor,canStand,other);
  next[id]=advance(pose,goal,dt,canStand);
  // At the formation slot, align with the visitor rather than retaining the arrival heading.
  if(!returning&&goal&&settled(next[id],goal)&&next[id].motion==='idle')next[id]={...next[id],yaw:visitor.yaw};
 }
 if(returning&&ids.every(id=>settled(next[id],s.posts[id])))return {...next,phase:'standby',ace:idle(next.ace),brent:idle(next.brent)};
 if(s.phase==='approaching'&&ids.every(id=>distance(next[id],visitor)<3.7+Math.max(0,Math.min(5,visitor.formationDepth??0))))return {...next,phase:'escorting'};
 return next;
}
