import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {AIRPORT_HELIPAD,EXPANSION_ROADS,PARCELS,POPULATED_ASSETS,POPULATED_BUDGET,inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
import {placementMatrix,type DistrictMaps} from './district-scene';
import {findPlacement,placementRect,ROAD_RECTS,ROAD_SPECS,type VerseLayout} from '../../../lib/troo-world/verse-layout';
import {buildingWalkway} from '../../../lib/troo-world/verse-navigation';
export type PreviewSession={dispose:()=>void;updateView:(x:number,z:number,overview:boolean)=>void};
const check=(signal:AbortSignal)=>{if(signal.aborted)throw Error('Review cancelled.');};
async function readAsset(url:string,signal:AbortSignal,budget:number){
 const response=await fetch(url,{signal,redirect:'error'});
 if(!response.ok||!response.body)throw Error('Original model unavailable: '+url.split('/').pop());
 if(Number(response.headers.get('content-length'))>budget)throw Error('City model exceeds the download budget.');
 const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>budget){await reader.cancel();throw Error('City model exceeds the download budget.');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const buffer=new Uint8Array(size);let at=0;for(const chunk of chunks){buffer.set(chunk,at);at+=chunk.byteLength;}
 return buffer.buffer;
}
function resources(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:[o.material])){materials.add(m);for(const v of Object.values(m))if(v instanceof THREE.Texture)textures.add(v);}}});
 return {textures,dispose(){for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures){t.dispose();const image=t.image;if(image&&typeof image.close==='function')image.close();}}};
}
function addExpansionTerrain(group:THREE.Group,maps:DistrictMaps,layout:VerseLayout){
 type Surface={x:number;z:number;w:number;d:number;y:number};
 const batches=new Map<string,Surface[]>();
 function plane(x:number,z:number,w:number,d:number,y:number,color:string){const entries=batches.get(color)??[];entries.push({x,z,w,d,y});batches.set(color,entries);}
 plane(0,3,416,450,-.13,'#56625a');
 // Lots must never be rendered above the shared road surface.
 for(const lot of PARCELS)plane(lot.x,lot.z,lot.w-2,lot.d-2,-.075,lot.kind==='member'?'#9c865b':lot.kind==='landmark'?'#687a81':'#a4aaa0');
 for(const r of ROAD_SPECS)plane(r.x,r.z,r.w+4,r.d+4,-.035,'paving');
 for(const p of layout.placements.filter(p=>p.enabled)){const path=buildingWalkway(p.id,layout);if(path)plane(path.x,path.z,path.w,path.d,-.018,'paving');}
 // Tessellate the union rather than drawing overlapping layered asphalt surfaces.
 // Every rendered road cell maps exactly to the footprint checked by the driving engine.
 const xs=[...new Set(ROAD_RECTS.flatMap(r=>[r.minX,r.maxX]))].sort((a,b)=>a-b),zs=[...new Set(ROAD_RECTS.flatMap(r=>[r.minZ,r.maxZ]))].sort((a,b)=>a-b);
 for(let i=1;i<xs.length;i++)for(let j=1;j<zs.length;j++){
  const x=(xs[i-1]+xs[i])/2,z=(zs[j-1]+zs[j])/2;
  if(ROAD_RECTS.some(r=>x>r.minX&&x<r.maxX&&z>r.minZ&&z<r.maxZ))plane(x,z,xs[i]-xs[i-1],zs[j]-zs[j-1],.005,'asphalt');
 }
 for(const r of EXPANSION_ROADS){
  const horizontal=r.w>r.d,length=horizontal?r.w:r.d;
  for(let a=-length/2+5;a<length/2-3;a+=6){
   const x=r.x+(horizontal?a:0),z=r.z+(horizontal?0:a);
   if(ROAD_SPECS.some(other=>other!==r&&(other.w>other.d)!==horizontal&&Math.abs(x-other.x)<other.w/2+2&&Math.abs(z-other.z)<other.d/2+2))continue;
   for(const offset of [-.105,.105])plane(x+(horizontal?0:offset),z+(horizontal?offset:0),horizontal?3.1:.09,horizontal?.09:3.1,.019,'#d9b556');
  }
 }
 // Airport apron, physical helipad marking and pedestrian connection to the east avenue.
 const pad=AIRPORT_HELIPAD;
 plane(184.5,pad.z,20,3.6,-.014,'paving');
 plane(pad.x,pad.z,20,20,.005,'#333e45');
 for(const dx of [-8.8,8.8])plane(pad.x+dx,pad.z,.22,17.8,.019,'#efdfbc');
 for(const dz of [-8.8,8.8])plane(pad.x,pad.z+dz,17.8,.22,.019,'#efdfbc');
 for(const dx of [-2.25,2.25])plane(pad.x+dx,pad.z,.65,6,.019,'#ffffff');
 plane(pad.x,pad.z,4.5,.65,.019,'#ffffff');
 // Same texture, tint and physical repeat size as the Meridian materials; world-space UVs
 // maintain consistent paving at the joins and a single draw call per material.
 for(const [key,entries] of batches){
  const asphalt=key==='asphalt',paving=key==='paving',period=asphalt?2.5:1.65;
  const g=new THREE.BufferGeometry(),pos:number[]=[],uv:number[]=[],index:number[]=[];
  for(const r of entries){
   const at=pos.length/3;
   for(const [x,z] of [[r.x-r.w/2,r.z-r.d/2],[r.x+r.w/2,r.z-r.d/2],[r.x+r.w/2,r.z+r.d/2],[r.x-r.w/2,r.z+r.d/2]]){
    pos.push(x,r.y,z);uv.push(x/period,-z/period);
   }
   index.push(at,at+2,at+1,at,at+3,at+2);
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();g.computeBoundingSphere();
  const m=new THREE.MeshStandardMaterial({color:asphalt?'#e9e7e2':paving?'#fff7ec':key,roughness:asphalt?.94:.92,map:asphalt?maps.asphalt:paving?maps.paving:null});
  const mesh=new THREE.Mesh(g,m);mesh.name=asphalt?'Unified Meridian asphalt':paving?'Unified Meridian paving':'City surface';group.add(mesh);
 }
}
/** Load the complete prepared expansion into the same scene BEFORE rendering.
 * Never start a second renderer or silently fall back to an empty district. */
export async function attachPopulatedExpansion(scene:THREE.Scene,signal:AbortSignal,report:(message:string)=>void,maps:DistrictMaps,layout:VerseLayout):Promise<PreviewSession>{
 const group=new THREE.Group();group.name='TROO-VERSE original asset expansion';
 const models:{model:THREE.Object3D;bounds:ReturnType<typeof placementRect>}[]=[];
 let disposed=false,bytes=0,triangles=0,draws=0,pixels=0;
 const dispose=()=>{if(disposed)return;disposed=true;group.removeFromParent();resources(group).dispose();group.clear();};
 const loader=new GLTFLoader();
 const enabled=POPULATED_ASSETS.filter(a=>findPlacement(layout,a.id).enabled);
 try{
  for(const [i,asset] of enabled.entries()){
   check(signal);const parcel=PARCELS.find(p=>p.id===asset.id)!;report('Loading '+(i+1)+'/'+enabled.length+' · '+parcel.name);
   const data=await readAsset(asset.url,signal,Math.min(POPULATED_BUDGET.perFileBytes,POPULATED_BUDGET.bytes-bytes));check(signal);
   const info=inspectExpansionGlb(data);bytes+=data.byteLength;triangles+=info.triangles;draws+=info.draws;
   if(bytes>POPULATED_BUDGET.bytes||triangles>POPULATED_BUDGET.triangles||draws>POPULATED_BUDGET.draws)throw Error('Expansion exceeds geometry budget.');
   const gltf=await loader.parseAsync(data,'');const model=gltf.scene;group.add(model);check(signal);
   for(const t of resources(model).textures){const img=t.image,w=img?.width,h=img?.height;if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w>512||h>512)throw Error('Expansion texture exceeds dimensions.');pixels+=w*h;}
   if(pixels>POPULATED_BUDGET.imagePixels)throw Error('Expansion exceeds texture budget.');
   if(gltf.animations.length)throw Error('Expansion must use static overview models.');
   model.traverse(o=>{if(o instanceof THREE.Light||o instanceof THREE.Camera)throw Error('Unexpected expansion scene object.');});
   const box=new THREE.Box3().setFromObject(model);
   if(box.isEmpty()||![box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z].every(Number.isFinite)||box.min.x<parcel.x-parcel.w/2-1||box.max.x>parcel.x+parcel.w/2+1||box.min.z<parcel.z-parcel.d/2-1||box.max.z>parcel.z+parcel.d/2+1)throw Error('Original model outside its parcel: '+parcel.name);
   const placement=findPlacement(layout,asset.id);model.applyMatrix4(placementMatrix(placement));models.push({model,bounds:placementRect(placement)});
  }
  check(signal);addExpansionTerrain(group,maps,layout);scene.add(group);
  const sky=scene.getObjectByName('Atmospheric sky');if(sky)sky.scale.setScalar(4);
  const overviewFog=new THREE.Fog('#dfcbb0',260,700),streetFog=new THREE.Fog('#dfcbb0',118,180);scene.fog=overviewFog;
  report(enabled.length+' original model placements loaded together.');
  return {dispose,updateView(x,z,overview){for(const {model,bounds} of models){const dx=Math.max(0,bounds.minX-x,x-bounds.maxX),dz=Math.max(0,bounds.minZ-z,z-bounds.maxZ);model.visible=overview||Math.hypot(dx,dz)<180;}scene.fog=overview?overviewFog:streetFog;}};
 }catch(e){dispose();throw e;}
}
