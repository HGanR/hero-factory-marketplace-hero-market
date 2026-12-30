import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {buildDistrict,loadDistrictMaps,type DistrictMaps} from './district-scene';
import {EXPANSION_ROADS,PARCELS,MODEL_LIMIT_BYTES,MODEL_MAX_IMAGE_PIXELS,inspectExpansionGlb,type Parcel} from '../../../lib/troo-world/verse-expansion';
export type PreviewSession={dispose:()=>void};
async function readAsset(url:string,signal:AbortSignal){
 const response=await fetch(url,{signal,redirect:'error'});
 if(!response.ok||!response.body)throw Error('Original model is unavailable on this deployment.');
 if(Number(response.headers.get('content-length'))>MODEL_LIMIT_BYTES)throw Error('Model exceeds the review download budget.');
 const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MODEL_LIMIT_BYTES){await reader.cancel();throw Error('Model exceeds the review download budget.');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const buffer=new Uint8Array(size);let at=0;for(const chunk of chunks){buffer.set(chunk,at);at+=chunk.byteLength;}
 inspectExpansionGlb(buffer.buffer);return buffer.buffer;
}
function resources(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:[o.material])){materials.add(m);for(const v of Object.values(m))if(v instanceof THREE.Texture)textures.add(v);}}});
 return {geometries,materials,textures,dispose(){for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures){t.dispose();const image=t.image;if(image&&typeof image.close==='function')image.close();}}};
}
export async function openExpansion(host:HTMLDivElement,p:Parcel,names:Readonly<Record<string,string>>,signal:AbortSignal,report:(message:string)=>void):Promise<PreviewSession>{
 if(!p.model||!PARCELS.some(v=>v===p))throw Error('Select an approved original model.');
 const scene=new THREE.Scene();const extras=new THREE.Group();let world:ReturnType<typeof buildDistrict>|undefined,maps:DistrictMaps|undefined,model:THREE.Object3D|undefined,modelResources:ReturnType<typeof resources>|undefined,renderer:THREE.WebGLRenderer|undefined,controls:OrbitControls|undefined,observer:ResizeObserver|undefined,disposed=false;
 const dispose=()=>{if(disposed)return;disposed=true;observer?.disconnect();controls?.dispose();renderer?.domElement.removeEventListener('webglcontextlost',lost);renderer?.dispose();renderer?.domElement.remove();modelResources?.dispose();resources(extras).dispose();world?.dispose();if(maps)Object.values(maps).forEach(t=>t.dispose());};
 function lost(e:Event){e.preventDefault();dispose();report('Graphics context lost. Use the map; do not restart WebGL on this device.');}
 const check=()=>{if(signal.aborted)throw Error('Review cancelled.');};
 try{
  const bytes=await readAsset(p.model,signal);check();
  const gltf=await new GLTFLoader().parseAsync(bytes,'');model=gltf.scene;modelResources=resources(model);check();
  let pixels=0;for(const t of modelResources.textures){const img=t.image;const w=img?.width,h=img?.height;if(!Number.isFinite(w)||!Number.isFinite(h)||w>2048||h>2048||w<1||h<1)throw Error('Model textures need a smaller preview export.');pixels+=w*h;}
  if(pixels>MODEL_MAX_IMAGE_PIXELS)throw Error('Model textures exceed the preview budget.');
  const lights:THREE.Object3D[]=[];model.traverse(o=>{if(o instanceof THREE.Light||o instanceof THREE.Camera||/^(COL_|COLLISION$|SLOT_.*_placeholder$|AUDIO_|TRIGGER_|INTERACT_|SPAWN_)/.test(o.name))lights.push(o);});
  for(const o of lights)o.removeFromParent();
  model.rotation.y=p.yaw??0;model.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
  if(![size.x,size.y,size.z].every(v=>Number.isFinite(v)&&v>0))throw Error('Model bounds could not be measured.');
  const scale=Math.min(p.scale??1,(p.w-6)/size.x,(p.d-6)/size.z,70/size.y);
  model.scale.setScalar(scale);model.position.set(p.x-center.x*scale,.05-box.min.y*scale,p.z-center.z*scale);
  maps=await loadDistrictMaps();check();
  world=buildDistrict(scene,maps,names,false);maps=undefined;
  const sky=scene.getObjectByName('Atmospheric sky');if(sky)sky.scale.setScalar(4);
  scene.fog=new THREE.Fog('#dfcbb0',260,620);
  const mat=(color:string)=>new THREE.MeshStandardMaterial({color,roughness:.92});
  const ground=mat('#56625a'),road=mat('#333c43'),paving=mat('#a4aaa0'),reserved=mat('#687a81'),member=mat('#9c865b'),selected=mat('#70b19f'),paint=mat('#dfbf78');
  function plane(x:number,z:number,w:number,d:number,y:number,m:THREE.Material){const mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,d),m);mesh.rotation.x=-Math.PI/2;mesh.position.set(x,y,z);extras.add(mesh);}
  plane(0,3,416,450,-.4,ground);
  for(const [i,r] of EXPANSION_ROADS.entries()){const level=-.04+i*.0007;plane(r.x,r.z,r.w,r.d,level,road);const horizontal=r.w>r.d;const length=horizontal?r.w:r.d;for(let a=-length/2+5;a<length/2-3;a+=12)plane(r.x+(horizontal?a:0),r.z+(horizontal?0:a),horizontal?4:.15,horizontal?.15:4,level+.012,paint);}
  for(const lot of PARCELS)plane(lot.x,lot.z,lot.w-2,lot.d-2,0,lot.id===p.id?selected:lot.kind==='member'?member:lot.kind==='landmark'?reserved:paving);
  scene.add(extras,model);
  renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true,preserveDrawingBuffer:false,stencil:false});
  renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.shadowMap.enabled=false;
  const camera=new THREE.PerspectiveCamera(50,1,1,900);
  camera.position.set(p.x+Math.max(42,p.w*.44),Math.max(38,p.w*.34),p.z+Math.max(52,p.d*.8));
  controls=new OrbitControls(camera,renderer.domElement);controls.target.set(p.x,Math.min(size.y*scale*.25,12),p.z);controls.enableDamping=false;controls.maxPolarAngle=Math.PI/2-.08;controls.minDistance=12;controls.maxDistance=560;
  const render=()=>{if(!disposed&&!signal.aborted)renderer!.render(scene,camera);};
  controls.addEventListener('change',render);controls.update();
  renderer.domElement.style.cssText='display:block;width:100%;height:100%;touch-action:none';host.appendChild(renderer.domElement);renderer.domElement.addEventListener('webglcontextlost',lost);
  const resize=()=>{if(disposed)return;const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),factor=Math.min(1,1280/w,720/h);renderer!.setSize(Math.round(w*factor),Math.round(h*factor),false);camera.aspect=w/h;camera.updateProjectionMatrix();render();};
  observer=new ResizeObserver(resize);observer.observe(host);resize();
  report(p.name+' · original model, uniformly scaled to the review parcel. Other lots are not loaded.');return {dispose};
 }catch(e){dispose();throw e;}
}
