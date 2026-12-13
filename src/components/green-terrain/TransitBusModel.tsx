'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useFrame} from '@react-three/fiber';
import {useGLTF} from '@react-three/drei';
import * as THREE from 'three';
import {transitPose,BUS_SIZE,transitCorridor,createTransitService} from '@/lib/troo-world/transit-route';
import {trafficTime} from '@/lib/troo-world/traffic-signals';
import {transitSettings} from '@/lib/troo-world/transit-settings';
import {onRoad,roadsFor} from '@/lib/troo-world/ambient-town';
import type {GreenLayout} from '@/lib/troo-world/green-terrain-layout';
export default function TransitBusModel({placement,roads=[],editorMode,selected}:{placement:GreenLayout['imports'][number];roads?:GreenLayout['objects'];editorMode:boolean;selected:boolean}){
 const{scene,animations}=useGLTF(placement.glbUrl),motion=useRef<THREE.Group>(null),[reduced,setReduced]=useState(false),settings=transitSettings(placement);
 const model=useMemo(()=>{const object=scene.clone(true),materials:THREE.Material[]=[],bySource=new Map<THREE.Material,THREE.Material>(),signs:THREE.MeshStandardMaterial[]=[],textures=new Map<string,THREE.CanvasTexture>();
  // Collision follows the physical vehicle, not imported signs or effect geometry.
  object.userData.townSolid=false;
  object.updateWorldMatrix(true,true);
  const inverse=object.matrixWorld.clone().invert();
  object.traverse(n=>{const mesh=n as THREE.Mesh;if(!mesh.isMesh)return;mesh.geometry.computeBoundingBox();const bounds=mesh.geometry.boundingBox;if(!bounds)return;const local=bounds.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld));const size=local.getSize(new THREE.Vector3());if(size.x>BUS_SIZE.width*2||size.y>BUS_SIZE.height*2||size.z>BUS_SIZE.length*2){mesh.visible=false;mesh.userData.transitOversizeSuppressed=true;}});
  // Vehicle-local safety: disable imported light emitters; retain visible lamp geometry.
  object.traverse(n=>{if(n instanceof THREE.Light){n.intensity=0;n.visible=false;n.castShadow=false;}});
  object.traverse(n=>{const mesh=n as THREE.Mesh;if(!mesh.isMesh)return;const clone=(source:THREE.Material)=>{let m=bySource.get(source);if(!m){m=source.clone();bySource.set(source,m);materials.push(m);if(m instanceof THREE.MeshStandardMaterial && (m.emissive.getHex()!==0||m.emissiveMap))m.emissiveIntensity=Math.min(Math.max(0,Number.isFinite(m.emissiveIntensity)?m.emissiveIntensity*.12:0),.35);if(m instanceof THREE.MeshBasicMaterial){m.toneMapped=true;m.color.r=Math.min(1,m.color.r);m.color.g=Math.min(1,m.color.g);m.color.b=Math.min(1,m.color.b);}if(/^LED_(north|south)/.test(m.name))signs.push(m as THREE.MeshStandardMaterial);}return m;};mesh.material=Array.isArray(mesh.material)?mesh.material.map(clone):clone(mesh.material);});
  for(const label of ['TROO NORTH','TROO SOUTH','TROO EAST','TROO WEST']){const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=128;const c=canvas.getContext('2d')!;c.fillStyle='#03151c';c.fillRect(0,0,1024,128);c.font='bold 82px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillStyle='#74f5ff';c.fillText(label,512,66,980);const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;t.flipY=false;textures.set(label,t);}
  const north=object.getObjectByName('Destination_TROO_NORTH'),south=object.getObjectByName('Destination_TROO_SOUTH');if(north)north.visible=true;if(south)south.visible=false;
  const mixer=new THREE.AnimationMixer(object),clip=animations.find(a=>a.name==='InPlace_Wheels_Signs'),wheelTracks=clip?.tracks.filter(t=>/^Wheel_/.test(t.name))??[];
  if(clip&&wheelTracks.length)mixer.clipAction(new THREE.AnimationClip('Transit wheels',clip.duration,wheelTracks)).play();
  let destination='';return{object,mixer,setDestination:(value:string)=>{if(value===destination)return;destination=value;for(const m of signs){m.map=textures.get(value)!;m.emissiveMap=m.map;m.color.set('white');m.emissive.set('white');m.emissiveIntensity=.39;m.needsUpdate=true;}},dispose:()=>{mixer.stopAllAction();mixer.uncacheRoot(object);materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());}};
 },[scene,animations]);
 const generations=useRef(new WeakMap<object,number>());
 useEffect(()=>{const n=(generations.current.get(model)??0)+1;generations.current.set(model,n);return()=>queueMicrotask(()=>{if(generations.current.get(model)===n)model.dispose();});},[model]);
 useEffect(()=>{const media=matchMedia('(prefers-reduced-motion: reduce)'),update=()=>setReduced(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[]);
 const proxy=process.env.NEXT_PUBLIC_VERCEL_ENV==="preview"&&typeof window!=="undefined"&&new URLSearchParams(window.location.search).get("busProxy")==="1";
 const litProxy=proxy&&new URLSearchParams(window.location.search).get("busLights")==="1";
 const headlightTarget=useMemo(()=>{const target=new THREE.Object3D();target.position.set(0,.15,BUS_SIZE.length/2+12);return target;},[]);
 const diagnosticStart=useRef<number|null>(null);
 const service=useMemo(()=>createTransitService(placement,{objects:roads}),[placement,roads]);
 const local=useMemo(()=>new THREE.Vector3(),[]),road=useMemo(()=>transitCorridor(placement,{objects:roads}),[placement,roads]),parkOnRoad=useMemo(()=>onRoad(placement.position,roadsFor({objects:roads}),0),[placement,roads]);
 useFrame((_,delta)=>{const root=motion.current;if(!root)return;if(proxy){if(diagnosticStart.current===null)diagnosticStart.current=performance.now();const t=(performance.now()-diagnosticStart.current)/1000;root.visible=true;root.position.set(0,0,Math.sin(t*.25)*18/placement.scale);root.rotation.y=Math.cos(t*.25)>=0?0:Math.PI;return;}
  const pose=service(trafficTime()),running=!editorMode&&!reduced&&settings.enabled&&!!pose;
  if(running&&pose){const dx=pose.position[0]-placement.position[0],dz=pose.position[2]-placement.position[2],c=Math.cos(placement.rotationY),s=Math.sin(placement.rotationY);local.set((dx*c-dz*s)/placement.scale,(pose.position[1]-placement.position[1])/placement.scale,(dx*s+dz*c)/placement.scale);root.position.copy(local);root.rotation.y=pose.yaw-placement.rotationY;root.visible=pose.visible;root.userData.destination=pose.destination;model.setDestination(pose.destination);if(!pose.stopped&&pose.visible)model.mixer.update(delta*settings.speed/(8*placement.scale));}
  else{root.visible=true;root.position.set(0,0,0);root.rotation.y=0;if(road&&parkOnRoad)root.position.y=(road.height+.01)/placement.scale;model.setDestination(transitPose(placement,{objects:roads},0,road)?.destination??'TROO NORTH');}
  root.userData.moving=running&&!!pose?.visible&&!pose.stopped;root.userData.running=running;root.userData.stopped=pose?.stopped;root.userData.onBreak=pose?.onBreak;
 });
 return <group ref={motion} name={'Transit motion '+placement.elementKey}>{process.env.NEXT_PUBLIC_VERCEL_ENV==="preview"&&typeof window!=="undefined"&&new URLSearchParams(window.location.search).get("busProxy")==="1"?<group name="Transit diagnostic proxy"><mesh position={[0,BUS_SIZE.height/2,0]}><boxGeometry args={[BUS_SIZE.width,BUS_SIZE.height,BUS_SIZE.length]}/><meshStandardMaterial color="#25384a"/></mesh>{litProxy&&<><primitive object={headlightTarget}/>{[-1,1].map(side=><group key={side} position={[side*BUS_SIZE.width*.32,.85,BUS_SIZE.length/2+.04]}><mesh><boxGeometry args={[.48,.24,.08]}/><meshStandardMaterial color="#e4f6ff" emissive="#b9ddff" emissiveIntensity={.45}/></mesh><spotLight target={headlightTarget} color="#e4f6ff" intensity={18} distance={16} angle={.28} penumbra={.65} decay={2} castShadow={false}/></group>)}{[-1,1].map(side=><mesh key={side} position={[side*(BUS_SIZE.width/2+.012),BUS_SIZE.height*.68,0]}><boxGeometry args={[.025,.8,BUS_SIZE.length*.72]}/><meshStandardMaterial color="#d6e9ef" emissive="#c3dbe8" emissiveIntensity={.22}/></mesh>)}<pointLight position={[0,BUS_SIZE.height*.78,0]} color="#d6e9ef" intensity={2} distance={4} decay={2}/></>}</group>:<primitive object={model.object}/>}<mesh name="Transit physical collision" userData={{townSolid:true}} position={[0,BUS_SIZE.height/2,0]}><boxGeometry args={[BUS_SIZE.width,BUS_SIZE.height,BUS_SIZE.length]}/><meshBasicMaterial visible={false}/></mesh>{selected&&<mesh name="Imported building selection ring" position={[0,.09,0]} rotation={[-Math.PI/2,0,0]} raycast={()=>{}}><ringGeometry args={[Math.hypot(BUS_SIZE.width,BUS_SIZE.length)/2+.4,Math.hypot(BUS_SIZE.width,BUS_SIZE.length)/2+.62,64]}/><meshBasicMaterial color="#ffdd44" transparent opacity={.85} side={THREE.DoubleSide} depthWrite={false}/></mesh>}</group>;
}
