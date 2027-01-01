import {DISTRICT_LIMIT,RADIUS,SOLIDS,type Point,type Rect,walkingHeight} from './district-layout';
import {AIRPORT_PEDESTRIAN_SOLIDS,AIRPORT_VIEWING_APRON,EXPANSION_BOUNDS,PARCELS,type Parcel} from './verse-expansion';
import {ROAD_RECTS,EXPANSION_MODEL_BOUNDS,defaultVerseLayout,modelSolids,STREET_SOLIDS,placementRect,findPlacement,transformPoint,baseAsset,type VerseLayout} from './verse-layout';
export {CORE_ROADS,ROAD_RECTS,EXPANSION_MODEL_BOUNDS} from './verse-layout';
const contains=(r:Rect,p:Point)=>p.x>=r.minX&&p.x<=r.maxX&&p.z>=r.minZ&&p.z<=r.maxZ;
export const onRoad=(p:Point)=>ROAD_RECTS.some(r=>contains(r,p));
/** These are the exterior envelope of each baked model, generated from its GLB POSITION bounds.
 * Entrances to legacy services remain in TROO Town; don't walk through the static building mesh. */
export const EXPANSION_SOLIDS=[...Object.entries(EXPANSION_MODEL_BOUNDS).filter(([id])=>id!=='airport').map(([,r])=>r),...AIRPORT_PEDESTRIAN_SOLIDS];
export function canWalkVerse(p:Point,solids:readonly Rect[]=[...SOLIDS,...EXPANSION_SOLIDS]){
 if(!Number.isFinite(p.x)||!Number.isFinite(p.z)||p.x<EXPANSION_BOUNDS.minX+RADIUS||p.x>EXPANSION_BOUNDS.maxX-RADIUS||p.z<EXPANSION_BOUNDS.minZ+RADIUS||p.z>EXPANSION_BOUNDS.maxZ-RADIUS)return false;
 return !solids.some(r=>{const dx=p.x-Math.max(r.minX,Math.min(r.maxX,p.x)),dz=p.z-Math.max(r.minZ,Math.min(r.maxZ,p.z));return dx*dx+dz*dz<RADIUS*RADIUS;});
}
export function moveVerseWalker(p:Point,dx:number,dz:number,solids:readonly Rect[]){
 if(!Number.isFinite(dx)||!Number.isFinite(dz)||!canWalkVerse(p,solids)||Math.hypot(dx,dz)>2)return p;
 const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.12));let {x,z}=p;
 for(let i=0;i<steps;i++){if(canWalkVerse({x:x+dx/steps,z},solids))x+=dx/steps;if(canWalkVerse({x,z:z+dz/steps},solids))z+=dz/steps;}
 return {x,z};
}
/** Whole footprint covered by the union of road rectangles, not merely its center/corners.
 * Partition by road edges and verify every cell midpoint. This closes concave intersection gaps. */
export function roadCovers(b:Rect){
 if(![b.minX,b.maxX,b.minZ,b.maxZ].every(Number.isFinite)||b.minX>=b.maxX||b.minZ>=b.maxZ)return false;
 const roads=ROAD_RECTS.filter(r=>r.minX<b.maxX&&r.maxX>b.minX&&r.minZ<b.maxZ&&r.maxZ>b.minZ);
 const xs=[b.minX,b.maxX,...roads.flatMap(r=>[r.minX,r.maxX]).filter(x=>x>b.minX&&x<b.maxX)].sort((a,b)=>a-b);
 const zs=[b.minZ,b.maxZ,...roads.flatMap(r=>[r.minZ,r.maxZ]).filter(z=>z>b.minZ&&z<b.maxZ)].sort((a,b)=>a-b);
 for(let i=1;i<xs.length;i++)for(let j=1;j<zs.length;j++)if(!roads.some(r=>contains(r,{x:(xs[i-1]+xs[i])/2,z:(zs[j-1]+zs[j])/2})))return false;
 return true;
}
/** Exact oriented body rectangle versus axis-aligned cell, using all four SAT axes.
 * Contact without positive overlap is allowed, but no part of the SUV can leave the road. */
