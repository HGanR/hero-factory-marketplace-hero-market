import {DISTRICT_LIMIT,RADIUS,SOLIDS,type Point,type Rect,walkingHeight} from './district-layout';
import {EXPANSION_BOUNDS,EXPANSION_ROADS,PARCELS,type Parcel} from './verse-expansion';
/** Road surfaces are shared with the scene (including the two Meridian cross-street joins). */
export const CORE_ROADS=[{x:0,z:0,w:12.8,d:146},{x:0,z:-35,w:72,d:12.4}] as const;
export const ROAD_RECTS=[...CORE_ROADS,...EXPANSION_ROADS].map(r=>({minX:r.x-r.w/2,maxX:r.x+r.w/2,minZ:r.z-r.d/2,maxZ:r.z+r.d/2}));
const contains=(r:Rect,p:Point)=>p.x>=r.minX&&p.x<=r.maxX&&p.z>=r.minZ&&p.z<=r.maxZ;
export const onRoad=(p:Point)=>ROAD_RECTS.some(r=>contains(r,p));
/** These are the exterior envelope of each baked model, generated from its GLB POSITION bounds.
 * Entrances to legacy services remain in TROO Town; don't walk through the static building mesh. */
export const EXPANSION_MODEL_BOUNDS:Readonly<Record<string,Rect>>={
 'forest':{minX:66.0,maxX:90.0,minZ:115.0,maxZ:145.0},
 'nft':{minX:145.76,maxX:168.24,minZ:-75.38,maxZ:-50.62},
 'recording':{minX:-88.94,maxX:-67.06,minZ:-11.23,maxZ:11.23},
 'storefront-a':{minX:-84.76,maxX:-71.3,minZ:56.29,maxZ:73.66},
 'storefront-b':{minX:71.3,maxX:84.76,minZ:56.34,maxZ:73.71},
 'storefront-c':{minX:-88.37,maxX:-67.66,minZ:116.65,maxZ:143.36},
 'tax':{minX:147.5,maxX:166.5,minZ:-12.51,maxZ:12.51},
 'ai':{minX:-177.11,maxX:-136.89,minZ:-21.0,maxZ:21.0},
 'airport':{minX:-147.0,maxX:147.0,minZ:-196.04,maxZ:-125.96},
 'center':{minX:-88.96,maxX:-67.02,minZ:-84.0,maxZ:-42.02},
 'seal-maker':{minX:-172.48,maxX:-141.52,minZ:-84.0,maxZ:-42.0},
 'smart-trust':{minX:58.95,maxX:97.05,minZ:-84.0,maxZ:-42.0},
 'sovereign':{minX:62.7,maxX:93.3,minZ:-21.0,maxZ:21.0},
};
export const EXPANSION_SOLIDS=Object.values(EXPANSION_MODEL_BOUNDS);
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
export function verseWalkingHeight(p:Point){
 if(contains(DISTRICT_LIMIT,p))return walkingHeight(p);
 if(onRoad(p))return 0;
 return PARCELS.some(v=>Math.abs(p.x-v.x)<=v.w/2-1&&Math.abs(p.z-v.z)<=v.d/2-1)?0:-.05;
}
/** Arrival just outside the model's street-facing envelope, close enough to visit on foot. */
export function parcelArrival(parcel:Parcel,solids:readonly Rect[]=[...SOLIDS,...EXPANSION_SOLIDS]){
 const b=EXPANSION_MODEL_BOUNDS[parcel.id]??{minX:parcel.x-3,maxX:parcel.x+3,minZ:parcel.z-3,maxZ:parcel.z+3};
 const side=parcel.x===0?0:parcel.x>0?-1:1;
 for(const offset of [0,2,-2,4,-4,6,-6])for(const gap of [1.3,2.2,3.2]){
  const p=side?{x:side>0?b.maxX+gap:b.minX-gap,z:(b.minZ+b.maxZ)/2+offset}:{x:parcel.x+offset,z:b.maxZ+gap};
  if(canWalkVerse(p,solids)&&!onRoad(p))return {...p,yaw:side*Math.PI/2};
 }
 return null;
}
