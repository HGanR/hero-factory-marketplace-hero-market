'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Html,Text} from '@react-three/drei';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import StudioReservations,{useStudioAvailability} from './StudioReservations';
import {NFTDesignDesk,NFTGallery,RoomPiping} from './StudioInteriorFixtures';
import {NFT_FLOOR,NFT_SECOND,NFT_THIRD} from '@/lib/troo-world/nft-studio-navigation';
const frameStyle={background:'rgba(8,18,36,.94)',border:'1px solid #69dcfa',boxShadow:'0 0 20px #8f6bff55',borderRadius:12,padding:'12px 16px',color:'#e7f7ff',textAlign:'center' as const,fontFamily:'system-ui,sans-serif'};
const button={background:'#183650',color:'#eaffff',border:'1px solid #76ccf1',borderRadius:7,padding:'8px 14px',cursor:'pointer'};
/** A stationary synthesized concierge; not part of the deferred visitor-avatar overhaul. */
function ReceptionAgent(){
 return <group position={[-1.15,NFT_FLOOR,1.55]} name="NFT_Concierge">
  <mesh position={[0,1.55,0]}><capsuleGeometry args={[.2,.09,6,12]}/><meshStandardMaterial color="#9cabbf" metalness={.65} roughness={.38}/></mesh>
  <mesh position={[0,1.57,.16]}><boxGeometry args={[.28,.08,.10]}/><meshBasicMaterial color="#76e6ff"/></mesh>
  <mesh position={[0,.96,0]}><capsuleGeometry args={[.25,.43,6,12]}/><meshStandardMaterial color="#253d61" metalness={.45}/></mesh>
  {[-1,1].map(side=><mesh key={side} position={[side*.27,1.07,.06]} rotation={[.3,0,side*.16]}><capsuleGeometry args={[.08,.34,4,8]}/><meshStandardMaterial color="#48608b" metalness={.5}/></mesh>)}
  <mesh position={[0,1.11,.25]}><boxGeometry args={[.14,.07,.02]}/><meshBasicMaterial color="#a88aff"/></mesh>
 </group>;
}
export default function NFTStudioExperience({visitorCamera,onPanelChange}:{visitorCamera:THREE.Camera;onPanelChange?:(open:boolean)=>void}){
 const group=useRef<THREE.Group>(null),local=useMemo(()=>new THREE.Vector3(),[]);
 const [near,setNear]=useState(false),[open,setOpen]=useState(false),nearRef=useRef(false),openRef=useRef(false);
 const {availability,refresh}=useStudioAvailability('nft');
 const close=useCallback(()=>{openRef.current=false;setOpen(false);onPanelChange?.(false)},[onPanelChange]);
 const enter=useCallback(()=>{if(!nearRef.current||openRef.current)return;document.exitPointerLock?.();openRef.current=true;setOpen(true);onPanelChange?.(true);void refresh()},[onPanelChange,refresh]);
 useEffect(()=>()=>onPanelChange?.(false),[onPanelChange]);
 useFrame(()=>{if(!group.current||openRef.current)return;local.copy(visitorCamera.position);group.current.worldToLocal(local);
 const floor=local.y-1.7;
 const next=(Math.abs(floor-NFT_FLOOR)<.65&&Math.hypot(local.x,local.z-3.8)<2.7)||[NFT_FLOOR,NFT_SECOND,NFT_THIRD].some(y=>Math.abs(floor-y)<.65&&[-6,0,5].some(x=>Math.hypot(local.x-x,local.z-.25)<2.6));
 if(next!==nearRef.current){nearRef.current=next;setNear(next)}});
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.code==='KeyE'&&!e.repeat&&nearRef.current&&!openRef.current&&!(e.target instanceof HTMLElement&&(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target.isContentEditable))){e.preventDefault();e.stopImmediatePropagation();enter()}};window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true)},[enter]);
 return <group ref={group}>
 <NFTDesignDesk position={[0,NFT_FLOOR,2.5]} reception onActivate={enter}/><ReceptionAgent/>
 {[NFT_FLOOR,NFT_SECOND,NFT_THIRD].map((floor,i)=><group key={floor}>
  <RoomPiping x0={-10.85} x1={11.35} z0={-9.13} z1={9.08} floor={floor+.1} ceiling={[4.82,9.42,14.05][i]}/>
  <NFTGallery floor={floor} level={i}/>
  {[-6,0,5].map(x=><NFTDesignDesk key={x} position={[x,floor,-1]} onActivate={enter}/>)}
  <Text position={[0,floor+2.75,-1.65]} rotation={[0,0,0]} fontSize={.25} color="#91ecff" anchorX="center">{['NFT STUDIO · PROJECT INTAKE','COLLECTION DESIGN · LEVEL 2','DIGITAL ARTWORK · LEVEL 3'][i]}</Text>
 </group>)}
 <Html fullscreen style={{pointerEvents:'none'}}>
 {!open&&near&&<div style={{position:'absolute',left:'50%',bottom:'max(90px,12%)',transform:'translateX(-50%)',width:'min(430px,90vw)',pointerEvents:'auto',...frameStyle}}><strong>Welcome to the NFT Studio.</strong><p style={{margin:'6px 0'}}>Plan a single digital collectible or an entire collection. I can collect your project requirements and reserve a consultation.</p><button style={button} onClick={enter}>Plan NFT / book consultation · E</button></div>}
 {open&&<StudioReservations studio="nft" availability={availability} refresh={refresh} onClose={close}/>}
 </Html></group>;
}