export type OrientedBody=Point&{yaw:number;halfWidth:number;halfLength:number};
export function bodyBounds(p:OrientedBody):Rect{
 const c=Math.abs(Math.cos(p.yaw)),s=Math.abs(Math.sin(p.yaw)),hx=c*p.halfWidth+s*p.halfLength,hz=s*p.halfWidth+c*p.halfLength;
 return {minX:p.x-hx,maxX:p.x+hx,minZ:p.z-hz,maxZ:p.z+hz};
}
export function bodyOverlapsRect(p:OrientedBody,r:Rect){
 const c=Math.cos(p.yaw),s=Math.sin(p.yaw),dx=(r.minX+r.maxX)/2-p.x,dz=(r.minZ+r.maxZ)/2-p.z;
 const hx=(r.maxX-r.minX)/2,hz=(r.maxZ-r.minZ)/2,ac=Math.abs(c),as=Math.abs(s),eps=1e-8;
 return Math.abs(dx)<hx+ac*p.halfWidth+as*p.halfLength-eps&&
  Math.abs(dz)<hz+as*p.halfWidth+ac*p.halfLength-eps&&
  Math.abs(dx*c-dz*s)<p.halfWidth+hx*ac+hz*as-eps&&
  Math.abs(dx*s+dz*c)<p.halfLength+hx*as+hz*ac-eps;
}
export function roadCoversBody(p:OrientedBody,extraRoads:readonly Rect[]=[]){
 if(![p.x,p.z,p.yaw,p.halfWidth,p.halfLength].every(Number.isFinite)||p.halfWidth<=0||p.halfLength<=0)return false;
 const b=bodyBounds(p);
 const roads=(extraRoads.length?[...ROAD_RECTS,...extraRoads]:ROAD_RECTS).filter(r=>r.minX<b.maxX&&r.maxX>b.minX&&r.minZ<b.maxZ&&r.maxZ>b.minZ);
 if(roads.some(r=>b.minX>=r.minX&&b.maxX<=r.maxX&&b.minZ>=r.minZ&&b.maxZ<=r.maxZ))return true;
 const xs=[...new Set([b.minX,b.maxX,...roads.flatMap(r=>[r.minX,r.maxX]).filter(x=>x>b.minX&&x<b.maxX)])].sort((a,b)=>a-b);
 const zs=[...new Set([b.minZ,b.maxZ,...roads.flatMap(r=>[r.minZ,r.maxZ]).filter(z=>z>b.minZ&&z<b.maxZ)])].sort((a,b)=>a-b);
 for(let i=1;i<xs.length;i++)for(let j=1;j<zs.length;j++){
  const cell={minX:xs[i-1],maxX:xs[i],minZ:zs[j-1],maxZ:zs[j]};
  if(!roads.some(r=>contains(r,{x:(cell.minX+cell.maxX)/2,z:(cell.minZ+cell.maxZ)/2}))&&bodyOverlapsRect(p,cell))return false;
 }
 return true;
}
export function verseWalkingHeight(p:Point,layout:VerseLayout=defaultVerseLayout()){
 if(layout.placements.some(v=>v.enabled&&baseAsset(v.id)?.kind==='core'&&contains(placementRect(v),p)))return .16;
 if(onRoad(p))return 0;
 if(contains(DISTRICT_LIMIT,p))return walkingHeight(p);
 return PARCELS.some(v=>Math.abs(p.x-v.x)<=v.w/2-1&&Math.abs(p.z-v.z)<=v.d/2-1)?0:-.05;
}
export function verseSolids(layout:VerseLayout){return [...STREET_SOLIDS,...modelSolids(layout)];}
/** Approach the actual transformed building frontage; try alternate sides if the front is blocked. */
export function assetArrival(id:string,layout:VerseLayout,solids:readonly Rect[]){
 const asset=baseAsset(id),p=findPlacement(layout,id);if(!asset||!p?.enabled)return null;
 const b=asset.bounds;
 const side=asset.kind==='core'?(asset.x>0?-1:1):id==='airport'?0:asset.x>0?-1:1;
 const front=side===0?{x:0,z:b.maxZ}:{x:side>0?b.maxX:b.minX,z:asset.z};
 // Airport terminal is on the south perimeter. Other assets preserve their original frontage.
 for(const offset of [0,2,-2,4,-4,6,-6,9,-9])for(const gap of [1.3,2.2,3.2,4.2]){
  const raw=side?{x:front.x+side*gap,z:front.z+offset}:{x:front.x+offset,z:front.z+gap};
  const dest=transformPoint(raw,p),target=transformPoint(front,p);
  if(canWalkVerse(dest,solids)&&!onRoad(dest))return {...dest,yaw:Math.atan2(dest.x-target.x,dest.z-target.z)};
 }
 // If the front is obstructed after an edit, find another exterior approach rather
 // than silently dropping the directory action or placing the visitor inside the mesh.
 const r=placementRect(p);
 for(const gap of [1.4,2.5,4,6,9])for(const offset of [0,2,-2,5,-5]){
  for(const dest of [{x:r.minX-gap,z:p.z+offset},{x:r.maxX+gap,z:p.z+offset},{x:p.x+offset,z:r.minZ-gap},{x:p.x+offset,z:r.maxZ+gap}]){
   if(canWalkVerse(dest,solids)&&!onRoad(dest))return {...dest,yaw:Math.atan2(dest.x-p.x,dest.z-p.z)};
  }
 }
 return null;
}
export function parcelArrival(parcel:Parcel,solids:readonly Rect[]=[...SOLIDS,...EXPANSION_SOLIDS],layout:VerseLayout=defaultVerseLayout()){return assetArrival(parcel.id,layout,solids);}

