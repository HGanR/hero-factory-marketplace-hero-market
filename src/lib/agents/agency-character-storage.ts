import { inspectCharacterGlb } from "./character-glb";
export const characterEndpoint=(agentId:string)=>"/api/app/agents/"+encodeURIComponent(agentId)+"/character";
export async function characterScope(agentId:string,signal?:AbortSignal){
 const response=await fetch(characterEndpoint(agentId)+"-upload",{cache:"no-store",signal});
 if(!response.ok)return "";
 const data=await response.json();
 return typeof data.scope==="string"&&/^[a-f0-9]{64}$/.test(data.scope)?data.scope:"";
}
export async function saveAgencyCharacter(agentId:string,file:File,defaultClip:number|null,scope:string){
 if(!agentId||!/^[a-f0-9]{64}$/.test(scope))throw Error("Private character storage unavailable.");
 const info=inspectCharacterGlb(await file.arrayBuffer());
 if(defaultClip!==null&&(!Number.isInteger(defaultClip)||defaultClip<0||defaultClip>=info.animationNames.length))throw Error("Invalid default animation.");
 const {upload}=await import("@vercel/blob/client"),assetId=crypto.randomUUID(),endpoint=characterEndpoint(agentId);
 const {pathname}=await upload("agent-characters/"+scope+"/"+assetId+".glb",file,{access:"private",handleUploadUrl:endpoint+"-upload",contentType:"model/gltf-binary"});
 const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pathname,assetId,defaultClip})});
 if(!response.ok)throw Error("Character could not be saved.");
}
