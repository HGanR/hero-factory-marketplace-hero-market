'use client';
import {useMemo,useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import CleanTransitBus from './CleanTransitBus';
import {BUS_SIZE,transitCorridor} from '@/lib/troo-world/transit-route';
import {transitSettings} from '@/lib/troo-world/transit-settings';
import type {GreenLayout} from '@/lib/troo-world/green-terrain-layout';
export default function TransitBusModel({placement,roads=[],editorMode,selected}:{placement:GreenLayout['imports'][number];roads?:GreenLayout['objects'];editorMode:boolean;selected:boolean}){
 const motion=useRef<THREE.Group>(null),settings=transitSettings(placement),diagnosticStart=useRef<number|null>(null);
 const rebuiltRoutes=useMemo(()=>{return (['north-south','east-west'] as const).flatMap(axis=>{const corridor=transitCorridor({...placement,transit:{...settings,axis}}, {objects:roads});return corridor?[{corridor,sign:1},{corridor,sign:-1}]:[];});},[placement,roads,settings.axis,settings.speed]);

 useFrame(()=>{const root=motion.current;if(!root)return;if(editorMode||!settings.enabled){root.position.set(0,0,0);root.rotation.y=0;root.visible=true;return;}if(rebuiltRoutes.length){if(diagnosticStart.current===null)diagnosticStart.current=performance.now();let distance=(performance.now()-diagnosticStart.current)/1000*settings.speed;const total=rebuiltRoutes.reduce((sum,r)=>sum+Math.max(1,r.corridor.end-r.corridor.start),0);distance%=total;let route=rebuiltRoutes[0];for(const candidate of rebuiltRoutes){route=candidate;const length=Math.max(1,route.corridor.end-route.corridor.start);if(distance<length)break;distance-=length;}const {corridor:r,sign}=route,at=sign>0?r.start+distance:r.end-distance,across=r.line-sign*r.width/4,sin=Math.sin(r.yaw),cos=Math.cos(r.yaw),dx=sin*at+cos*across-placement.position[0],dz=cos*at-sin*across-placement.position[2],c=Math.cos(placement.rotationY),s=Math.sin(placement.rotationY);root.position.set((dx*c-dz*s)/placement.scale,(r.height+.01)/placement.scale,(dx*s+dz*c)/placement.scale);root.rotation.y=r.yaw+(sign<0?Math.PI:0)-placement.rotationY;root.visible=true;return;}
 root.visible=true;
 });
 return <group ref={motion} name={'Transit motion '+placement.elementKey}><CleanTransitBus/><mesh name="Transit physical collision" userData={{townSolid:true}} position={[0,BUS_SIZE.height/2,0]}><boxGeometry args={[BUS_SIZE.width,BUS_SIZE.height,BUS_SIZE.length]}/><meshBasicMaterial visible={false}/></mesh>{selected&&<mesh name="Imported building selection ring" position={[0,.09,0]} rotation={[-Math.PI/2,0,0]} raycast={()=>{}}><ringGeometry args={[Math.hypot(BUS_SIZE.width,BUS_SIZE.length)/2+.4,Math.hypot(BUS_SIZE.width,BUS_SIZE.length)/2+.62,64]}/><meshBasicMaterial color="#ffdd44" transparent opacity={.85} side={THREE.DoubleSide} depthWrite={false}/></mesh>}</group>;
}
