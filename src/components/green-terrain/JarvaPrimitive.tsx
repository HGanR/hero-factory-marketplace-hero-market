"use client";
type Vec=[number,number,number];
const parts:{p:Vec;s:Vec}[]=[
{p:[0,1.55,0],s:[.105,.15,.105]},
{p:[0,1.37,0],s:[.055,.07,.055]},
{p:[0,1.12,0],s:[.19,.25,.105]},
{p:[0,.86,0],s:[.16,.13,.105]},
...[-1,1].flatMap((side):{p:Vec;s:Vec}[]=>[
{p:[side*.23,1.15,0],s:[.065,.19,.065]},
{p:[side*.26,.87,0],s:[.055,.15,.055]},
{p:[side*.26,.68,0],s:[.055,.085,.045]},
{p:[side*.09,.64,0],s:[.085,.25,.085]},
{p:[side*.09,.25,0],s:[.065,.21,.065]},
{p:[side*.09,.065,.045],s:[.075,.065,.13]}
])];
export default function JarvaPrimitive({position=[0,0,0],height=1.7,onInteract}:{position?:Vec;height?:number;onInteract?:()=>void}){
return <group position={position} scale={height/1.7} name="JARVA Base Character V1" onClick={e=>{if(onInteract){e.stopPropagation();onInteract()}}}>
{parts.map((part,i)=><mesh key={i} position={part.p} scale={part.s}><sphereGeometry args={[1,16,12]}/><meshStandardMaterial color="#82d9ef" metalness={.35} roughness={.45}/></mesh>)}
</group>;
}
