export type Station='keys'|'console'|'booth';
export type Near='reception'|Station|null;
export const STATIONS:{type:Exclude<Near,null>;x:number;y:number;z:number;radius:number}[]=[
 {type:'reception',x:-3.85,y:0,z:-3.25,radius:3},
 {type:'keys',x:4.8,y:4.2,z:4.7,radius:2.6},
 {type:'console',x:-5,y:4.2,z:3.3,radius:2.2},
 {type:'booth',x:-4.62,y:4.2,z:-5.08,radius:1.7},
];
export const names={reception:'Reception',keys:'Synth & percussion',console:'Production console',booth:'Vocal booth'};

/** Resolve a station using the visitor's local eye position. */
export function nearestStudioStation(
 x:number,y:number,z:number
):Near{
 if(![x,y,z].every(Number.isFinite))return null;
 const floor=y-1.7;
 let closest:Near=null,distance=Infinity;
 for(const p of STATIONS){
  const d=Math.hypot(x-p.x,z-p.z);
  if(Math.abs(floor-p.y)<.85&&d<p.radius&&d<distance){
   closest=p.type;
   distance=d;
  }
 }
 return closest;
}
