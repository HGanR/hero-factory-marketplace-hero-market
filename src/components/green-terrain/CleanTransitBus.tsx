'use client';
import {useMemo,useEffect,useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import {BUS_SIZE} from '@/lib/troo-world/transit-route';
export default function CleanTransitBus(){
 const w=BUS_SIZE.width,h=BUS_SIZE.height,l=BUS_SIZE.length;
 const wheels=useRef<THREE.Group>(null);
 const target=useMemo(()=>{const t=new THREE.Object3D();t.position.set(0,.1,l/2+12);return t;},[l]);
 const sign=useMemo(()=>{const c=document.createElement('canvas');c.width=1024;c.height=128;const x=c.getContext('2d')!;x.fillStyle='#071522';x.fillRect(0,0,1024,128);x.fillStyle='#72eaff';x.font='bold 76px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('TROO TRANSIT',512,64);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;},[]);
 useEffect(()=>()=>sign.dispose(),[sign]);
 useFrame((_,dt)=>{wheels.current?.children.forEach(o=>{o.rotation.x+=dt*4;});});
 return <group name="Clean TROO TRANSIT">
 <mesh position={[0,.85,0]} castShadow><boxGeometry args={[w,1.15,l]}/><meshStandardMaterial color="#172d43" metalness={.45} roughness={.45}/></mesh>
 <mesh position={[0,h-.17,0]} castShadow><boxGeometry args={[w,.34,l]}/><meshStandardMaterial color="#d3dce5" metalness={.35}/></mesh>
 <mesh position={[0,1.48,0]}><boxGeometry args={[w-.18,.14,l-.3]}/><meshStandardMaterial color="#263747"/></mesh>
 {[-1,1].map(s=><group key={s}>
 {Array.from({length:7},(_,i)=><group key={i} position={[s*(w/2-.035),2.25,(i-3)*l/7]}><mesh><boxGeometry args={[.07,1.35,l/7-.14]}/><meshStandardMaterial color="#89b7cc" transparent opacity={.28} depthWrite={false} roughness={.25}/></mesh><mesh position={[0,0,l/14-.045]}><boxGeometry args={[.12,1.5,.12]}/><meshStandardMaterial color="#172d43"/></mesh></group>)}
 <mesh position={[s*w/2,1.42,0]}><boxGeometry args={[.035,.045,l-.2]}/><meshStandardMaterial color="#36bde8" emissive="#36bde8" emissiveIntensity={.3}/></mesh>
 <mesh position={[s*.78,1.76,0]}><boxGeometry args={[.48,.4,l*.7]}/><meshStandardMaterial color="#344e66"/></mesh>
 </group>)}
 {[-1,1].map(s=><group key={s} position={[0,0,s*(l/2-.045)]}><mesh position={[0,2.25,0]}><boxGeometry args={[w-.18,1.4,.07]}/><meshStandardMaterial color="#89b7cc" transparent opacity={.25} depthWrite={false}/></mesh><mesh position={[0,h-.48,s*.05]} rotation={[0,s===1?0:Math.PI,0]}><planeGeometry args={[w-.25,.32]}/><meshStandardMaterial map={sign} emissiveMap={sign} emissive="white" emissiveIntensity={.25}/></mesh></group>)}
 <group ref={wheels}>{[-1,1].flatMap(s=>[-l*.32,l*.32].map(z=><group key={s+':'+z} position={[s*w*.46,.58,z]}><mesh rotation={[0,0,Math.PI/2]}><cylinderGeometry args={[.57,.57,.34,24]}/><meshStandardMaterial color="#14171b"/></mesh><mesh position={[s*.19,0,0]} rotation={[0,0,Math.PI/2]}><cylinderGeometry args={[.28,.28,.06,20]}/><meshStandardMaterial color="#aebbc8" metalness={.7}/></mesh></group>))}</group>
 <primitive object={target}/>{[-1,1].map(s=><group key={s} position={[s*w*.32,.85,l/2+.04]}><mesh><boxGeometry args={[.48,.24,.08]}/><meshStandardMaterial color="#e4f6ff" emissive="#b9ddff" emissiveIntensity={.45}/></mesh><spotLight target={target} color="#e4f6ff" intensity={18} distance={16} angle={.28} penumbra={.65} decay={2}/></group>)}
 <pointLight position={[0,h*.78,0]} color="#d6e9ef" intensity={2} distance={4} decay={2}/>
 </group>;
}
