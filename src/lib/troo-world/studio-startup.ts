type Placement={glbUrl:string;position:readonly number[];scale:number};
// Conservative local-space envelopes measured from the existing GLB accessor bounds.
// Only these known, versioned assets may use a temporary collision envelope.
const ENVELOPES:Record<string,readonly [readonly number[],readonly number[]]>={
 '/models/world-assets/SMART_TRUST_HQ_V5.glb':[[-21.5,0,-18.5],[21.5,52.5,20.5]],
 '/models/world-assets/TROO_ID_STUDIO_V1.glb':[[-15,-.481,-10.9],[15,8.9351,10.95]],
 '/models/world-assets/TROO_AI_STUDIOS_V7.glb':[[-32,-.7,-39.776],[32,49.683,21.5]],
};
export function deferredEnvelope(placement:Placement){
 const box=ENVELOPES[placement.glbUrl];if(!box||!Number.isFinite(placement.scale)||placement.scale<=0)return null;
 const [a,b]=box,radius=Math.hypot(Math.max(Math.abs(a[0]),Math.abs(b[0])),Math.max(Math.abs(a[2]),Math.abs(b[2])))*placement.scale;
 // Keep both the central intersection and the real southern walking arrival / initial orbit clear.
 if([[0,0],[0,108],[0,72]].some(([x,z])=>Math.hypot(placement.position[0]-x,placement.position[2]-z)<radius+12))return null;
 return {center:a.map((v,i)=>(v+b[i])/2) as [number,number,number],size:a.map((v,i)=>b[i]-v) as [number,number,number]};
}
