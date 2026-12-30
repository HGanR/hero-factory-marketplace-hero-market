'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Html,Text} from '@react-three/drei';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import StudioReservations,{useStudioAvailability} from './StudioReservations';
import {NFT_FLOOR} from '@/lib/troo-world/nft-studio-navigation';
const frameStyle={background:'rgba(8,18,36,.94)',border:'1px solid #69dcfa',boxShadow:'0 0 20px #8f6bff55',borderRadius:12,padding:'12px 16px',color:'#e7f7ff',textAlign:'center' as const,fontFamily:'system-ui,sans-serif'};
const button={background:'#183650',color:'#eaffff',border:'1px solid #76ccf1',borderRadius:7,padding:'8px 14px',cursor:'pointer'};
function Desk({position,reception=false}:{position:[number,number,number];reception?:boolean}){
 const width=reception?3.7:2.8;
 return <group position={position} name={reception?'NFT_Concierge_Desk':'NFT_Design_Console'}>
  <mesh position={[0,.5,0]}><boxGeometry args={[width,.95,.8]}/><meshStandardMaterial color="#141e36" metalness={.55} roughness={.32}/></mesh>
  <mesh position={[0,1.03,0]}><boxGeometry args={[width+.18,.11,.98]}/><meshStandardMaterial color="#293e61" metalness={.65} roughness={.35}/></mesh>
  <mesh position={[0,.82,.408]}><boxGeometry args={[width-.15,.045,.025]}/><meshBasicMaterial color={reception?'#60e8ff':'#a98aff'} toneMapped={false}/></mesh>
  <mesh position={[0,.14,.41]}><boxGeometry args={[width-.25,.035,.025]}/><meshBasicMaterial color="#594de9" toneMapped={false}/></mesh>
  <group position={[0,1.38,-.10]} rotation={[-.13,0,0]}>
   <mesh><boxGeometry args={[.96,.57,.07]}/><meshStandardMaterial color="#101e31" metalness={.45}/></mesh>
   <mesh position={[0,0,.041]}><planeGeometry args={[.9,.51]}/><meshBasicMaterial color="#163e67"/></mesh>
   <mesh position={[0,.19,.044]}><planeGeometry args={[.76,.032]}/><meshBasicMaterial color="#a79aff"/></mesh>
   {[-.14,0,.14].map((y,i)=><mesh key={y} position={[-.09,y,.045]}><planeGeometry args={[.57-i*.1,.035]}/><meshBasicMaterial color="#67d7e5"/></mesh>)}
  </group>
  {!reception&&<group position={[0,0,.98]}><mesh position={[0,.47,0]}><boxGeometry args={[.64,.14,.59]}/><meshStandardMaterial color="#1b2c47"/></mesh><mesh position={[0,.8,.24]}><boxGeometry args={[.65,.67,.12]}/><meshStandardMaterial color="#253c64"/></mesh><mesh position={[0,.24,0]}><cylinderGeometry args={[.045,.065,.48,10]}/><meshStandardMaterial color="#7986a6" metalness={.7}/></mesh><mesh position={[0,.05,0]}><cylinderGeometry args={[.33,.33,.08,12]}/><meshStandardMaterial color="#1c263b"/></mesh></group>}
 </group>;
}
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
 const next=Math.abs(local.y-(NFT_FLOOR+1.7))<1&&[
 [0,4.2],[-6,4.8],[6,4.8]
 ].some(([x,z])=>Math.hypot(local.x-x,local.z-z)<2.6);
 if(next!==nearRef.current){nearRef.current=next;setNear(next)}});
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.code==='KeyE'&&!e.repeat&&nearRef.current&&!openRef.current&&!(e.target instanceof HTMLElement&&(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target.isContentEditable))){e.preventDefault();e.stopImmediatePropagation();enter()}};window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true)},[enter]);
 return <group ref={group}>
 <Desk position={[0,NFT_FLOOR,2.5]} reception/><ReceptionAgent/>
 <Desk position={[-6,NFT_FLOOR,3.75]}/><Desk position={[6,NFT_FLOOR,3.75]}/>
 <group position={[0,3.1,2.42]}><Text fontSize={.26} color="#91ecff" anchorX="center" anchorY="middle">NFT STUDIO · CONCIERGE</Text></group>
 {[-6,6].map((x,i)=><Text key={x} position={[x,2.55,3.75]} color="#b0a2ff" fontSize={.2} anchorX="center">{i?'COLLECTION DESIGN':'DIGITAL ARTWORK'}</Text>)}
 <Html fullscreen style={{pointerEvents:'none'}}>
 {!open&&near&&<div style={{position:'absolute',left:'50%',bottom:'max(90px,12%)',transform:'translateX(-50%)',width:'min(430px,90vw)',pointerEvents:'auto',...frameStyle}}><strong>Welcome to the NFT Studio.</strong><p style={{margin:'6px 0'}}>Plan a single digital collectible or an entire collection. I can collect your project requirements and reserve a consultation.</p><button style={button} onClick={enter}>Talk to concierge · E</button></div>}
 {open&&<StudioReservations studio="nft" availability={availability} refresh={refresh} onClose={close}/>}
 </Html></group>;
}
