'use client';
import type {AirportPartId} from '@/lib/troo-world/airport-parts';
import {isAirport,type ImportedPlacement} from '@/lib/troo-world/airport';
import {isOffice,isStudioV9,isNFTStudio,importedBuildingName} from '@/lib/troo-world/office-building';
import {STOREFRONT,storefrontForModel} from '@/lib/world-assets/storefront';
import AirportModel from './AirportModel';
import StudioV9Experience from './StudioV9Experience';
import NFTStudioExperience from './NFTStudioExperience';
import {deferredEnvelope} from '@/lib/troo-world/studio-startup';
import {installNFTStairs} from '@/lib/troo-world/nft-studio-navigation';
import {prepareStudioInterior,addStudioUpperApproach} from '@/lib/troo-world/studio-v9-navigation';
import TransitBusModel from './TransitBusModel';
import PropertyRentSign from './PropertyRentSign';
import {isTransitBus} from '@/lib/troo-world/transit-settings';
import {measureModelFootprint} from '@/lib/troo-world/model-footprint';
import BuildingInteriorLayer from '../world-viewer/BuildingInteriorLayer';
import {Component,Suspense,type ReactNode,useMemo,useEffect,useRef,useState} from 'react';
import {useFrame} from '@react-three/fiber';
import {useGLTF,Html} from '@react-three/drei';
import * as THREE from 'three';
import type {GreenLayout} from '@/lib/troo-world/green-terrain-layout';
import {buildApexExterior} from '@/lib/troo-world/apex/ApexExterior';
import {buildHarborviewExterior} from '@/lib/troo-world/harborview/HarborviewExterior';
class ModelBoundary extends Component<{name:string;children:ReactNode;fallback?:ReactNode},{failed:boolean}>{
 state={failed:false};static getDerivedStateFromError(){return{failed:true}}
 render(){return this.state.failed?<>{this.props.fallback}<Html><span style={{color:'#ffe0d0',background:'#492011',padding:6}}>Model unavailable: {this.props.name}</span></Html></>:this.props.children}
}
function StudioHud({position,radius,onEnter,visitorCamera}:{position:[number,number,number];radius:number;onEnter?:()=>void;visitorCamera?:THREE.Camera}){
 const anchor=useRef<THREE.Group>(null),visible=useRef(false),[near,setNear]=useState(false),[open,setOpen]=useState(false);
 const point=useMemo(()=>new THREE.Vector3(),[]),worldScale=useMemo(()=>new THREE.Vector3(),[]);
 useFrame(({camera:renderCamera})=>{const camera=visitorCamera??renderCamera;if(!anchor.current)return;anchor.current.getWorldPosition(point);const scale=anchor.current.getWorldScale(worldScale).x;const distance=Math.hypot(camera.position.x-point.x,camera.position.z-point.z);const next=distance<Math.max(12,radius*scale+8)+(visible.current?3:0)&&Math.abs(camera.position.y-point.y)<Math.max(12,radius*scale+8);if(next!==visible.current){visible.current=next;setNear(next);if(!next)setOpen(false)}});
 return <group ref={anchor} position={position}>{near&&<Html center distanceFactor={18}><div style={{background:'#100307ee',border:'1px solid #ff1744',boxShadow:'0 0 16px #ff1744',color:'#ff3659',padding:'10px 16px',borderRadius:8,textAlign:'center',width:240,pointerEvents:'auto'}} onClick={e=>e.stopPropagation()}><strong>TROO-TOWN RECORDING STUDIO</strong>{onEnter&&<button style={{display:'block',margin:'8px auto',background:'#ff1744',color:'#fff',border:0,borderRadius:5,padding:'8px 16px',cursor:'pointer'}} onClick={e=>{e.stopPropagation();onEnter()}}>Enter Studio</button>}<button style={{display:'block',margin:'8px auto',color:'#fff',background:'#420b18',border:'1px solid #ff1744',padding:8,cursor:'pointer'}} onClick={()=>setOpen(v=>!v)}>Studio services</button>{open&&<div style={{color:'#fff',fontSize:12}}>Recording • Mixing • Mastering • WAV stems<br/>Session booking and AI receptionist are not yet available. No payment is collected.</div>}</div></Html>}</group>;
}
function StudioReception({object}:{object:THREE.Object3D}){
 const anchor=useMemo(()=>{object.updateMatrixWorld(true);const node=object.getObjectByName('Anchor_Reception_FrontDesk');return node?object.worldToLocal(node.getWorldPosition(new THREE.Vector3())):null},[object]);
 const [open,setOpen]=useState(false);
 if(!anchor)return null;
 return <group position={anchor}><Html position={[0,.8,0]} center distanceFactor={10}><div style={{background:'#18060c',border:'1px solid #ff1744',borderRadius:8,padding:8,color:'white',width:190,textAlign:'center'}} onClick={e=>e.stopPropagation()}><strong style={{color:'#ff4565'}}>Studio Reception</strong><button style={{display:'block',margin:'6px auto',cursor:'pointer'}} onClick={()=>setOpen(v=>!v)}>Session information</button>{open&&<small>Recording, mixing, mastering and stem delivery are planned. AI receptionist and paid sessions are not yet enabled.</small>}</div></Html></group>;
}
function GlbModel({placement,selected,onEnter,onSelect,visitorCamera,insideStudio,onStudioPanelChange,onStudioAccessChange}:{placement:ImportedPlacement;selected:boolean;onEnter?:()=>void;onSelect?:()=>void;visitorCamera?:THREE.Camera;insideStudio?:boolean;onStudioPanelChange?:(open:boolean)=>void;onStudioAccessChange?:(until:number)=>void}){
 const {scene}=useGLTF(placement.glbUrl);
 const object=useMemo(()=>{const copy=scene.clone(true);if(placement.glbUrl.split(/[?#]/)[0]==='/models/world-assets/TROO-Studio-V9-Materials.glb'){const lights:THREE.Light[]=[];copy.traverse(node=>{if(node instanceof THREE.Light)lights.push(node)});const kept:THREE.Light[]=[];const counts=new Map<string,number>();for(const light of lights){const name=light.name.replace(/(?:[._]\d+)+$/,'');const cap=/FacadeAccent/i.test(name)?2:4;const count=counts.get(name)??0;if(light instanceof THREE.PointLight&&kept.length<14&&count<cap){light.castShadow=false;counts.set(name,count+1);kept.push(light)}else{light.visible=false;light.removeFromParent()}}}copy.traverse(node=>{if(/^(COL_|COLLISION$|SLOT_.*_placeholder$|AUDIO_|TRIGGER_|INTERACT_|SPAWN_)/.test(node.name))node.visible=false});if(placement.glbUrl.split(/[?#]/)[0]==='/models/world-assets/troo_town_recording_studio.glb'){copy.traverse(node=>{if(node.name==='HUD_EnterStudio')node.visible=false});}copy.traverse(node=>{if(node instanceof THREE.Mesh&&node.visible&&!/glass|window|neon|led|collision|placeholder/i.test(node.name)){const mats=Array.isArray(node.material)?node.material:[node.material];if(mats.every(m=>!m.transparent&&m.opacity>=.99)){node.castShadow=true;node.receiveShadow=true;}}});if(isStudioV9(placement))addStudioUpperApproach(copy);copy.userData.sidewalkFootprint=measureModelFootprint(copy);return copy},[scene,placement.glbUrl]);
 const colored=useMemo(()=>{const materials:THREE.Material[]=[];if(!placement.exterior)return {object,materials};const copy=object.clone(true);copy.traverse(node=>{if(!(node instanceof THREE.Mesh))return;const tint=(m:THREE.Material)=>{const name=node.name+' '+m.name;const color=/frame|trim|canopy/i.test(name)?placement.exterior!.trim:/cladding|wall/i.test(name)?placement.exterior!.wall:null;if(!color||!(m instanceof THREE.MeshStandardMaterial))return m;const c=m.clone();c.color.set(color);materials.push(c);return c;};node.material=Array.isArray(node.material)?node.material.map(tint):tint(node.material);});return {object:copy,materials};},[object,placement.exterior?.wall,placement.exterior?.trim]);
 useEffect(()=>()=>colored.materials.forEach(m=>m.dispose()),[colored]);
 useEffect(()=>{
 if(!insideStudio)return;
 if(isNFTStudio(placement))return installNFTStairs(colored.object);
 if(isStudioV9(placement))return prepareStudioInterior(colored.object);
 },[colored,insideStudio,placement.glbUrl]);

 useEffect(()=>{
 const building=storefrontForModel(placement.glbUrl)||isOffice(placement)||placement.elementKey.startsWith('member-')||/building|store|studio|center|tower|office|hotel|shop|market|satoshi/i.test(placement.glbUrl+' '+placement.elementKey);
 if(placement.lighting?.enabled===false||(!building&&!placement.lighting?.enabled))return;
 const assetPath=placement.glbUrl.split(/[?#]/)[0];
 const nft=/\/NFT_STUDIO_V4\.glb$/i.test(assetPath);
 const recording=/\/(TROO-Studio-V9-Materials|troo_town_recording_studio)\.glb$/i.test(assetPath);
 const profile=placement.lighting;const palette={cobalt:'#387aff',cyan:'#52d9ff',violet:'#a46aff',neutral:'#e2edff'};
 const restore:Array<()=>void>=[],owned:THREE.Material[]=[];
 colored.object.traverse(node=>{
 if((nft||recording)&&node instanceof THREE.Light){const intensity=node.intensity;node.intensity*=nft ? .18 : .12;restore.push(()=>{node.intensity=intensity});}
 if(!(node instanceof THREE.Mesh))return;
 const original=node.material;
 const upgrade=(m:THREE.Material)=>{
 if(m instanceof THREE.MeshStandardMaterial&&(nft||recording)&&(m.emissive.getHex()!==0||m.emissiveMap)){
 const next=m.clone();next.emissiveIntensity*=nft ? .18 : .18;owned.push(next);return next;
 }

 if(!(m instanceof THREE.MeshStandardMaterial))return m;
 const name=node.name+' '+m.name;
 if(!node.visible||/collision|placeholder|slot_|sign|logo|screen|interior|furniture|desk|chair|floor|carpet/i.test(name))return m;
 const glass=/glass|glaz|window/i.test(name)&&!/frame|trim|mullion/i.test(name);
 const trim=/neon|led|trim|mullion|window.frame|roof.edge|fascia|banding/i.test(name);
 if(!glass&&!trim)return m;
 if(m.emissiveIntensity>0&&m.emissive.getHex()!==0)return m;
 const next=m.clone();next.emissive.set(glass?'#72b8ec':profile?palette[profile.theme]:/roof|fascia|banding/i.test(name)?'#8866ff':'#52d9ff');next.emissiveIntensity=glass ? .55*(profile?.glass??60)/60 : 1.25*(profile?.pipe??75)/75;if(nft)next.emissiveIntensity*=.25;owned.push(next);return next;
 };
 node.material=Array.isArray(original)?original.map(upgrade):upgrade(original);
 restore.push(()=>{node.material=original});
 });
 return()=>{restore.forEach(fn=>fn());owned.forEach(m=>m.dispose())};
 },[colored,placement.glbUrl,placement.lighting]);
 useEffect(()=>{
 if(placement.glbUrl.split(/[?#]/)[0]!==STOREFRONT.modelUrl||placement.lighting?.enabled===false)return;
 const intensity=(placement.lighting?.pipe??75)/75;if(intensity<=0)return;
 const palette={cobalt:'#387aff',cyan:'#72edff',violet:'#a46aff',neutral:'#e2edff'};
 const material=new THREE.MeshBasicMaterial({color:new THREE.Color(palette[placement.lighting?.theme??'cyan']).multiplyScalar(1.8),toneMapped:false,transparent:intensity<1,opacity:Math.min(1,intensity)});
 const fixtures:THREE.Mesh[]=[],sources:THREE.Mesh[]=[];
 colored.object.traverse(node=>{if(node instanceof THREE.Mesh&&node.visible)sources.push(node)});
 for(const node of sources){
 const names=[node.name,node.parent?.name??''].join(' '),m=node.material;
 if(Array.isArray(m))continue;
 const roof=/VISUAL_roof/i.test(names)&&m.name==='blue';
 const window=/VISUAL_floor_[123]/i.test(names)&&m.name==='glass';
 if(!roof&&!window)continue;
 const edges=new THREE.EdgesGeometry(node.geometry,25),p=edges.getAttribute('position');
 const vertices:number[]=[],indices:number[]=[];
 for(let i=0;i<p.count;i+=2){
 const a=new THREE.Vector3().fromBufferAttribute(p,i),b=new THREE.Vector3().fromBufferAttribute(p,i+1),delta=b.clone().sub(a);
 if(delta.length()<.12)continue;
 const axis=delta.clone().normalize(),u=new THREE.Vector3().crossVectors(axis,Math.abs(axis.y)>.9?new THREE.Vector3(1,0,0):new THREE.Vector3(0,1,0)).normalize().multiplyScalar(roof ? .055 : .035),v=new THREE.Vector3().crossVectors(axis,u).normalize().multiplyScalar(roof ? .055 : .035);
 const base=vertices.length/3;
 for(const end of [a,b])for(let k=0;k<6;k++){const angle=k*Math.PI/3,q=end.clone().addScaledVector(u,Math.cos(angle)).addScaledVector(v,Math.sin(angle));vertices.push(q.x,q.y,q.z);}
 for(let k=0;k<6;k++){const n=(k+1)%6;indices.push(base+k,base+n,base+k+6,base+n,base+n+6,base+k+6);}
 }
 edges.dispose();if(!vertices.length)continue;
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.setIndex(indices);geometry.computeBoundingSphere();
 const mesh=new THREE.Mesh(geometry,material);mesh.name='Town_Architectural_Neon';mesh.raycast=()=>{};node.add(mesh);fixtures.push(mesh);
 }
 return()=>{for(const mesh of fixtures){mesh.removeFromParent();mesh.geometry.dispose()}material.dispose()};
 },[colored,placement.glbUrl,placement.lighting]);
 const box=useMemo(()=>new THREE.Box3().setFromObject(object),[object]);const size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3()),radius=Math.hypot(size.x,size.z)/2+.5;
 return <><primitive object={colored.object}/>{insideStudio&&visitorCamera&&isNFTStudio(placement)&&<NFTStudioExperience visitorCamera={visitorCamera} onPanelChange={onStudioPanelChange}/>} {insideStudio&&visitorCamera&&isStudioV9(placement)&&<StudioV9Experience visitorCamera={visitorCamera} onPanelChange={onStudioPanelChange} onAccessChange={onStudioAccessChange}/>} {placement.glbUrl.split(/[?#]/)[0]==='/models/world-assets/troo_town_recording_studio.glb'&&<><StudioHud position={[center.x,box.max.y+1.2,center.z]} radius={radius} onEnter={onEnter} visitorCamera={visitorCamera}/><StudioReception object={object}/></>}{placement.businessSign&&<Html center position={[center.x,box.max.y+.6,center.z]} distanceFactor={20}><div style={{background:'#102b40',color:'#ffdf85',border:'1px solid #62c8ef',borderRadius:4,padding:'4px 10px',whiteSpace:'nowrap',pointerEvents:placement.elementKey.startsWith('member-')?'auto':'none'}}>{placement.businessSign}{placement.elementKey.startsWith('member-')&&<button style={{display:'block',margin:'4px auto',cursor:'pointer'}} onClick={e=>{e.stopPropagation();window.dispatchEvent(new CustomEvent('green-terrain:property-chat',{detail:placement.elementKey.slice(7)}))}}>Talk to business</button>}</div></Html>}{selected&&<mesh name="Imported building selection ring" rotation={[-Math.PI/2,0,0]} position={[center.x,.08,center.z]} raycast={()=>{}}><ringGeometry args={[radius,radius+.22,64]}/><meshBasicMaterial color="#ffdd44" transparent opacity={.85} side={THREE.DoubleSide} depthWrite={false}/></mesh>}
 {selected&&onEnter&&isOffice(placement)&&placement.glbUrl.split(/[?#]/)[0]!=='/models/world-assets/troo_town_recording_studio.glb'&&<Html center position={[center.x,box.max.y+1.2,center.z]}><div style={{whiteSpace:'nowrap',background:'#102b40ed',border:'1px solid #62c8ef',borderRadius:10,padding:10,color:'white',textAlign:'center'}}>{onSelect?<button aria-label={'Select '+importedBuildingName(placement)} style={{background:'transparent',color:'white',border:0,fontWeight:700,cursor:'pointer'}} onClick={e=>{e.stopPropagation();onSelect()}}>{importedBuildingName(placement)}</button>:<strong>{importedBuildingName(placement)}</strong>}<br/><button style={{marginTop:7,padding:'8px 14px',background:'#164b63',border:'1px solid #62c8ef',borderRadius:8,color:'white',cursor:'pointer'}} onClick={e=>{e.stopPropagation();onEnter()}}>Enter the Building</button></div></Html>}
 </>;
}
function ProceduralModel({kind,selected}:{kind:string;selected:boolean}){const object=useMemo(()=>{const model=kind==='procedural:apex'?buildApexExterior():buildHarborviewExterior();model.userData.sidewalkFootprint=measureModelFootprint(model);return model},[kind]);return <><primitive object={object}/>{selected&&<mesh name="Imported building selection ring" rotation={[-Math.PI/2,0,0]} position={[0,.1,0]}><ringGeometry args={[14,14.3,64]}/><meshBasicMaterial color="#ffdd44" side={THREE.DoubleSide}/></mesh>}</>}
function LoadingEnvelope({placement}:{placement:ImportedPlacement}){
 const box=deferredEnvelope(placement);if(!box)return null;
 return <group><mesh position={box.center} name="Loading building envelope"><boxGeometry args={box.size}/><meshStandardMaterial color="#203349" transparent opacity={.48} roughness={.8}/></mesh><Html center position={[box.center[0],box.center[1]+box.size[1]/2+.5,box.center[2]]} distanceFactor={24} style={{pointerEvents:'none'}}><span style={{color:'#a9e4ff',background:'#0c1c30',padding:6,whiteSpace:'nowrap'}}>Loading {importedBuildingName(placement)}…</span></Html></group>;
}
export default function ImportedTownModels({placements,deferDistant=false,progressive=false,roads=[],onFocusAirport,canFocusAirport=true,editorMode=false,selectedAirportKey,selectedAirportPart='whole',onSelectAirport,onEnterBuilding,visitorCamera,insideOfficeKey,onStudioPanelChange,onStudioAccessChange}:{deferDistant?:boolean;progressive?:boolean;visitorCamera?:THREE.Camera;insideOfficeKey?:string|null;onStudioPanelChange?:(open:boolean)=>void;onStudioAccessChange?:(until:number)=>void;placements:GreenLayout['imports'];roads?:GreenLayout['objects'];onFocusAirport?:(placement:ImportedPlacement)=>void;canFocusAirport?:boolean;editorMode?:boolean;selectedAirportKey?:string|null;selectedAirportPart?:AirportPartId|'whole';onSelectAirport?:(key:string|null,part?:AirportPartId|'whole')=>void;onEnterBuilding?:(placement:ImportedPlacement)=>void}){
 return <group>{placements.map(p=><group name={'Imported '+p.elementKey} userData={{townSolid:!isAirport(p)&&!isTransitBus(p),airportPlacementKey:p.elementKey}} key={p.elementKey+':'+p.glbUrl} position={p.position} scale={p.scale} rotation={[0,p.rotationY,0]} onClick={event=>{event.stopPropagation();onSelectAirport?.(p.elementKey)}}>
 {deferDistant&&deferredEnvelope(p)?<LoadingEnvelope placement={p}/>:<ModelBoundary name={p.elementKey} fallback={progressive?<LoadingEnvelope placement={p}/>:undefined}><Suspense fallback={progressive?<LoadingEnvelope placement={p}/>:null}>{isAirport(p)?<AirportModel placement={p} onFocus={onFocusAirport} canFocus={canFocusAirport} editorMode={editorMode} selected={selectedAirportKey===p.elementKey} selectedPart={selectedAirportPart} onSelect={part=>onSelectAirport?.(p.elementKey,part??'whole')}/>:p.glbUrl==='procedural:for-rent-sign'?<PropertyRentSign editorMode={editorMode} selected={selectedAirportKey===p.elementKey} onSelect={editorMode?()=>onSelectAirport?.(p.elementKey):undefined} onOpen={() => window.dispatchEvent(new CustomEvent("green-terrain:open-property-listings", { detail: { buildingId: p.propertyBuildingId || null } }))}/>:isTransitBus(p)?<TransitBusModel placement={p} roads={roads} editorMode={editorMode} selected={selectedAirportKey===p.elementKey}/>:p.glbUrl.startsWith('procedural:')?<ProceduralModel kind={p.glbUrl} selected={selectedAirportKey===p.elementKey}/>:<GlbModel visitorCamera={visitorCamera} insideStudio={!editorMode&&insideOfficeKey===p.elementKey} onStudioPanelChange={onStudioPanelChange} onStudioAccessChange={onStudioAccessChange} placement={p} onSelect={editorMode?()=>onSelectAirport?.(p.elementKey):undefined} selected={selectedAirportKey===p.elementKey} onEnter={onEnterBuilding?()=>onEnterBuilding(p):undefined}/>}
 <BuildingInteriorLayer value={p.interior} allowPosition/>
 </Suspense></ModelBoundary>}</group>)}</group>;
}
