import type {Point} from './district-layout';
import {assetDisplayName,ROAD_SPECS,VERSE_ASSETS,baseAsset,findPlacement,streetDefinitions,streetName,type VerseLayout} from './verse-layout';
import {assetArrival,canWalkVerse,verseSolids} from './verse-navigation';
import {canDriveAt,vehicleExit,type VehicleState} from './verse-vehicle';
import {AIRPORT_DROPOFFS,AIRPORT_HELIPAD} from './verse-expansion';
export const HELIPAD_DESTINATION='airport-helipad';
export function gpsDestinations(layout:VerseLayout,names:Readonly<Record<string,string>>={}){
 const buildings=VERSE_ASSETS.filter(a=>findPlacement(layout,a.id).enabled).map(a=>({id:a.id,name:names[a.id]??assetDisplayName(layout,a.id)}));
 const airport=buildings.find(a=>a.id==='airport');
 return [...(airport?[{...airport,name:airport.name+' · Terminal'}]:[]),{id:HELIPAD_DESTINATION,name:'Airport · Helicopter helipad'},...buildings.filter(a=>a.id!=='airport')];
}
type Street={axis:'x'|'z';fixed:number;min:number;max:number};
export type GPSRoute={id:string;name:string;points:Point[];distance:number;instruction:string;arrival:Point;stop:Point};
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(x,b));
const at=(s:Street,t:number):Point=>s.axis==='x'?{x:t,z:s.fixed}:{x:s.fixed,z:t};
const coordinate=(s:Street,p:Point)=>s.axis==='x'?p.x:p.z;
const heading=(a:Point,b:Point)=>Math.atan2(b.x-a.x,b.z-a.z);
const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
/** Connected centerline graph extracted from the same rectangles used to render and collide. */
export function streetAxes():Street[]{
 const raw:Street[]=ROAD_SPECS.map(r=>r.w>r.d?{axis:'x',fixed:r.z,min:r.x-r.w/2,max:r.x+r.w/2}:{axis:'z',fixed:r.x,min:r.z-r.d/2,max:r.z+r.d/2});
 const merged:Street[]=[];
 for(const s of raw.sort((a,b)=>a.axis.localeCompare(b.axis)||a.fixed-b.fixed||a.min-b.min)){
  const prev=merged.at(-1);if(prev&&prev.axis===s.axis&&prev.fixed===s.fixed&&s.min<=prev.max+.001)prev.max=Math.max(prev.max,s.max);else merged.push({...s});
 }
 return merged;
}
const axes=streetAxes();
function safeOn(s:Street,p:Point){return canDriveAt({...p,yaw:s.axis==='x'?Math.PI/2:0,speed:0,steer:0});}
function projection(s:Street,p:Point){return at(s,clamp(coordinate(s,p),s.min+3.1,s.max-3.1));}
function key(p:Point){return p.x.toFixed(4)+','+p.z.toFixed(4);}
function path(start:{s:Street;p:Point},end:{s:Street;p:Point}):Point[]|null{
 const nodes=new Map<string,Point>(),edges=new Map<string,{to:string;weight:number}[]>(),points=new Map<Street,Point[]>(axes.map(s=>[s,[]]));
 const add=(s:Street,p:Point)=>{if(!safeOn(s,p))return;points.get(s)!.push(p);nodes.set(key(p),p);};
 for(const s of axes){add(s,at(s,s.min+3.1));add(s,at(s,s.max-3.1));}
 for(const x of axes.filter(s=>s.axis==='x'))for(const z of axes.filter(s=>s.axis==='z')){
  const p={x:z.fixed,z:x.fixed};if(p.x>=x.min&&p.x<=x.max&&p.z>=z.min&&p.z<=z.max&&safeOn(x,p)&&safeOn(z,p)){add(x,p);add(z,p);}
 }
 add(start.s,start.p);add(end.s,end.p);
 for(const s of axes){
  const ps=points.get(s)!.sort((a,b)=>coordinate(s,a)-coordinate(s,b));
  for(let i=1;i<ps.length;i++){const a=ps[i-1],b=ps[i],len=dist(a,b);if(!len)continue;
   // Centerlines must actually admit the full SUV footprint all along the edge.
   let ok=true;for(let j=0;j<=Math.ceil(len/2);j++){const t=j/Math.ceil(len/2);if(!safeOn(s,{x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})){ok=false;break;}}
   if(!ok)continue;for(const [u,v] of [[a,b],[b,a]]){const k=key(u),es=edges.get(k)??[];es.push({to:key(v),weight:len});edges.set(k,es);}
  }
 }
 const source=key(start.p),target=key(end.p);if(!nodes.has(source)||!nodes.has(target))return null;
 const costs=new Map<string,number>([[source,0]]),previous=new Map<string,string>(),remaining=new Set(nodes.keys());
 while(remaining.size){let best:string|undefined,cost=Infinity;for(const k of remaining){const d=costs.get(k)??Infinity;if(d<cost){best=k;cost=d;}}if(best===undefined)return null;if(best===target)break;remaining.delete(best);
  for(const e of edges.get(best)??[]){const d=cost+e.weight;if(d<(costs.get(e.to)??Infinity)){costs.set(e.to,d);previous.set(e.to,best);}}
 }
 const out:Point[]=[];let k=target;while(true){const p=nodes.get(k);if(!p)return null;out.unshift(p);if(k===source)break;const from=previous.get(k);if(!from)return null;k=from;}
 return out.filter((p,i)=>i===0||i===out.length-1||Math.abs(wrap(heading(out[i-1],p)-heading(p,out[i+1])))>.01);
}
/** Both airport pull-outs are rendered asphalt. The graph keeps 15 through streets;
 * each final approach is a marked, low-speed pull-out from its connected centerline. */
