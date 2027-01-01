import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
import {GARAGE_LOCAL_APRON,TROO_GARAGE_MODEL,TROO_GARAGE_SITE,garageSiteClear} from '../../../lib/troo-world/troo-garage-geometry';
import {STREET_SOLIDS,placementRect,type VerseLayout} from '../../../lib/troo-world/verse-layout';

export const canPlaceTrooGarage=(layout:VerseLayout)=>garageSiteClear([
 ...STREET_SOLIDS,...layout.placements.filter(p=>p.enabled).map(placementRect)
]);
function release(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of(Array.isArray(o.material)?o.material:[o.material])){materials.add(m);for(const t of Object.values(m))if(t instanceof THREE.Texture)textures.add(t);}}});
 root.removeFromParent();for(const t of textures)t.dispose();for(const m of materials)m.dispose();for(const g of geometries)g.dispose();root.clear();
}
export type GarageScene={dispose:()=>void};
/** Optional independent asset: failing load must never break the existing city and patrol. */
export async function attachTrooGarage(scene:THREE.Scene,layout:VerseLayout,signal:AbortSignal):Promise<GarageScene|null>{
 if(!canPlaceTrooGarage(layout)||signal.aborted)return null;
 const response=await fetch(TROO_GARAGE_MODEL,{signal,redirect:'error'});if(!response.ok||!response.body)throw Error('Garage asset unavailable.');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>9*1024*1024){await reader.cancel();throw Error('Garage exceeds download budget.');}chunks.push(value);}}finally{reader.releaseLock();}
 const data=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
 const info=inspectExpansionGlb(data.buffer);if(info.triangles>25000||info.draws>30)throw Error('Garage exceeds rendering budget.');
 const gltf=await new GLTFLoader().parseAsync(data.buffer,'');const root=new THREE.Group();
 root.add(gltf.scene);
 try{
  if(signal.aborted)throw Error('Garage loading cancelled.');
  if(gltf.animations.length)throw Error('Unexpected garage animation.');
  root.traverse(o=>{if(o instanceof THREE.Light||o instanceof THREE.Camera)throw Error('Unexpected garage scene object.');});
  const b=new THREE.Box3().setFromObject(gltf.scene),s=b.getSize(new THREE.Vector3());
  if(b.isEmpty()||![s.x,s.y,s.z].every(Number.isFinite)||Math.abs(s.x-40)>.1||Math.abs(s.z-20)>.1||Math.abs(b.max.y-6.12)>.1||Math.abs(b.min.y+.18)>.1)throw Error('Garage does not match collision envelope.');
  root.name='TROO GARAGE';root.position.set(TROO_GARAGE_SITE.x,0,TROO_GARAGE_SITE.z);root.rotation.y=TROO_GARAGE_SITE.yaw;
  // Two non-shadow-casting interior lights keep the parking deck legible day and night.
  for(const x of [-10,10]){const light=new THREE.PointLight('#d9e9ff',140,17,2);light.name='TROO Garage interior lighting';light.position.set(x,4.8,-1);root.add(light);}
  // The asphalt street starts at x=192; only span the half-meter physical gap.
  const gap=GARAGE_LOCAL_APRON.maxZ-GARAGE_LOCAL_APRON.minZ;
  if(gap>0){const deck=new THREE.Mesh(new THREE.BoxGeometry(GARAGE_LOCAL_APRON.maxX-GARAGE_LOCAL_APRON.minX,.09,gap),new THREE.MeshStandardMaterial({color:'#454c53',roughness:.85}));deck.name='TROO Garage entrance apron';deck.position.set(0,-.045,10+gap/2);root.add(deck);}
  scene.add(root);return {dispose:()=>release(root)};
 }catch(e){release(root);throw e;}
}
