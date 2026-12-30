import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {EXPANSION_ROADS,PARCELS,POPULATED_ASSETS,POPULATED_BUDGET,inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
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
function addExpansionTerrain(group:THREE.Group){
 const batches=new Map<string,{x:number;z:number;w:number;d:number;y:number}[]>();
 function plane(x:number,z:number,w:number,d:number,y:number,color:string){const entries=batches.get(color)??[];entries.push({x,z,w,d,y});batches.set(color,entries);}
 plane(0,3,416,450,-.13,'#56625a');
 // Paved pedestrian shoulders sit below asphalt, so intersections never get paved over.
 for(const r of EXPANSION_ROADS)plane(r.x,r.z,r.w+4,r.d+4,-.085,'#a9a69b');
 for(const [i,r] of EXPANSION_ROADS.entries()){
  const level=-.04+i*.0007;plane(r.x,r.z,r.w,r.d,level,'#333c43');
  const horizontal=r.w>r.d,length=horizontal?r.w:r.d;
  for(let a=-length/2+5;a<length/2-3;a+=12){
   const x=r.x+(horizontal?a:0),z=r.z+(horizontal?0:a);
   if(EXPANSION_ROADS.some(other=>other!==r&&(other.w>other.d)!==horizontal&&Math.abs(x-other.x)<other.w/2+2&&Math.abs(z-other.z)<other.d/2+2))continue;
   plane(x,z,horizontal?4:.15,horizontal?.15:4,level+.012,'#dfbf78');
  }
 }
 for(const lot of PARCELS)plane(lot.x,lot.z,lot.w-2,lot.d-2,0,lot.kind==='member'?'#9c865b':lot.kind==='landmark'?'#687a81':'#a4aaa0');
 for(const [color,entries] of batches){
  const g=new THREE.PlaneGeometry(1,1),m=new THREE.MeshStandardMaterial({color,roughness:.92}),mesh=new THREE.InstancedMesh(g,m,entries.length);
  const transform=new THREE.Object3D();transform.rotation.x=-Math.PI/2;
  entries.forEach((r,i)=>{transform.position.set(r.x,r.y,r.z);transform.scale.set(r.w,r.d,1);transform.updateMatrix();mesh.setMatrixAt(i,transform.matrix);});mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();group.add(mesh);
 }
}
/** Load the complete prepared expansion into the same scene BEFORE rendering.
 * Never start a second renderer or silently fall back to an empty district. */
export async function attachPopulatedExpansion(scene:THREE.Scene,signal:AbortSignal,report:(message:string)=>void):Promise<PreviewSession>{
 const group=new THREE.Group();group.name='TROO-VERSE original asset expansion';
 const models:{model:THREE.Object3D;parcel:(typeof PARCELS)[number]}[]=[];
 let disposed=false,bytes=0,triangles=0,draws=0,pixels=0;
 const dispose=()=>{if(disposed)return;disposed=true;group.removeFromParent();resources(group).dispose();group.clear();};
 const loader=new GLTFLoader();
 try{
  for(const [i,asset] of POPULATED_ASSETS.entries()){
   check(signal);const parcel=PARCELS.find(p=>p.id===asset.id)!;report('Loading '+(i+1)+'/'+POPULATED_ASSETS.length+' · '+parcel.name);
   const data=await readAsset(asset.url,signal,Math.min(POPULATED_BUDGET.perFileBytes,POPULATED_BUDGET.bytes-bytes));check(signal);
   const info=inspectExpansionGlb(data);bytes+=data.byteLength;triangles+=info.triangles;draws+=info.draws;
   if(bytes>POPULATED_BUDGET.bytes||triangles>POPULATED_BUDGET.triangles||draws>POPULATED_BUDGET.draws)throw Error('Expansion exceeds geometry budget.');
   const gltf=await loader.parseAsync(data,'');const model=gltf.scene;group.add(model);models.push({model,parcel});check(signal);
   for(const t of resources(model).textures){const img=t.image,w=img?.width,h=img?.height;if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w>512||h>512)throw Error('Expansion texture exceeds dimensions.');pixels+=w*h;}
   if(pixels>POPULATED_BUDGET.imagePixels)throw Error('Expansion exceeds texture budget.');
   if(gltf.animations.length)throw Error('Expansion must use static overview models.');
   model.traverse(o=>{if(o instanceof THREE.Light||o instanceof THREE.Camera)throw Error('Unexpected expansion scene object.');});
   const box=new THREE.Box3().setFromObject(model);
   if(box.isEmpty()||![box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z].every(Number.isFinite)||box.min.x<parcel.x-parcel.w/2-1||box.max.x>parcel.x+parcel.w/2+1||box.min.z<parcel.z-parcel.d/2-1||box.max.z>parcel.z+parcel.d/2+1)throw Error('Original model outside its parcel: '+parcel.name);
  }
  check(signal);addExpansionTerrain(group);scene.add(group);
  const sky=scene.getObjectByName('Atmospheric sky');if(sky)sky.scale.setScalar(4);
  const overviewFog=new THREE.Fog('#dfcbb0',260,700),streetFog=new THREE.Fog('#dfcbb0',118,180);scene.fog=overviewFog;
  report(POPULATED_ASSETS.length+' original model placements loaded together.');
  return {dispose,updateView(x,z,overview){for(const {model,parcel} of models){const dx=Math.max(0,Math.abs(x-parcel.x)-parcel.w/2),dz=Math.max(0,Math.abs(z-parcel.z)-parcel.d/2);model.visible=overview||Math.hypot(dx,dz)<180;}scene.fog=overview?overviewFog:streetFog;}};
 }catch(e){dispose();throw e;}
}