/** Paved pedestrian connector to the actual saved frontage, never a drivable lane. */
export function buildingWalkway(id:string,layout:VerseLayout):{x:number;z:number;w:number;d:number}|null{
 const solids=verseSolids(layout),arrival=assetArrival(id,layout,solids);if(!arrival)return null;
 const candidates=ROAD_RECTS.map(r=>({x:Math.max(r.minX,Math.min(r.maxX,arrival.x)),z:Math.max(r.minZ,Math.min(r.maxZ,arrival.z))})).filter(p=>p.x===arrival.x||p.z===arrival.z).sort((a,b)=>Math.hypot(a.x-arrival.x,a.z-arrival.z)-Math.hypot(b.x-arrival.x,b.z-arrival.z));
 for(const p of candidates){
  const len=Math.hypot(p.x-arrival.x,p.z-arrival.z);if(len<.1||len>80)continue;
  const count=Math.ceil(len/.3);let clear=true;
  for(let i=0;i<=count;i++){const t=i/count;if(!canWalkVerse({x:p.x+(arrival.x-p.x)*t,z:p.z+(arrival.z-p.z)*t},solids)){clear=false;break;}}
  if(clear)return {x:(p.x+arrival.x)/2,z:(p.z+arrival.z)/2,w:Math.max(2.1,Math.abs(p.x-arrival.x)+.7),d:Math.max(2.1,Math.abs(p.z-arrival.z)+.7)};
 }
 return null;
}

/** Safe close-up of the parked airliner, following the saved airport placement. */
export function aircraftViewingPoint(layout:VerseLayout,solids:readonly Rect[]){
 const airport=findPlacement(layout,'airport');if(!airport.enabled)return null;
 const target=transformPoint(AIRPORT_VIEWING_APRON,airport);
 for(const offset of [0,-4,4,-8,8])for(const gap of [0,2,4,6]){
  const p=transformPoint({x:AIRPORT_VIEWING_APRON.view.x+offset,z:AIRPORT_VIEWING_APRON.view.z+gap},airport);
  if(canWalkVerse(p,solids)&&!onRoad(p))return {...p,yaw:Math.atan2(p.x-target.x,p.z-target.z)};
 }
 return null;
}
