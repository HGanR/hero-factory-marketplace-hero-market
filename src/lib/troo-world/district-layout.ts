/** Meridian Boulevard's meter-based plan. Independent of all stored worlds. */
export type Point = { x: number; z: number };
export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };
export const DISTRICT_LIMIT = { minX: -36, maxX: 36, minZ: -71, maxZ: 71 };
export const SPAWN = { x: 8.5, z: 37, yaw: .26 };
export const RADIUS = .34;
export const WALK_SPEED = 3.7;
export const EYE_HEIGHT=1.69;
export const LOBBY = { minX: 11, maxX: 30, minZ: -24, maxZ: -2, doorZ: -13, doorHalf: 1.8 };
export const DOOR_HEIGHT=3.05;
export type Interior='exchange'|'works'|'cafe';
export type Block = { id: string; side: -1 | 1; z: number; width: number; depth: number; floors: number; style: 'stone'|'glass'|'brick'; name: string; interior?:Interior; lobby?: boolean };
export const BLOCKS: readonly Block[] = [
 {side:1,z:49,width:24,depth:19,floors:4,style:'stone',id:'meridian',name:'MERIDIAN'},
 {side:1,z:18,width:21,depth:18,floors:3,style:'glass',id:'troo-works',name:'TROO WORKS',interior:'works'},
 {side:1,z:-13,width:22,depth:19,floors:5,style:'glass',id:'troo-exchange',name:'TROO EXCHANGE',interior:'exchange',lobby:true},
 {side:1,z:-57,width:24,depth:23,floors:6,style:'stone',id:'arcadia',name:'THE ARCADIA'},
 {side:-1,z:49,width:24,depth:19,floors:3,style:'brick',id:'oak-ivy',name:'OAK & IVY',interior:'cafe'},
 {side:-1,z:18,width:22,depth:22,floors:5,style:'stone',id:'northline',name:'NORTHLINE'},
 {side:-1,z:-13,width:23,depth:19,floors:4,style:'brick',id:'atelier',name:'THE ATELIER'},
 {side:-1,z:-57,width:24,depth:23,floors:7,style:'glass',id:'aurora',name:'AURORA'}
];
export function buildingRect(b: Block): Rect { return { minX:b.side===1?11:-11-b.depth,maxX:b.side===1?11+b.depth:-11,minZ:b.z-b.width/2,maxZ:b.z+b.width/2}; }
export function localRect(b: Block,x:number,z:number,w:number,d:number):Rect {
 const wx=b.side*(11+z),wz=b.z-b.side*x;
 return {minX:wx-d/2,maxX:wx+d/2,minZ:wz-w/2,maxZ:wz+w/2};
}
export const LOBBY_DESK = {minX:24.5,maxX:27,minZ:-15.8,maxZ:-10.2};
export type Furnishing={x:number;z:number;w:number;d:number;kind:'desk'|'sofa'|'table'|'counter'|'planter'|'shelf'};
/** These positions are shared by rendering and collision; prevent furniture accidentally blocking the central aisle. */
export function furnishings(b:Block):Furnishing[] {
 if (!b.interior) return [];
 const desk:Furnishing={x:0,z:b.depth-4.25,w:5.5,d:2.5,kind:b.interior==='cafe'?'counter':'desk'};
 if(b.interior==='cafe')return [desk,...[-1,1].flatMap(s=>[4,8,12].map(z=>({x:s*6.6,z,w:2.6,d:2.5,kind:'table' as const})))];
 return [desk,...[-1,1].flatMap(s=>[
  {x:s*(b.width/2-2.1),z:5.7,w:1.55,d:2.7,kind:'sofa' as const},
  {x:s*(b.width/2-2.1),z:10.55,w:1.55,d:2.7,kind:'sofa' as const},
  {x:s*(b.width/2-1.55),z:b.depth-2.0,w:1.1,d:1.1,kind:'planter' as const}
 ])];
}
export const TREE_POINTS: Point[] = [-64,-51,-20,-5,10,24,40,55,65].flatMap(z=>[-1,1].map(side=>({x:side*7.25,z})));
export const BENCH_POINTS: Point[] = [-54,13,57].flatMap(z=>[-1,1].map(side=>({x:side*9.5,z})));
export const PARKED_CARS: Point[] = [{x:4.45,z:30},{x:-4.45,z:22},{x:4.45,z:-51},{x:-4.45,z:-9},{x:4.45,z:62}];
export function entryWalls(b:Block):Rect[] {
 const w=b.width,d=b.depth,half=LOBBY.doorHalf,wall=.32;
 return [
  localRect(b,-(w/2+half)/2,wall/2,w/2-half,wall),
  localRect(b,(w/2+half)/2,wall/2,w/2-half,wall),
  localRect(b,-(w-wall)/2,d/2,wall,d),localRect(b,(w-wall)/2,d/2,wall,d),
  localRect(b,0,d-wall/2,w,wall)
 ];
}
export const SHELTER:Rect={minX:-9.1,maxX:-7.35,minZ:30.9,maxZ:35.1};
export const SOLIDS: Rect[] = [
 SHELTER,
 ...BLOCKS.flatMap(b=>b.interior?[...entryWalls(b),...furnishings(b).map(f=>localRect(b,f.x,f.z,f.w,f.d))]:[buildingRect(b)]),
 ...TREE_POINTS.map(p=>({minX:p.x-.52,maxX:p.x+.52,minZ:p.z-.52,maxZ:p.z+.52})),
 ...BENCH_POINTS.map(p=>({minX:p.x-.44,maxX:p.x+.44,minZ:p.z-1.05,maxZ:p.z+1.05})),
 ...PARKED_CARS.map(p=>({minX:p.x-1.04,maxX:p.x+1.04,minZ:p.z-2.35,maxZ:p.z+2.35})),
];
export function canStand(p: Point, solids: readonly Rect[] = SOLIDS): boolean {
 if (!Number.isFinite(p.x)||!Number.isFinite(p.z)||p.x<DISTRICT_LIMIT.minX+RADIUS||p.x>DISTRICT_LIMIT.maxX-RADIUS||p.z<DISTRICT_LIMIT.minZ+RADIUS||p.z>DISTRICT_LIMIT.maxZ-RADIUS) return false;
 return !solids.some(r=> {const dx=p.x-Math.max(r.minX,Math.min(r.maxX,p.x));const dz=p.z-Math.max(r.minZ,Math.min(r.maxZ,p.z));return dx*dx+dz*dz<RADIUS*RADIUS;});
}
export function moveWalker(p: Point, dx: number, dz: number, solids: readonly Rect[] = SOLIDS): Point {
 if (!Number.isFinite(dx)||!Number.isFinite(dz)||!canStand(p,solids)) return p;
 const distance=Math.hypot(dx,dz); if(distance>2)return p;
 const steps=Math.max(1,Math.ceil(distance/.12)); let x=p.x,z=p.z;
 for(let i=0;i<steps;i++) {const nextX=x+dx/steps,nextZ=z+dz/steps;if(canStand({x:nextX,z},solids))x=nextX;if(canStand({x,z:nextZ},solids))z=nextZ;}
 return {x,z};
}
export function currentInterior(p: Point) {
 return BLOCKS.find(b=>{if(!b.interior)return false;const r=buildingRect(b);return p.x>r.minX+.35&&p.x<r.maxX-.35&&p.z>r.minZ+.35&&p.z<r.maxZ-.35;});
}
export function insideLobby(p: Point) { return currentInterior(p)?.interior==='exchange'; }
export function walkingHeight(p: Point) {return (Math.abs(p.x)>6.4&&Math.abs(p.z+35)>6.2)? .16:0;}

/** Place a visitor on the front sidewalk, never in the building or inside a parked car. */
export function buildingArrival(id:string) {
 const b=BLOCKS.find(block=>block.id===id);
 if(!b)return null;
 for(const dz of [0,1,-1,2,-2,3,-3]) {
  const p={x:b.side*8.5,z:b.z+dz};
  if(canStand(p)&&!currentInterior(p))return {...p,yaw:b.side*-Math.PI/2};
 }
 return null;
}
