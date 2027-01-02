import { inspectCharacterGlb } from "./character-glb";
export const TROO_STUDIO_CHARACTERS=[
 {name:"Camille", aliases:["camille"],description:"TROO Imperial chauffeur",base:"chauffeur/camille-chauffeur.glb",motions:[]},
 {name:"Ace",aliases:["ace"],description:"Sentinel driver and security escort",base:"security/ace-bodyguard.glb",motions:["security/ace-walking.glb","security/ace-running.glb"]},
 {name:"Brent",aliases:["brent","brett"],description:"Sentinel passenger and security escort",base:"security/brent-bodyguard.glb",motions:["security/brent-walking.glb","security/brent-running.glb"]},
 {name:"Carl",aliases:["carl"],description:"Second Sentinel driver and security escort",base:"security/carl-bodyguard.glb",motions:[]},
 {name:"Dom",aliases:["dom"],description:"Second Sentinel passenger and security escort",base:"security/dom-bodyguard.glb",motions:[]},
 {name:"TROO PD Officer",aliases:["troo pd officer","troo-pd-officer"],description:"TROO PD patrol officer",base:"troo-pd/officers/officer-001.glb",motions:["troo-pd/officers/officer-001-walk.glb","troo-pd/officers/officer-001-run.glb"]},
] as const;
export type TrooStudioCharacter=typeof TROO_STUDIO_CHARACTERS[number];
export function trooStudioCharacter(name:string){return TROO_STUDIO_CHARACTERS.find(c=>(c.aliases as readonly string[]).includes(name.trim().toLowerCase()));}
export async function loadTrooStudioCharacter(character:TrooStudioCharacter,signal?:AbortSignal){
 const fetchGlb=async(path:string)=>{const response=await fetch("/troo-verse/"+path,{signal});if(!response.ok)throw Error("TROO character asset unavailable.");const bytes=await response.arrayBuffer();inspectCharacterGlb(bytes);return bytes;};
 let bytes=await fetchGlb(character.base);
 if(character.motions.length){
  const {appendCharacterMotions,motionsFromGlb}=await import("./character-motion-glb");
  const clips=[];
  for(const path of character.motions){
   clips.push(...motionsFromGlb(await fetchGlb(path)));
  }
  bytes=appendCharacterMotions(bytes,clips);
 }
 return new File([bytes],character.name.replaceAll(" ","-")+".glb",{type:"model/gltf-binary"});
}
