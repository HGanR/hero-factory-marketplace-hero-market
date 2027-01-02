import { AnimationClip, InterpolateDiscrete, InterpolateLinear, PropertyBinding } from "three";
import { inspectCharacterGlb, MAX_CHARACTER_BYTES } from "./character-glb";

type Node = { name?: string };
type Track = { node: string; path: "translation"|"rotation"|"scale"; times: Float32Array; values: Float32Array; interpolation: "LINEAR"|"STEP" };
type Motion = { name: string; tracks: Track[] };
type Doc = {
 nodes?: Node[]; skins?: {joints: number[]}[]; buffers: {byteLength:number}[];
 bufferViews?: {buffer:number; byteOffset?:number; byteLength:number;byteStride?:number}[];
 accessors?: {bufferView:number; byteOffset?:number; componentType:number; count:number; type:string; sparse?:unknown; normalized?:boolean; min?:number[];max?:number[]}[];
 animations?: {name?:string;channels:{sampler:number;target:{node:number;path:string}}[];samplers:{input:number;output:number;interpolation?:string}[]}[];
};
function unpack(bytes:ArrayBuffer){
 inspectCharacterGlb(bytes);
 const view=new DataView(bytes), length=view.getUint32(12,true), end=20+length;
 const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,length))) as Doc;
 if(doc.buffers?.length!==1||end+8>bytes.byteLength||view.getUint32(end+4,true)!==0x004e4942||end+8+view.getUint32(end,true)!==bytes.byteLength)throw Error("Animation saving requires one embedded GLB buffer.");
 const bin=new Uint8Array(bytes,end+8,view.getUint32(end,true));
 if(!Number.isSafeInteger(doc.buffers[0].byteLength)||doc.buffers[0].byteLength<0||doc.buffers[0].byteLength>bin.length)throw Error("Invalid embedded buffer.");
 return {doc,bin};
}
export function motionFromClip(clip:AnimationClip):Motion {
 const tracks=clip.tracks.map(track=>{
  const parsed=PropertyBinding.parseTrackName(track.name);
  const path=({position:"translation",quaternion:"rotation",scale:"scale"} as const)[parsed.propertyName as "position"|"quaternion"|"scale"];
  if(!path||!parsed.nodeName||parsed.objectName||parsed.objectIndex||parsed.propertyIndex!==undefined)throw Error("Only named skeletal transform tracks can be saved.");
  const kind=track.getInterpolation();
  if(kind!==InterpolateLinear&&kind!==InterpolateDiscrete)throw Error("Only linear and step animations can be saved.");
  return {node:parsed.nodeName,path,times:new Float32Array(track.times),values:new Float32Array(track.values),interpolation:kind===InterpolateDiscrete?"STEP" as const:"LINEAR" as const};
 });
 return {name:clip.name,tracks};
}
/** Read only supported motion data from a standalone GLB, without decoding its textures or meshes. */
export function motionsFromGlb(bytes:ArrayBuffer):Motion[]{
 const {doc,bin}=unpack(bytes);
 const read=(index:number,width:number)=>{
  const a=doc.accessors?.[index],view=a&&doc.bufferViews?.[a.bufferView],type=width===1?"SCALAR":width===3?"VEC3":"VEC4";
  if(!a||!view||a.componentType!==5126||a.type!==type||a.sparse||a.normalized||view.buffer!==0||!Number.isSafeInteger(a.count)||a.count<1||a.count*width*4>MAX_CHARACTER_BYTES)throw Error("Unsupported animation accessor.");
  const start=(view.byteOffset??0)+(a.byteOffset??0),stride=view.byteStride??width*4,last=start+(a.count-1)*stride+width*4;
  if(![start,stride,last,view.byteLength].every(Number.isSafeInteger)||start<0||stride<width*4||last>(view.byteOffset??0)+view.byteLength||last>bin.length)throw Error("Invalid animation storage bounds.");
  const values=new Float32Array(a.count*width),data=new DataView(bin.buffer,bin.byteOffset,bin.byteLength);
  for(let i=0;i<a.count;i++)for(let j=0;j<width;j++)values[i*width+j]=data.getFloat32(start+i*stride+j*4,true);
  return values;
 };
 const joints=new Set((doc.skins??[]).flatMap(s=>s.joints));
 return (doc.animations??[]).map(animation=>({name:animation.name??"",tracks:animation.channels.map(channel=>{
  const {node,path}=channel.target,sampler=animation.samplers[channel.sampler],name=doc.nodes?.[node]?.name,interpolation=sampler?.interpolation??"LINEAR";
  if(!name||!joints.has(node)||!sampler||!["translation","rotation","scale"].includes(path)||!["LINEAR","STEP"].includes(interpolation))throw Error("Unsupported donor animation channel.");
  return {node:PropertyBinding.sanitizeNodeName(name),path:path as Track["path"],times:read(sampler.input,1),values:read(sampler.output,path==="rotation"?4:3),interpolation:interpolation as Track["interpolation"]};
 })}));
}
/** Append animation data without re-exporting or replacing the character's original geometry, skin or textures. */
export function appendCharacterMotions(bytes:ArrayBuffer,motions:readonly Motion[]):ArrayBuffer{
 if(!motions.length)throw Error("No animation clips selected.");
 const {doc,bin}=unpack(bytes);
 const joints=new Set((doc.skins??[]).flatMap(s=>s.joints));
 const names=new Map<string,number[]>();
 for(const [index,node] of (doc.nodes??[]).entries()){
  if(!node.name)continue;
  const name=PropertyBinding.sanitizeNodeName(node.name);
  names.set(name,[...(names.get(name)??[]),index]);
 }
 const views=doc.bufferViews??=[],accessors=doc.accessors??=[],animations=doc.animations??=[];
 doc.bufferViews=views;doc.accessors=accessors;doc.animations=animations;
 const used=new Set(animations.map(a=>a.name));
 const parts:Uint8Array[]=[bin];let offset=bin.byteLength;
 function accessor(values:Float32Array,width:number,times=false){
  const size=values.byteLength;
  if(offset+size>MAX_CHARACTER_BYTES)throw Error("Character exceeds 50 MB storage limit.");
  const data=new Uint8Array(size),v=new DataView(data.buffer);
  for(let i=0;i<values.length;i++)v.setFloat32(i*4,values[i],true);
  const bufferView=views.length;views.push({buffer:0,byteOffset:offset,byteLength:size});
  const index=accessors.length;accessors.push({bufferView,componentType:5126,count:values.length/width,type:width===1?"SCALAR":width===3?"VEC3":"VEC4",...(times?{min:[values[0]],max:[values[values.length-1]]}:{})});
  parts.push(data);offset+=size;return index;
 }
 for(const motion of motions){
  const name=motion.name.trim();
  if(!name||name.length>160||used.has(name))throw Error("Choose a unique animation name (up to 160 characters).");
  if(!motion.tracks.length)throw Error("Animation has no tracks.");
  const channels:NonNullable<Doc["animations"]>[number]["channels"]=[],samplers:NonNullable<Doc["animations"]>[number]["samplers"]=[],seen=new Set<string>();
  for(const t of motion.tracks){
   const matches=names.get(t.node)??[],node=matches[0],width=t.path==="rotation"?4:3;
   if(matches.length!==1||!joints.has(node))throw Error("Animation bone does not uniquely match this character: "+t.node);
   const key=node+":"+t.path;
   if(seen.has(key)||!["translation","rotation","scale"].includes(t.path)||!["LINEAR","STEP"].includes(t.interpolation)||!t.times.length||t.values.length!==t.times.length*width||!t.values.every(Number.isFinite)||!t.times.every((n,i)=>Number.isFinite(n)&&n>=0&&(i===0||n>t.times[i-1])))throw Error("Invalid or unsupported animation track.");
   seen.add(key);
   if(t.path==="rotation")for(let i=0;i<t.values.length;i+=4)if(Math.abs(Math.hypot(...t.values.subarray(i,i+4))-1)>.01)throw Error("Invalid rotation keyframe.");
   const input=accessor(t.times,1,true),output=accessor(t.values,width);
   channels.push({sampler:samplers.length,target:{node,path:t.path}});samplers.push({input,output,interpolation:t.interpolation});
  }
  animations.push({name,channels,samplers});used.add(name);
 }
 doc.buffers[0].byteLength=offset;
 const json=new TextEncoder().encode(JSON.stringify(doc)),padded=(json.length+3)&~3,total=28+padded+offset;
 if(total>MAX_CHARACTER_BYTES||padded>8*1024*1024)throw Error("Character exceeds storage limit.");
 const out=new ArrayBuffer(total),v=new DataView(out),u=new Uint8Array(out);
 v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,total,true);v.setUint32(12,padded,true);v.setUint32(16,0x4e4f534a,true);
 u.fill(32,20,20+padded);u.set(json,20);v.setUint32(20+padded,offset,true);v.setUint32(24+padded,0x004e4942,true);
 let cursor=28+padded;for(const part of parts){u.set(part,cursor);cursor+=part.length;}
 inspectCharacterGlb(out);return out;
}
