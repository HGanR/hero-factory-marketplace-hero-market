/** Original, bounded Troo-Verse architectural study; independent of saved city layouts. */
export type Point = { x: number; z: number };
export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };
export const DISTRICT_LIMIT = { minX: -33, maxX: 33, minZ: -71, maxZ: 71 };
export const SPAWN = { x: 8.5, z: 46, yaw: 0.10 };
export const RADIUS = .34;
export const WALK_SPEED = 3.7;
export const LOBBY = { minX: 11, maxX: 30, minZ: -24, maxZ: -2, doorZ: -13, doorHalf: 1.80 };
export type Block = { side: -1 | 1; z: number; width: number; depth: number; floors: number; style: 'stone'|'glass'|'brick'; name: string; lobby?: boolean };
export const BLOCKS: readonly Block[] = [
 {side:1,z:49,width:22,depth:19,floors:4,style:'stone',name:'MERIDIAN'},
 {side:1,z:18,width:22,depth:19,floors:3,style:'glass',name:'TROO WORKS'},
 {side:1,z:-13,width:22,depth:19,floors:5,style:'glass',name:'TROO EXCHANGE',lobby:true},
 {side:1,z:-57,width:22,depth:19,floors:6,style:'stone',name:'THE ARCADIA'},
 {side:-1,z:49,width:22,depth:19,floors:3,style:'brick',name:'OAK & IVY'},
 {side:-1,z:18,width:22,depth:19,floors:5,style:'stone',name:'NORTHLINE'},
 {side:-1,z:-13,width:22,depth:19,floors:4,style:'brick',name:'THE ATELIER'},
 {side:-1,z:-57,width:22,depth:19,floors:7,style:'glass',name:'AURORA'}
];
export function buildingRect(b: Block): Rect { return { minX:b.side===1?11:-11-b.depth,maxX:b.side===1?11+b.depth:-11,minZ:b.z-b.width/2,maxZ:b.z+b.width/2}; }
export const LOBBY_DESK = {minX:24.5,maxX:27,minZ:-15.8,maxZ:-10.2};
export const TREE_POINTS: Point[] = [-64,-51,-20,-5,10,24,40,55,65].flatMap(z=>[-1,1].map(side=>({x:side*7.25,z})));
export const BENCH_POINTS: Point[] = [-54,13,57].flatMap(z=>[-1,1].map(side=>({x:side*9.5,z})));
export const PARKED_CARS: Point[] = [{x:4.45,z:30},{x:-4.45,z:22},{x:4.45,z:-51}];
export const SOLIDS: Rect[] = [
 ...BLOCKS.filter(b=>!b.lobby).map(buildingRect),
 // Actual walk-in lobby: only physical walls, lobby desk, and furniture block movement.
 {minX:11,maxX:11.3,minZ:-24,maxZ:LOBBY.doorZ-LOBBY.doorHalf},
 {minX:11,maxX:11.3,minZ:LOBBY.doorZ+LOBBY.doorHalf,maxZ:-2},
 {minX:11,maxX:30,minZ:-24,maxZ:-23.7}, {minX:11,maxX:30,minZ:-2.3,maxZ:-2},
 {minX:29.7,maxX:30,minZ:-24,maxZ:-2}, LOBBY_DESK,
 {minX:20.4,maxX:22.7,minZ:-22.6,maxZ:-20.8}, {minX:20.4,maxX:22.7,minZ:-5.2,maxZ:-3.4},
 ...TREE_POINTS.map(p=>({minX:p.x-.52,maxX:p.x+.52,minZ:p.z-.52,maxZ:p.z+.52})),
 ...BENCH_POINTS.map(p=>({minX:p.x-.44,maxX:p.x+.44,minZ:p.z-1.05,maxZ:p.z+1.05})),
 ...PARKED_CARS.map(p=>({minX:p.x-1,maxX:p.x+1,minZ:p.z-2.35,maxZ:p.z+2.35})),
];
export function canStand(p: Point, solids: readonly Rect[] = SOLIDS): boolean {
 if (!Number.isFinite(p.x)||!Number.isFinite(p.z)||p.x<DISTRICT_LIMIT.minX+RADIUS||p.x>DISTRICT_LIMIT.maxX-RADIUS||p.z<DISTRICT_LIMIT.minZ+RADIUS||p.z>DISTRICT_LIMIT.maxZ-RADIUS) return false;
 return !solids.some(r=> {const dx=p.x-Math.max(r.minX,Math.min(r.maxX,p.x));const dz=p.z-Math.max(r.minZ,Math.min(r.maxZ,p.z));return dx*dx+dz*dz<RADIUS*RADIUS;});
}
export function moveWalker(p: Point, dx: number, dz: number, solids: readonly Rect[] = SOLIDS): Point {
 if (!Number.isFinite(dx)||!Number.isFinite(dz)||!canStand(p,solids)) return p;
 // Small swept substeps prevent tunnelling; slide along walls, rather than sticking to corners.
 const distance=Math.hypot(dx,dz); if(distance>2)return p;
 const steps=Math.max(1,Math.ceil(distance/.12)); let x=p.x,z=p.z;
 for(let i=0;i<steps;i++) {const nextX=x+dx/steps,nextZ=z+dz/steps;if(canStand({x:nextX,z},solids))x=nextX;if(canStand({x,z:nextZ},solids))z=nextZ;}
 return {x,z};
}
export function insideLobby(p: Point) { return p.x>11.35&&p.x<29.65&&p.z>-23.65&&p.z<-2.35; }
export function walkingHeight(p: Point) {return (Math.abs(p.x)>6.4&&Math.abs(p.z+35)>6.2)? .16:0;}
