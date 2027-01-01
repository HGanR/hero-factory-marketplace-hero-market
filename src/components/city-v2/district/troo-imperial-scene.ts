import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
import {TROO_IMPERIAL_MODEL} from '../../../lib/troo-world/troo-garage-geometry';
import type {VehicleState} from '../../../lib/troo-world/verse-vehicle';
import type {Fleet} from './vehicle-fleet';
import {createImperialCockpit} from './troo-imperial-cockpit';
import {createImperialVisibility} from './troo-imperial-visibility';
function release(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of(Array.isArray(o.material)?o.material:[o.material])){materials.add(m);for(const t of Object.values(m))if(t instanceof THREE.Texture)textures.add(t);}}});
 root.removeFromParent();for(const t of textures)t.dispose();for(const m of materials)m.dispose();for(const g of geometries)g.dispose();root.clear();
}
/** The original prepared Imperial exterior remains intact. Only its measured rig
 * pivots move. This model has no verified interior or functional door hinges. */
export async function attachTrooImperial(scene:THREE.Scene,initial:VehicleState,signal:AbortSignal):Promise<Fleet>{
 const response=await fetch(TROO_IMPERIAL_MODEL,{signal,redirect:'error'});
 if(!response.ok||!response.body)throw Error('Imperial asset unavailable.');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>9*1024*1024){await reader.cancel();throw Error('Imperial exceeds download budget.');}chunks.push(value);}}finally{reader.releaseLock();}
 const data=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
 const info=inspectExpansionGlb(data.buffer);if(info.triangles>30000||info.draws>15)throw Error('Imperial exceeds geometry budget.');
 const gltf=await new GLTFLoader().parseAsync(data.buffer,'');const root=new THREE.Group();root.name='TROO Imperial member vehicle';root.add(gltf.scene);
 try{
  if(signal.aborted||gltf.animations.length)throw Error('Imperial load cancelled or unexpected animation.');
  root.traverse(o=>{if(o instanceof THREE.Light||o instanceof THREE.Camera)throw Error('Unexpected Imperial scene object.');});
  const bounds=new THREE.Box3().setFromObject(gltf.scene),size=bounds.getSize(new THREE.Vector3());
  if(bounds.isEmpty()||![size.x,size.y,size.z].every(Number.isFinite)||size.x>2.54||size.z>6.04||size.y>2.2||size.z<4.5||Math.abs(bounds.min.y)>.15)throw Error('Imperial does not fit the vehicle collision envelope.');
  const wheelNames=['FL','FR','RL','RR'];
  const wheels=wheelNames.map(name=>{const steer=gltf.scene.getObjectByName('Steer_'+name),wheel=gltf.scene.getObjectByName('Wheel_'+name);if(!steer||!wheel||wheel.parent!==steer)throw Error('Imperial wheel rig is incomplete.');return {steer,wheel};});
  const tailMaterial=new THREE.MeshStandardMaterial({color:'#601016',emissive:'#ff1726',emissiveIntensity:.7,roughness:.45});
  const lensMaterial=new THREE.MeshStandardMaterial({color:'#f5f1dc',emissive:'#fff2db',emissiveIntensity:1,roughness:.28});
  for(const side of ['L','R']){
   const head=gltf.scene.getObjectByName('Headlight_'+side),tail=gltf.scene.getObjectByName('TailLamp_'+side);
   if(!head||!tail)throw Error('Imperial lighting markers missing.');
   const lamp=new THREE.SpotLight('#fff3dc',0,42,.34,.52,2);lamp.name='Imperial low beam '+side;lamp.userData.nightIntensity=950;lamp.target.position.set(0,-.64,15);head.add(lamp,lamp.target);
   const frontLens=new THREE.Mesh(new THREE.SphereGeometry(.045,8,6),lensMaterial);frontLens.position.z=.025;head.add(frontLens);
   const rearLens=new THREE.Mesh(new THREE.SphereGeometry(.055,8,6),tailMaterial);rearLens.position.z=-.025;tail.add(rearLens);
  }
  const body=gltf.scene.getObjectByName('Imperial_Body');
  if(!(body instanceof THREE.Mesh))
   throw Error('Imperial body mesh unavailable.');

  const cockpit=createImperialCockpit();
  const visibility=createImperialVisibility(body);

  function setCockpit(enabled:boolean){
   visibility.setCockpit(enabled);
   cockpit.setVisible(enabled);
  }
  root.add(cockpit.root);
  let disposed=false,wheelAngle=0,lastSpeed=0;
  function pose(state:VehicleState,delta:number){
   if(disposed)return;
   root.position.set(state.x,.02,state.z);root.rotation.y=state.yaw;
   wheelAngle=(wheelAngle+state.speed*delta/.402)%(2*Math.PI);
   wheels.forEach(({steer,wheel},i)=>{steer.rotation.y=i<2?state.steer:0;wheel.rotation.x=wheelAngle;});
   tailMaterial.emissiveIntensity=Math.abs(state.speed)<Math.abs(lastSpeed)-.01?3:.7;lastSpeed=state.speed;
   cockpit.pose(state.speed,state.steer);
  }
  pose(initial,0);scene.add(root);
  return {async enter(){if(disposed||signal.aborted)throw Error('Imperial unavailable.');},pose,exit(){setCockpit(false);},
   cockpit(enabled:boolean){
    if(!disposed)setCockpit(enabled);
   },
   door(){},
   navigation(route){cockpit.displays.navigation(route);},
   destinations(items){cockpit.displays.destinations(items);},
   gpsScreen(){
    return cockpit.root.visible?
     cockpit.root.getObjectByName('TROO GPS display'):undefined;
   },
   gpsHit(u,v){return cockpit.displays.gpsHit(u,v);},dispose(){if(!disposed){disposed=true;visibility.dispose();release(root);}}};
 }catch(error){release(root);throw error;}
}
