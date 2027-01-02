import type {Point} from './district-layout';

type WalkRoute={
 points:Point[];
 distance:number;
};

type WalkNode={
 p:Point;
 cost:number;
 parent:WalkNode|null;
};

const distance=(a:Point,b:Point)=>
 Math.hypot(a.x-b.x,a.z-b.z);

export function planChauffeurPickupWalk(
 from:Point,
 to:Point,
 canWalk:(point:Point)=>boolean,
 limit=75
):WalkRoute|null{

 if(![from.x,from.z,to.x,to.z,limit]
    .every(Number.isFinite)||
    limit<=0||limit>100||
    distance(from,to)>limit||
    !canWalk(from)||!canWalk(to))
  return null;

 function clear(a:Point,b:Point){
  const count=Math.max(1,Math.ceil(distance(a,b)/.25));

  for(let i=0;i<=count;i++){
   const t=i/count;

   if(!canWalk({
    x:a.x+(b.x-a.x)*t,
    z:a.z+(b.z-a.z)*t
   }))return false;
  }

  return true;
 }

 if(clear(from,to))
  return {
   points:[{...from},{...to}],
   distance:distance(from,to)
  };

 const step=1.5;

 const start:WalkNode={
  p:{...from},cost:0,parent:null
 };

 const open:WalkNode[]=[start];
 const best=new Map<string,number>([['0,0',0]]);

 const key=(p:Point)=>
  Math.round((p.x-from.x)/step)+','+
  Math.round((p.z-from.z)/step);

 function finish(node:WalkNode):WalkRoute{
  const points:Point[]=[{...to}];

  let current:WalkNode|null=node;

  while(current){
   points.push({...current.p});
   current=current.parent;
  }

  points.reverse();

  const simplified:Point[]=[points[0]];
  let i=0;

  while(i<points.length-1){
   let next=points.length-1;

   while(next>i+1&&!clear(points[i],points[next]))
    next--;

   simplified.push(points[next]);
   i=next;
  }

  let total=0;

  for(let j=1;j<simplified.length;j++)
   total+=distance(simplified[j-1],simplified[j]);

  return {points:simplified,distance:total};
 }

 let expanded=0;

 while(open.length&&expanded<1200){
  open.sort((a,b)=>
   (a.cost+distance(a.p,to))-
   (b.cost+distance(b.p,to))
  );

  const node=open.shift()!;

  if(node.cost>(best.get(key(node.p))??Infinity)+1e-8)
   continue;

  expanded++;

  const remaining=distance(node.p,to);

  if(remaining<=8&&
     node.cost+remaining<=limit&&
     clear(node.p,to))
   return finish(node);

  for(const ix of [-1,0,1]){
   for(const iz of [-1,0,1]){
    if(ix===0&&iz===0)continue;

    const p={
     x:node.p.x+ix*step,
     z:node.p.z+iz*step
    };

    const cost=node.cost+distance(node.p,p);

    if(cost+distance(p,to)>limit)continue;

    const k=key(p);

    if(cost>=(best.get(k)??Infinity))continue;
    if(!clear(node.p,p))continue;

    best.set(k,cost);

    open.push({
     p,cost,parent:node
    });
   }
  }
 }

 return null;
}
