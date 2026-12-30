'use client';
import {useRef,type MutableRefObject} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import ProfilePortrait from './ProfilePortrait';
import type {PeerAvatar} from './useTownPresence';
import type {PresencePose,PresenceIdentity} from '@/lib/troo-world/presence-model';
import type {Point3} from '@/lib/troo-world/town-collision';
import {TOWN_ARRIVAL_POSE,visitorPose} from '@/lib/troo-world/visitor-view';

/** Local portrait follows the resolved visitor pose every frame, independent of network updates. */
export default function TownPresenceLayer({active,pose,peers,fixed,zone,onSelectPeer,trackCamera=true,cameraEyeHeight=1.7,selfPortraitUrl,eyeCamera,thirdPerson=false,showPortrait,transitioning=false}:{
 active:boolean;avatar?:'jarvon'|'member';pose:MutableRefObject<PresencePose>;peers:PeerAvatar[];fixed?:PresenceIdentity;zone:string;
 trackCamera?:boolean;cameraEyeHeight?:number;selfPortraitUrl?:string;onSelectPeer?:(id:string)=>void;
 eyeCamera?:THREE.Camera;thirdPerson?:boolean;showPortrait?:MutableRefObject<boolean>;transitioning?:boolean;
}){
 const self=useRef<THREE.Group>(null),outside=useRef<PresencePose>(TOWN_ARRIVAL_POSE);
 const rotation=useRef(new THREE.Euler(0,0,0,'YXZ'));
 useFrame(({camera})=>{
  if(!active)return;
  if(transitioning){if(self.current)self.current.visible=false;return;}
  const eye=eyeCamera??camera;
  if(fixed)pose.current=fixed.pose;
  else if(trackCamera){
   rotation.current.setFromQuaternion(eye.quaternion,'YXZ');
   pose.current=visitorPose(eye.position.toArray() as Point3,rotation.current.y,cameraEyeHeight,zone,pose.current);
  }else{
   pose.current=zone==='world'?{...outside.current,mode:'standing'}:{...pose.current,zone,mode:'standing'};
  }
  if(zone==='world'&&!fixed)outside.current=pose.current;
  if(self.current){
   self.current.position.fromArray(pose.current.position);
   self.current.scale.setScalar(zone==='world'?1:cameraEyeHeight/1.7);
   self.current.visible=!fixed&&(!trackCamera||!!(thirdPerson&&showPortrait?.current));
  }
 });
 if(!active)return null;
 return <group name="Town_Multiplayer_Profile_Images">
  {(selfPortraitUrl||thirdPerson)&&<group ref={self} name="Town_Local_Visitor_Avatar" visible={false}><ProfilePortrait position={[0,0,0]} url={selfPortraitUrl} self/></group>}
  {peers.filter(p=>p.pose.zone===zone).map(p=><ProfilePortrait key={p.identity} identity={p.identity} position={p.pose.position} url={p.portraitUrl} host={p.role==='host'} speaking={p.speaking} onSelect={onSelectPeer?()=>onSelectPeer(p.identity):undefined}/>)}
 </group>;
}
