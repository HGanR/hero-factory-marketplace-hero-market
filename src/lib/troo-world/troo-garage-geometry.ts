// Measured geometry of the prepared TROO Garage GLB. +Z is the local street-facing entrance.
// Fixed world site, not a new editable building or a change to the published city inventory.
export type GaragePoint={x:number;z:number};
export type GarageRect={minX:number;maxX:number;minZ:number;maxZ:number};
export type GaragePose=GaragePoint&{yaw:number;speed:number;steer:number};
export const TROO_GARAGE_MODEL='/troo-verse/garage/troo-garage-v2.glb';
export const TROO_IMPERIAL_MODEL='/troo-verse/vehicles/troo-imperial-v2.glb';
export const TROO_GARAGE_SITE={x:60.5,z:58.5,yaw:-Math.PI/2,width:40,depth:20,roofHeight:6.12,doorWidth:11,doorHeight:3.85} as const;
export const GARAGE_SAFETY_FOOTPRINT={halfWidth:1.27,halfLength:3.02} as const;
// Local +Z faces East Meridian Avenue.
export function garageWorldPoint(p:GaragePoint):GaragePoint {
 const {x,z,yaw}=TROO_GARAGE_SITE;
 const c=Math.round(Math.cos(yaw)),s=Math.round(Math.sin(yaw));
 return {x:x+p.x*c+p.z*s,z:z-p.x*s+p.z*c};
}
export function garageLocalPoint(p:GaragePoint):GaragePoint {
 const {x,z,yaw}=TROO_GARAGE_SITE;
 const c=Math.round(Math.cos(yaw)),s=Math.round(Math.sin(yaw));
 const dx=p.x-x,dz=p.z-z;
 return {x:dx*c-dz*s,z:dx*s+dz*c};
}
export function garageWorldRect(r:GarageRect):GarageRect {
 const a=garageWorldPoint({x:r.minX,z:r.minZ}),b=garageWorldPoint({x:r.maxX,z:r.maxZ});
 return {minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minZ:Math.min(a.z,b.z),maxZ:Math.max(a.z,b.z)};
}
export const GARAGE_LOCAL_FLOOR={minX:-20,maxX:20,minZ:-10,maxZ:10} as const;
export const GARAGE_LOCAL_APRON={minX:-5.5,maxX:5.5,minZ:10,maxZ:18.5} as const;
// Full rendered walls/jambs, not a solid bounding box that would block the garage entrance.
export const GARAGE_LOCAL_WALLS:readonly GarageRect[]=[
 {minX:-20,maxX:-19.45,minZ:-10,maxZ:10},
 {minX:19.45,maxX:20,minZ:-10,maxZ:10},
 {minX:-20,maxX:20,minZ:-10,maxZ:-9.6},
 {minX:-20,maxX:-5.5,minZ:9.34,maxZ:10.03},
 {minX:5.5,maxX:20,minZ:9.34,maxZ:10.03},
];
// Street frontage route is a normal road pin, not an automatic garage maneuver.
export const GARAGE_STREET_APPROACH={x:42,z:TROO_GARAGE_SITE.z} as const;
/** Clear arrival just inside the entrance, away from parked bays. */
export function garageVisitPoint(canStand:(p:GaragePoint)=>boolean):GaragePoint|null {
 for(const z of [6,4,2])for(const x of [0,-3,3]){
  const p=garageWorldPoint({x,z});if(canStand(p))return p;
 }
 return null;
}
export const GARAGE_BOUNDS=garageWorldRect(GARAGE_LOCAL_FLOOR);
export const GARAGE_APRON=garageWorldRect(GARAGE_LOCAL_APRON);
export const GARAGE_ROADS=[GARAGE_BOUNDS,GARAGE_APRON] as const;
export const GARAGE_WALLS=GARAGE_LOCAL_WALLS.map(garageWorldRect);
export const GARAGE_BAYS=Array.from({length:8},(_,i)=>{
 const x=-14+4*i,z=-5.65,bounds={minX:x-1.95,maxX:x+1.95,minZ:z-3.75,maxZ:z+3.75};
 return {id:'TG-'+String(i+1).padStart(2,'0'),local:{x,z},bounds:garageWorldRect(bounds),pose:{...garageWorldPoint({x,z}),yaw:TROO_GARAGE_SITE.yaw+Math.PI,speed:0,steer:0}};
});
const overlap=(a:GarageRect,b:GarageRect,pad=0)=>a.minX<b.maxX+pad&&a.maxX>b.minX-pad&&a.minZ<b.maxZ+pad&&a.maxZ>b.minZ-pad;
/** Disable the entire garage if the actual published placement, pedestrian fixture, or reserve blocks its site.
 * The caller supplies the actual layout envelope list, not assumed default coordinates. */
export function garageSiteClear(solids:readonly GarageRect[]) {
 return !solids.some(s=>overlap(s,GARAGE_BOUNDS,.5)||overlap(s,GARAGE_APRON,.1));
}
/** Conservative SUV-sized footprint, so the narrower Imperial fits too.
 * Full body must be inside the marked bay, stationary and aligned before parking is recognized. */
export function parkedGarageBay(p:GaragePose) {
 if(![p.x,p.z,p.yaw,p.speed,p.steer].every(Number.isFinite)||Math.abs(p.speed)>=.25)return null;
 if(Math.abs(Math.sin(p.yaw))<Math.cos(Math.PI/12))return null;
 const c=Math.abs(Math.cos(p.yaw)),s=Math.abs(Math.sin(p.yaw));
 const hx=c*GARAGE_SAFETY_FOOTPRINT.halfWidth+s*GARAGE_SAFETY_FOOTPRINT.halfLength;
 const hz=s*GARAGE_SAFETY_FOOTPRINT.halfWidth+c*GARAGE_SAFETY_FOOTPRINT.halfLength;
 return GARAGE_BAYS.find(b=>p.x-hx>=b.bounds.minX&&p.x+hx<=b.bounds.maxX&&p.z-hz>=b.bounds.minZ&&p.z+hz<=b.bounds.maxZ)??null;
}

export function garageContains(p:GaragePoint) {
 return p.x>=GARAGE_BOUNDS.minX&&p.x<=GARAGE_BOUNDS.maxX&&p.z>=GARAGE_BOUNDS.minZ&&p.z<=GARAGE_BOUNDS.maxZ;
}
/** A close, clear door approach within the garage. Never teleport to a far sidewalk. */
export function garageExitPoint(car:GaragePose,canStand:(p:GaragePoint)=>boolean):GaragePoint|null {
 if(!parkedGarageBay(car))return null;
 for(const radius of [2.2,2.8,3.4])for(const side of [1,-1]){
  const a=car.yaw+side*Math.PI/2,p={x:car.x+Math.sin(a)*radius,z:car.z+Math.cos(a)*radius};
  if(p.x>GARAGE_BOUNDS.minX+.6&&p.x<GARAGE_BOUNDS.maxX-.6&&p.z>GARAGE_BOUNDS.minZ+.6&&p.z<GARAGE_BOUNDS.maxZ-.6&&canStand(p))return p;
 }
 return null;
}
