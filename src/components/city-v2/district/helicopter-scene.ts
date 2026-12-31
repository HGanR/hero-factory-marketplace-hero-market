import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
import {HELICOPTER_ROUTE,HELICOPTER_START,type HelicopterState} from '../../../lib/troo-world/verse-helicopter';
export type HelicopterRig={pose:(p:HelicopterState,dt:number,active:boolean)=>void;door:(open:boolean)=>void;dispose:()=>void};
export async function attachHelicopter(scene:THREE.Scene,signal:AbortSignal):Promise<HelicopterRig>{
 const res=await fetch(HELICOPTER_ROUTE,{signal,redirect:'error'});
 if(!res.ok||!res.body)throw Error('Airport helicopter unavailable.');
 const reader=res.body.getReader(),chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>750000){await reader.cancel();throw Error('Helicopter exceeds transfer budget.');}chunks.push(value);}}finally{reader.releaseLock();}
 const b=new Uint8Array(n);let at=0;for(const c of chunks){b.set(c,at);at+=c.length;}
 const info=inspectExpansionGlb(b.buffer);if(info.triangles>35000||info.draws>75)throw Error('Helicopter exceeds geometry budget.');
 const gltf=await new GLTFLoader().parseAsync(b.buffer,''),model=gltf.scene;
 const materials=new Set<THREE.Material>(),geometries=new Set<THREE.BufferGeometry>(),textures=new Set<THREE.Texture>();
 model.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material]){materials.add(m);for(const t of Object.values(m))if(t instanceof THREE.Texture)textures.add(t);}}});
 const dispose=()=>{model.removeFromParent();for(const m of materials)m.dispose();for(const g of geometries)g.dispose();for(const t of textures)t.dispose();};
 const main=model.getObjectByName('MainRotor'),tail=model.getObjectByName('TailRotor'),pivot=model.getObjectByName('DoorPivot');
 if(signal.aborted||!main||!tail||!pivot){dispose();throw Error('Helicopter model loading failed or was cancelled.');}
 
 for(const m of materials)if(m instanceof THREE.MeshStandardMaterial&&/^(Headlight|NavRed|NavGreen|BrakeLight)$/.test(m.name)){m.emissiveIntensity=2.6;}
 const lamp=new THREE.SpotLight('#fff0db',0,80,.32,.55,2);lamp.name='Helicopter landing illumination';lamp.userData.nightIntensity=1600;lamp.position.set(0,.8,2.48);lamp.target.position.set(0,-12,15);model.add(lamp,lamp.target);
 // Existing authored red/green navigation lenses remain visible, and the nose
 // landing light now illuminates the apron rather than only its own geometry.
 const doorClip=gltf.animations.find(a=>a.name==='DoorOpen'),mixer=new THREE.AnimationMixer(model);
 if(!doorClip){dispose();throw Error('Missing helicopter door animation.');}
 // Drive the supplied rotor rig directly to avoid a quaternion short-path reversal.
 const door=mixer.clipAction(doorClip);door.play();door.paused=true;
 model.name='Airport luxury helicopter';scene.add(model);
 function pose(p:HelicopterState,dt:number,active:boolean){model.position.set(p.x,p.altitude+.01,p.z);model.rotation.y=p.yaw;if(active){main!.rotation.y=(main!.rotation.y+dt*28)%(2*Math.PI);tail!.rotation.x=(tail!.rotation.x+dt*52)%(2*Math.PI);} }
 pose(HELICOPTER_START,0,false);
 return {pose,door(open){door.time=open?doorClip!.duration:0;mixer.update(0);},dispose(){mixer.stopAllAction();mixer.uncacheRoot(model);dispose();}};
}
