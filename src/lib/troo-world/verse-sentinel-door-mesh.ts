// The original Sentinel GLB has one connected, UV-textured body. Clip its two
// measured front-door outlines into separate panels without replacing textures
// or changing any other asset. Coordinates are in the original car-local metres.
export type DoorVertex={position:number[];normal:number[];uv:number[]};
export type DoorMeshPart={position:number[];normal:number[];uv:number[]};
type Plane=(v:DoorVertex)=>number;
const EPS=1e-7;
// Convex approximation to the baked seam. The side depth cut keeps the roof
// and central cabin shell in the stationary body.
const convex=[[-.13,.61],[1.02,.61],[1.14,1.46],[.43,1.995],[-.09,1.995]] as const;
export const SENTINEL_HINGE={x:.94,y:0,z:1.10} as const;
export const SENTINEL_REAR_HINGE={x:.94,y:0,z:-.13} as const;
const rearConvex=[[-1.48,.61],[-.13,.61],[-.09,1.995],[-1.12,1.93],[-1.48,1.46]] as const;
export const SENTINEL_DOOR_ANGLE=1.13;
const part=():DoorMeshPart=>({position:[],normal:[],uv:[]});
function interpolate(a:DoorVertex,b:DoorVertex,t:number):DoorVertex{
 const lerp=(x:number[],y:number[])=>x.map((v,i)=>v+(y[i]-v)*t);
 return {position:lerp(a.position,b.position),normal:lerp(a.normal,b.normal),uv:lerp(a.uv,b.uv)};
}
function split(polygon:DoorVertex[],plane:Plane):[DoorVertex[],DoorVertex[]]{
 const inside:DoorVertex[]=[],outside:DoorVertex[]=[];
 for(let i=0;i<polygon.length;i++){
  const a=polygon[i],b=polygon[(i+1)%polygon.length],da=plane(a),db=plane(b);
  const ia=da>=-EPS,ib=db>=-EPS;
  (ia?inside:outside).push(a);
  if(ia!==ib){
   const t=Math.min(1,Math.max(0,da/(da-db))),v=interpolate(a,b,t);
   inside.push(v);outside.push(v);
  }
 }
 return [inside,outside];
}
function planes(side:number,outline:readonly (readonly [number,number])[]=convex):Plane[]{
 const p:Plane[]=[v=>side*v.position[0]-.64];
 for(let i=0;i<outline.length;i++){
  const a=outline[i],b=outline[(i+1)%outline.length];
  // CCW outline in (z,y) coordinates.
  p.push(v=>(b[0]-a[0])*(v.position[1]-a[1])-(b[1]-a[1])*(v.position[2]-a[0]));
 }
 return p;
}
function isolate(polygon:DoorVertex[],sidePlanes:Plane[]):[DoorVertex[],DoorVertex[][]]{
 let inPoly=polygon;const remainder:DoorVertex[][]=[];
 for(const plane of sidePlanes){
  if(inPoly.length<3)break;
  const [yes,no]=split(inPoly,plane);
  if(no.length>=3)remainder.push(no);
  inPoly=yes;
 }
 return [inPoly,remainder];
}
function emit(out:DoorMeshPart,p:DoorVertex[]){
 for(let i=1;i+1<p.length;i++){
  const a=p[0],b=p[i],c=p[i+1];
  const u=b.position.map((v,j)=>v-a.position[j]),v=c.position.map((q,j)=>q-a.position[j]);
  if(Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])<1e-10)continue;
  for(const vertex of [a,b,c]){
   out.position.push(...vertex.position);out.normal.push(...vertex.normal);out.uv.push(...vertex.uv);
  }
 }
}
// Preserve complete side mirrors (the source has them as disconnected shells
// in the same primitive) instead of cutting a mirror with the inclined window.
function mirrorComponents(triangles:DoorVertex[][]){
 const parent=triangles.map((_,i)=>i);
 function find(i:number):number{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
 const seen=new Map<string,number>();
 for(let i=0;i<triangles.length;i++)for(const v of triangles[i]){
  const k=v.position.map(x=>Math.round(x*10000)).join(',');
  const old=seen.get(k);
  if(old===undefined)seen.set(k,i);else parent[find(i)]=find(old);
 }
 const bounds=new Map<number,{min:number[];max:number[]}>();
 triangles.forEach((tri,i)=>{
  const root=find(i),b=bounds.get(root)??{min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
  for(const v of tri)for(let j=0;j<3;j++){b.min[j]=Math.min(b.min[j],v.position[j]);b.max[j]=Math.max(b.max[j],v.position[j]);}
  bounds.set(root,b);
 });
 const mirrors=new Map<number,number>();
 for(const [root,b] of bounds){
  const side=b.min[0]>.88&&b.max[0]>1.15?1:b.max[0]<-.88&&b.min[0]<-1.15?-1:0;
  if(side&&b.min[1]>1.34&&b.max[1]<1.72&&b.min[2]>.74&&b.max[2]<1.09)mirrors.set(root,side);
 }
 return triangles.map((_,i)=>mirrors.get(find(i))??0);
}
export function splitSentinelBody(triangles:DoorVertex[][],includeRear=false){
 const body=part(),left=part(),right=part(),rear=part(),lp=planes(1),rp=planes(-1),rearPlanes=planes(-1,rearConvex);
 const mirrors=mirrorComponents(triangles);
 for(let i=0;i<triangles.length;i++){
  const triangle=triangles[i];
  if(mirrors[i]){emit(mirrors[i]>0?left:right,triangle);continue;}
  const [l,out]=isolate(triangle,lp);emit(left,l);
  for(const poly of out){
   const [r,remaining]=isolate(poly,rp);emit(right,r);
   for(const piece of remaining){
    if(!includeRear){emit(body,piece);continue;}
    const [rearPanel,rest]=isolate(piece,rearPlanes);emit(rear,rearPanel);
    for(const rem of rest)emit(body,rem);
   }
  }
 }
 return includeRear?{body,left,right,rear}:{body,left,right};
}