function airportBayRoute(car:VehicleState,id:string,layout:VerseLayout,name?:string):GPSRoute|null{
 const heli=id===HELIPAD_DESTINATION,bay=heli?AIRPORT_DROPOFFS.helipad:AIRPORT_DROPOFFS.terminal;
 const arrival=heli?{x:AIRPORT_HELIPAD.x+8,z:AIRPORT_HELIPAD.z}:assetArrival('airport',layout,verseSolids(layout));
 if(!arrival)return null;
 const stop=bay.stop,label=heli?'Airport · Helicopter helipad':(name??'TROO Airport')+' · Terminal';
 const stopped={...stop,yaw:bay.yaw,speed:0,steer:0};
 if(!canDriveAt(stopped)||!vehicleExit(stopped,layout))return null;
 const remaining=dist(car,stop);
 if(remaining<3.5)return {id,name:label,points:[{x:car.x,z:car.z},stop],distance:remaining,instruction:'Arrived · stop in the marked drop-off and exit',arrival,stop};
 if(Math.abs(car.x-bay.x)<bay.w/2&&Math.abs(car.z-bay.z)<bay.d/2)return {
  id,name:label,points:[{x:car.x,z:car.z},stop],distance:remaining,instruction:'Slow down · park in the marked drop-off',arrival,stop
 };
 const startScore=(a:{s:Street;p:Point})=>dist(a.p,car)+Math.abs(Math.sin(car.yaw-(a.s.axis==='x'?Math.PI/2:0)))*8;
 const starts=axes.map(s=>({s,p:projection(s,car)})).filter(a=>safeOn(a.s,a.p)&&dist(a.p,car)<=12).sort((a,b)=>startScore(a)-startScore(b));
 const street=axes.find(s=>heli?s.axis==='z'&&s.fixed===197:s.axis==='x'&&s.fixed===-116)!;
 const approaches=heli?[{x:197,z:-180},{x:197,z:-140}]:[{x:0,z:-116},{x:42,z:-116}];
 let best:GPSRoute|null=null,bestCost=Infinity;
 for(const approach of approaches)for(const start of starts.slice(0,3)){
  const points=path(start,{s:street,p:approach});if(!points)continue;
  const distance=points.reduce((sum,p,i)=>sum+(i?dist(points[i-1],p):0),dist(car,start.p))+dist(approach,stop);
  const near=dist(car,approach)<12||remaining<17,first=points.length>1?heading(points[0],points[1]):heading(car,stop),diff=wrap(first-car.yaw);
  let instruction='Slow down · pull into the marked '+(heli?'helipad':'terminal')+' drop-off';
  if(!near){
   if(Math.abs(diff)>2.3)instruction='Turn around when clear';
   else if(Math.abs(diff)>.9)instruction='Turn '+(diff>0?'left':'right')+' onto the route';
   else if(points.length>2){const next=heading(points[1],points[2]),turn=wrap(next-first);instruction='In '+Math.max(0,Math.round(dist(car,points[1])))+' m, turn '+(turn>0?'left':'right');}
   else instruction='Continue '+Math.round(distance)+' m to drop-off';
  }
  const cost=distance+startScore(start)*.5;
  if(cost<bestCost){bestCost=cost;best={id,name:label,points:[...points,stop],distance,instruction,arrival,stop};}
 }
 return best;
}
export function routeToBuilding(car:VehicleState,id:string,layout:VerseLayout,name?:string):GPSRoute|null{
 if(!canDriveAt(car))return null;
 if(id===HELIPAD_DESTINATION)return airportBayRoute(car,id,layout);
 const asset=baseAsset(id);if(!asset||!findPlacement(layout,id)?.enabled)return null;
 const airport=findPlacement(layout,'airport');
 if(id==='airport'&&airport.x===asset.x&&airport.z===asset.z&&airport.rotation===0)return airportBayRoute(car,id,layout,name);
 const arrival=assetArrival(id,layout,verseSolids(layout));if(!arrival)return null;
 const solids=verseSolids(layout);
 const alignment=(s:Street)=>Math.abs(Math.sin(car.yaw-(s.axis==='x'?Math.PI/2:0)));
 const startScore=(a:{s:Street;p:Point})=>dist(a.p,car)+alignment(a.s)*8;
 const starts=axes.map(s=>({s,p:projection(s,car)})).filter(a=>safeOn(a.s,a.p)).sort((a,b)=>startScore(a)-startScore(b));
 const walkClear=(a:Point,b:Point)=>{const count=Math.max(1,Math.ceil(dist(a,b)/.35));for(let i=0;i<=count;i++){const t=i/count;if(!canWalkVerse({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t},solids))return false;}return true;};
 const ends=axes.map(s=>({s,p:projection(s,arrival)})).filter(a=>safeOn(a.s,a.p)&&walkClear(a.p,arrival)&&vehicleExit({...a.p,yaw:a.s.axis==='x'?Math.PI/2:0,speed:0,steer:0},layout)).sort((a,b)=>dist(a.p,arrival)-dist(b.p,arrival));
 if(!starts.length||!ends.length)return null;
 // Use the closest valid access road; allow another centerline at intersections.
 for(const end of ends.slice(0,4)){
  if(dist(end.p,arrival)>80)continue;
  for(const start of starts.slice(0,3)){
   if(dist(start.p,car)>8)continue;const points=path(start,end);if(!points)continue;
   const distance=points.reduce((sum,p,i)=>sum+(i?dist(points[i-1],p):0),dist(car,start.p));
   let instruction='Continue to destination';
   if(dist(car,end.p)<5)instruction='Arrived · stop and exit to walk to the entrance';
   else if(points.length>1){
    const first=heading(points[0],points[1]),diff=wrap(first-car.yaw);
    if(Math.abs(diff)>2.3)instruction='Turn around when clear';
    else if(Math.abs(diff)>.9)instruction='Turn '+(diff>0?'left':'right')+' onto the route';
    else if(points.length>2){const next=heading(points[1],points[2]),turn=wrap(next-first);instruction='In '+Math.max(0,Math.round(dist(car,points[1])))+' m, turn '+(turn>0?'left':'right');}
    else instruction='Continue '+Math.round(distance)+' m to destination';
   }
   return {id,name:name??asset.name,points,distance,instruction,arrival,stop:end.p};
  }
 }
 return null;
}

