"use client";
import {useMemo,useRef} from "react";
import {useFrame} from "@react-three/fiber";
import {Text} from "@react-three/drei";
import * as THREE from "three";

const cyan="#36eaff", violet="#ad66ff", cobalt="#263b65";
export default function NeonBulletExpress({running=true,speed=18,width=190,depth=190,x=0,z=0}:{running?:boolean;speed?:number;width?:number;depth?:number;x?:number;z?:number}) {
 const route=useMemo(()=>new THREE.CatmullRomCurve3(Array.from({length:64},(_,i)=>{const a=2*Math.PI*i/64;const cs=Math.cos(a),sn=Math.sin(a);return new THREE.Vector3(width*Math.sign(cs)*Math.pow(Math.abs(cs),.5),12,depth*Math.sign(sn)*Math.pow(Math.abs(sn),.5));}),true,"centripetal"),[width,depth]);
 const rails=useMemo(()=>[-1.48,1.48].map(offset=>new THREE.CatmullRomCurve3(Array.from({length:128},(_,i)=>{const t=i/128,p=route.getPointAt(t),d=route.getTangentAt(t);return p.add(new THREE.Vector3(-d.z*offset,.65,d.x*offset));}),true)),[route]);
 const supports=useMemo(()=>Array.from({length:64},(_,i)=>route.getPointAt(i/64)),[route]);
 const cars=useRef<(THREE.Group|null)[]>([]);
 const phase=useRef(0);
 const motion=useRef({velocity:0,dwell:0,next:1});
 const stops=useMemo(()=>{const arcs=route.getLengths(64);return [0,16,32,48].map(i=>arcs[i]/arcs[64]);},[route]);
 const length=useMemo(()=>route.getLength(),[route]);
 useFrame((_,dt)=>{if(running&&speed>0){const m=motion.current,step=Math.min(dt,.1);if(m.dwell>0){m.dwell=Math.max(0,m.dwell-step);}else{const target=(stops[m.next]+16/length)%1;const remaining=((target-phase.current+1)%1)*length;const desired=Math.min(speed,Math.sqrt(2*3*remaining));m.velocity=THREE.MathUtils.clamp(desired,m.velocity-3*step,m.velocity+3*step);const travel=m.velocity*step;if(remaining<=Math.max(travel,.05)){phase.current=target;m.velocity=0;m.dwell=8;m.next=(m.next+1)%4;}else{phase.current=(phase.current+travel/length)%1;}}}cars.current.forEach((car,i)=>{if(!car)return;const t=(phase.current-i*10.7/length+1)%1;car.position.copy(route.getPointAt(t));car.position.y+=3.15;const d=route.getTangentAt(t);car.rotation.y=Math.atan2(d.x,d.z);});});
 return <group name="Neon Bullet Express" position={[x,0,z]}>
 <mesh raycast={()=>{}}><tubeGeometry args={[route,192,1.65,8,true]}/><meshPhysicalMaterial color="#8bdcff" transparent opacity={.32} roughness={.12} metalness={.12} clearcoat={1} depthWrite={false}/></mesh>
 {rails.map((rail,i)=><mesh key={i} raycast={()=>{}}><tubeGeometry args={[rail,192,.16,10,true]}/><meshBasicMaterial color={i?cyan:violet} toneMapped={false}/></mesh>)}
 {supports.map((p,i)=><group key={i} position={[p.x,0,p.z]}>
 <mesh position={[0,5.5,0]}><cylinderGeometry args={[.55,.85,11,8]}/><meshStandardMaterial color={cobalt} metalness={.6} roughness={.3}/></mesh>
 {[-1,1].map(s=><group key={s}><mesh position={[s*.53,5.5,0]}><boxGeometry args={[.19,10,.19]}/><meshBasicMaterial color={cyan} toneMapped={false}/></mesh><mesh position={[s*.8,10.5,0]} rotation={[0,0,-s*.6]}><boxGeometry args={[.55,2.8,.7]}/><meshStandardMaterial color={cobalt}/></mesh></group>)}
 {[.65,3.1,6.2,9.3,10.8].map((y,j)=><mesh key={y} position={[0,y,0]} rotation={[-Math.PI/2,0,0]}><torusGeometry args={[.86-y*.022,.085,8,24]}/><meshBasicMaterial color={j%2?cyan:violet} toneMapped={false}/></mesh>)}
 <mesh position={[0,.2,0]}><cylinderGeometry args={[1.2,1.3,.4,16]}/><meshBasicMaterial color={violet} toneMapped={false}/></mesh>
 </group>)}
 {Array.from({length:4},(_,i)=><group key={i} ref={g=>{cars.current[i]=g;}}>

 <mesh rotation={[Math.PI/2,0,0]}><capsuleGeometry args={[1.55,7.4,12,24]}/><meshPhysicalMaterial color="#a9c5e4" metalness={.85} roughness={.19} clearcoat={1}/></mesh>
 <mesh position={[0,-.65,0]}><boxGeometry args={[2.6,.65,8.4]}/><meshStandardMaterial color="#172b4b" metalness={.65} roughness={.28}/></mesh>
 {i<3&&<mesh position={[0,0,-5.1]}><boxGeometry args={[2.1,2.1,1.5]}/><meshStandardMaterial color="#142338" roughness={.65}/></mesh>}
 {[-1,1].map(s=><group key={s}>
 {Array.from({length:5},(_,j)=><mesh key={j} position={[s*1.44,.32,-3.2+j*1.6]}><boxGeometry args={[.13,.72,1.25]}/><meshPhysicalMaterial color="#102b49" metalness={.45} roughness={.12} emissive="#246b9e" emissiveIntensity={.45}/></mesh>)}
 <mesh position={[s*1.04,1.08,0]}><boxGeometry args={[.07,.075,8.3]}/><meshBasicMaterial color={cyan} toneMapped={false}/></mesh>
 <mesh position={[s*1.29,-.86,0]}><boxGeometry args={[.08,.08,8.4]}/><meshBasicMaterial color={violet} toneMapped={false}/></mesh>
 </group>)}
 {i===0&&<group position={[0,0,4.65]}><mesh scale={[1.3,.85,2.15]}><sphereGeometry args={[1,32,16]}/><meshPhysicalMaterial color="#b6cce4" metalness={.85} roughness={.16} clearcoat={1}/></mesh><mesh position={[0,.45,.65]} scale={[1.12,.48,1.4]}><sphereGeometry args={[1,24,12]}/><meshPhysicalMaterial color="#10253d" metalness={.55} roughness={.1}/></mesh>{[-1,1].map(s=><mesh key={s} position={[s*.65,-.25,1.65]}><sphereGeometry args={[.16,12,8]}/><meshBasicMaterial color={cyan} toneMapped={false}/></mesh>)}</group>}

 </group>)}
 {[{name:"TROO SOUTH",x:0,z:depth,yaw:0},{name:"TROO NORTH",x:0,z:-depth,yaw:Math.PI},{name:"TROO EAST",x:width,z:0,yaw:Math.PI/2},{name:"TROO WEST",x:-width,z:0,yaw:-Math.PI/2}].map(s=><group key={s.name} position={[s.x,0,s.z]} rotation={[0,s.yaw,0]}>
 <mesh position={[0,10.4,4]}><boxGeometry args={[48,.5,6]}/><meshStandardMaterial color={cobalt}/></mesh>
 <mesh position={[0,15,2]} rotation={[0,0,Math.PI/2]}><cylinderGeometry args={[4,4,48,32,1,true,0,Math.PI]}/><meshStandardMaterial color="#57b9ed" transparent opacity={.32} side={THREE.DoubleSide} depthWrite={false}/></mesh>
 {[-23,-18,-12,-6,0,6,12,18,23].map(x=><mesh key={x} position={[x,15,2]} rotation={[0,Math.PI/2,0]}><torusGeometry args={[4,.07,8,32,Math.PI]}/><meshBasicMaterial color={cyan} toneMapped={false}/></mesh>)}
 <Text position={[0,12.5,7.2]} fontSize={.85} color={cyan} anchorX="center">NEON BULLET EXPRESS</Text>
 <Text position={[0,11.5,7.2]} fontSize={.55} color={violet} anchorX="center">{s.name} STATION</Text>
 </group>)}
 </group>;
}
