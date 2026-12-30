/**
 * Structural intake check for a GLB's parsed glTF JSON. This is not an art-quality
 * approval, a loader, or proof that a license is valid. Never substitute primitives.
 */
const REQUIRED_CLIPS = ['idle','walk','run','turn','sit'] as const;
export type RigMotion = typeof REQUIRED_CLIPS[number];
export type RigClips = Record<RigMotion,string>;
export class AvatarRigError extends Error {}
type JsonObject = Record<string,unknown>;
const obj = (v: unknown): JsonObject => v && typeof v==='object' && !Array.isArray(v) ? v as JsonObject : {};
const arr = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const index = (v: unknown, n: number): v is number => typeof v==='number' && Number.isInteger(v) && v>=0 && v<n;
export function inspectAvatarRig(document: unknown, motions: RigClips) {
  const gltf=obj(document);
  if (obj(gltf.asset).version!=='2.0') throw new AvatarRigError('A glTF 2.0 asset is required.');
  const nodes=arr(gltf.nodes), meshes=arr(gltf.meshes), skins=arr(gltf.skins), accessors=arr(gltf.accessors);
  let joints: Set<number> | undefined;
  for (const value of nodes) {
    const node=obj(value);
    if(!index(node.skin,skins.length)||!index(node.mesh,meshes.length))continue;
    const boneList=arr(obj(skins[node.skin]).joints);
    if(boneList.length<18 || !boneList.every(j=>index(j,nodes.length)) || new Set(boneList).size!==boneList.length) continue;
    const weighted=arr(obj(meshes[node.mesh]).primitives).some(primitive=>{
      const a=obj(obj(primitive).attributes);
      return index(a.POSITION,accessors.length)&&index(a.NORMAL,accessors.length)&&index(a.JOINTS_0,accessors.length)&&index(a.WEIGHTS_0,accessors.length);
    });
    if(weighted){joints=new Set(boneList as number[]);break;}
  }
  if(!joints)throw new AvatarRigError('A weighted full-body skeletal mesh with at least 18 joints is required.');
  if(REQUIRED_CLIPS.some(role=>typeof motions[role]!=='string'||!motions[role].trim())||new Set(REQUIRED_CLIPS.map(role=>motions[role])).size!==REQUIRED_CLIPS.length)throw new AvatarRigError('Distinct idle, walk, run, turn and seated clips are required.');
  const animations=arr(gltf.animations);
  for(const role of REQUIRED_CLIPS){
    const matches=animations.filter(a=>obj(a).name===motions[role]);
    const animation=obj(matches[0]),samplers=arr(animation.samplers);
    if(matches.length!==1||!arr(animation.channels).some(value=>{
      const channel=obj(value),target=obj(channel.target);
      if(!index(channel.sampler,samplers.length)||!index(target.node,nodes.length)||!joints.has(target.node)||!['rotation','translation'].includes(String(target.path)))return false;
      const sampler=obj(samplers[channel.sampler]);
      return index(sampler.input,accessors.length)&&index(sampler.output,accessors.length);
    }))throw new AvatarRigError('Missing or unbound skeletal clip: '+role);
  }
  return { jointCount:joints.size, clips:{...motions}, requiresVisualApproval:true as const };
}