export const MAP_PIN_DESTINATION='map-pin';
/** Map clicks are projected onto the actual drivable graph, never onto a building
 * or a remote geographic road. Stop must have a collision-free pedestrian exit. */
export function routeToPin(car:VehicleState,pin:Point,layout:VerseLayout):GPSRoute|null{
 if(!canDriveAt(car)||!Number.isFinite(pin.x)||!Number.isFinite(pin.z))return null;
 const score=(a:{s:Street;p:Point})=>dist(car,a.p)+8*Math.abs(Math.sin(car.yaw-(a.s.axis==='x'?Math.PI/2:0)));
 const starts=axes.map(s=>({s,p:projection(s,car)})).filter(a=>safeOn(a.s,a.p)&&dist(car,a.p)<=8).sort((a,b)=>score(a)-score(b));
 const ends=axes.map(s=>({s,p:projection(s,pin)})).filter(a=>dist(pin,a.p)<=20&&safeOn(a.s,a.p)&&vehicleExit({...a.p,yaw:a.s.axis==='x'?Math.PI/2:0,speed:0,steer:0},layout)).sort((a,b)=>dist(pin,a.p)-dist(pin,b.p));
 for(const end of ends.slice(0,3))for(const start of starts.slice(0,3)){
  const points=path(start,end);if(!points)continue;const stop=end.p,arrival=vehicleExit({...stop,yaw:end.s.axis==='x'?Math.PI/2:0,speed:0,steer:0},layout)!;
  const distance=points.reduce((sum,p,i)=>sum+(i?dist(points[i-1],p):0),dist(car,start.p));
  return{id:MAP_PIN_DESTINATION,name:'Map pin · '+streetLabel(layout,end.s),points,distance,arrival,stop,instruction:dist(car,stop)<5?'Arrived · stop and exit':'Follow the highlighted route · '+Math.round(distance)+' m'};
 }
 return null;
}
function streetLabel(layout:VerseLayout,s:Street){const id=s.axis+':'+s.fixed;return streetName(layout,streetDefinitions().find(a=>a.id===id)??{...s,id,name:'Road '+s.fixed});}
