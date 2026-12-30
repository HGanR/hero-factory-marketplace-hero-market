'use client';

import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Html} from '@react-three/drei';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import {RecordingFixtures} from './StudioInteriorFixtures';
import StudioReservations,{studioCanUse,useStudioAvailability} from './StudioReservations';

const Workbench=lazy(()=>import('./StudioWorkbench'));
type Station='keys'|'console'|'booth';
type Near='reception'|Station|null;
const STATIONS:{type:Exclude<Near,null>;x:number;y:number;z:number;radius:number}[]=[
 {type:'reception',x:-3.85,y:0,z:-3.25,radius:3},
 {type:'keys',x:2.25,y:4.2,z:5.95,radius:2.7},
 {type:'keys',x:.35,y:4.2,z:-5.95,radius:2.5},
 {type:'console',x:-5,y:4.2,z:3.3,radius:2.2},
 {type:'booth',x:-4.25,y:4.2,z:-4.9,radius:2.5},
];
const names={reception:'Reception',keys:'Synth & percussion',console:'Production console',booth:'Vocal booth'};
const style={border:'1px solid #78cceb',background:'rgba(10,20,42,.94)',boxShadow:'0 0 22px #785aff55',color:'#eaf4ff',borderRadius:9,padding:'10px 14px',fontFamily:'system-ui, sans-serif',fontSize:13,textAlign:'center' as const};
const button={background:'#123a50',border:'1px solid #77daec',borderRadius:6,padding:'6px 12px',color:'#d5fbff',fontWeight:600,cursor:'pointer'};
/** Original physical concierge, anchored behind the actual V9 reception desk. */
function Concierge(){
 return <group position={[-3.85,0,-5.25]} name="TROO_V9_Reception_Concierge">
  <mesh position={[0,1.45,0]}><capsuleGeometry args={[.19,.25,5,10]}/><meshStandardMaterial color="#ac9382" roughness={.8}/></mesh>
  <mesh position={[0,1.77,0]}><sphereGeometry args={[.20,16,12]}/><meshStandardMaterial color="#c4a690" roughness={.85}/></mesh>
  <mesh position={[0,1.87,-.035]} scale={[1,.65,1]}><sphereGeometry args={[.212,16,12]}/><meshStandardMaterial color="#171d2d" roughness={.9}/></mesh>
  <mesh position={[0,1.08,0]}><capsuleGeometry args={[.26,.4,5,10]}/><meshStandardMaterial color="#202c50" roughness={.72}/></mesh>
  {[-1,1].map(side=><mesh key={side} position={[side*.27,1.07,.14]} rotation={[.5,0,side*.22]}><capsuleGeometry args={[.085,.34,4,8]}/><meshStandardMaterial color="#202c50"/></mesh>)}
  <mesh position={[0,1.18,.248]}><boxGeometry args={[.13,.08,.012]}/><meshBasicMaterial color="#79deff"/></mesh>
  <mesh position={[0,.5,-.04]}><boxGeometry args={[.35,.65,.32]}/><meshStandardMaterial color="#171f32"/></mesh>
  <Html center position={[0,2.24,0]} distanceFactor={8} style={{pointerEvents:'none'}}><div style={{...style,padding:'3px 8px',whiteSpace:'nowrap'}}>Studio concierge</div></Html>
 </group>;
}
export default function StudioV9Experience({visitorCamera,onPanelChange,onAccessChange}:{visitorCamera:THREE.Camera;onPanelChange?:(open:boolean)=>void;onAccessChange?:(until:number)=>void}){
 const group=useRef<THREE.Group>(null),local=useMemo(()=>new THREE.Vector3(),[]),nearRef=useRef<Near>(null);
 const {availability,refresh,current}=useStudioAvailability('recording');
 const [reservations,setReservations]=useState(false);
 const [near,setNear]=useState<Near>(null),[open,setOpen]=useState(false),[station,setStation]=useState<Station>('keys'),[loaded,setLoaded]=useState(false);
 const openRef=useRef(false);
 const [accessMessage,setAccessMessage]=useState('');
 const accessPending=useRef(false);
 const nearStation=useCallback((value:Station)=>{if(!group.current)return false;local.copy(visitorCamera.position);group.current.worldToLocal(local);return STATIONS.some(p=>p.type===value&&Math.abs(local.y-1.7-p.y)<.85&&Math.hypot(local.x-p.x,local.z-p.z)<p.radius)},[local,visitorCamera]);
 const close=useCallback(()=>{openRef.current=false;setOpen(false);setReservations(false);onPanelChange?.(false)},[onPanelChange]);
 const book=useCallback(()=>{if(openRef.current)return;document.exitPointerLock?.();openRef.current=true;setReservations(true);onPanelChange?.(true);void refresh()},[onPanelChange,refresh]);
 const enter=useCallback(async(value:Station)=>{
  if(openRef.current||accessPending.current)return;
  if(!nearStation(value)){setAccessMessage('Walk closer to the selected equipment, then click it or press E.');return}
  accessPending.current=true;setAccessMessage('Checking room access…');
  try{const access=await refresh();if(openRef.current||!nearStation(value))return;
   if(!studioCanUse(access)||!studioCanUse(current.current)){setAccessMessage('Equipment is unavailable until your room access can be verified.');return}
   setAccessMessage('');document.exitPointerLock?.();openRef.current=true;setStation(value);setLoaded(true);setOpen(true);onPanelChange?.(true);
  }finally{accessPending.current=false}
 },[onPanelChange,refresh,current,nearStation]);
 useEffect(()=>{if(open&&!studioCanUse(availability))close();onAccessChange?.(studioCanUse(availability)?availability!.validUntil:0)},[open,availability,close,onAccessChange]);
 useEffect(()=>()=>onAccessChange?.(0),[onAccessChange]);
 useEffect(()=>()=>onPanelChange?.(false),[onPanelChange]);
 useFrame(()=>{
  if(!group.current||openRef.current)return;
  local.copy(visitorCamera.position);group.current.worldToLocal(local);const floor=local.y-1.7;
  let closest:Near=null,distance=Infinity;
  for(const p of STATIONS){const d=Math.hypot(local.x-p.x,local.z-p.z);if(Math.abs(floor-p.y)<.85&&d<p.radius&&d<distance){closest=p.type;distance=d}}
  if(closest!==nearRef.current){nearRef.current=closest;setNear(closest)}
 });
 useEffect(()=>{const key=(event:KeyboardEvent)=>{const n=nearRef.current;if(event.code==='KeyE'&&!event.repeat&&!openRef.current&&n&&!(event.target instanceof HTMLElement&&(/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)||event.target.isContentEditable))){event.preventDefault();event.stopImmediatePropagation();if(n==='reception')book();else void enter(n)}};window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true)},[enter,book]);
 return <group ref={group}><Concierge/><RecordingFixtures onActivate={value=>void enter(value)}/>
  {!open&&!reservations&&<Html fullscreen style={{pointerEvents:'none'}}><div style={{position:'absolute',left:'50%',bottom:'max(90px, 12%)',transform:'translateX(-50%)',width:'min(420px, 90vw)',pointerEvents:'none'}}>
   {accessMessage&&!near&&<div role="status" style={style}>{accessMessage}</div>}
   {near&&<div style={{...style,pointerEvents:'auto'}} onClick={e=>e.stopPropagation()}>{near==='reception'?<><strong>Welcome to TROO Studio.</strong><div style={{marginTop:5}}>The stairs are on the right. The second floor contains stacked synthesizers, the DAW control room and a walk-in vocal booth. Use the clear right-side corridor to reach the third-floor lounge. Access opens when the room is available or reserved for you.</div><div style={{marginTop:6,color:'#9ce9ff'}}>{availability?availability.status==='reserved'?'A reserved session is in progress.':availability.status==='reserved-for-you'?'Welcome to your reserved session.':'Equipment is available for private practice.':'Checking room availability; equipment is unavailable until verified.'}</div><button style={button} onClick={book}>Reserve a session · E</button></>:<><strong>{names[near]}</strong>{accessMessage&&<div role="status" style={{color:'#9ce9ff',marginTop:5}}>{accessMessage}</div>}<div style={{margin:'5px 0 7px'}}>Click the equipment or press E to open the private DAW. Keyboard and drum pads, recording, editing and mixing are included.</div>{studioCanUse(availability)?<button style={button} onClick={()=>void enter(near)}>Open DAW · E</button>:<><div style={{color:"#ffc79c"}}>Equipment unavailable during another booking or when availability cannot be verified.</div><button style={button} onClick={book}>View reservations</button></>}</>}</div>}
  </div></Html>}
  {reservations&&<Html fullscreen style={{pointerEvents:"none"}}><StudioReservations studio="recording" availability={availability} refresh={refresh} onClose={close}/></Html>}
  {loaded&&<Html fullscreen style={{pointerEvents:'none'}}><Suspense fallback={open?<div style={{...style,position:'absolute',top:'30%',left:'25%',width:'50%',pointerEvents:'auto'}}>Loading private workstation… <button onClick={close} style={button}>Return</button></div>:null}><Workbench station={station} open={open} onClose={close}/></Suspense></Html>}
 </group>;
}
