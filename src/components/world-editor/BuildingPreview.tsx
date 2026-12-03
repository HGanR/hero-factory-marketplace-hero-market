"use client";
import { Suspense, useEffect, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Bounds, OrbitControls, useGLTF } from "@react-three/drei";
import { Mesh, Material, MeshStandardMaterial } from "three";
import {buildApexExterior} from "@/lib/troo-world/apex/ApexExterior";
import {buildHarborviewExterior} from "@/lib/troo-world/harborview/HarborviewExterior";
import ImportedTownModels from "@/components/green-terrain/ImportedTownModels";
import {AIRPORT,placeAirport} from "@/lib/troo-world/airport";
import StadiumElyseum from "@/components/green-terrain/StadiumElyseum";
import CorporateBuilding from "@/components/green-terrain/CorporateBuilding";
import MeridianTower from "@/components/green-terrain/MeridianTower";
import TroothhertzTower from "@/components/green-terrain/TroothhertzTower";
import VeritasSchool from "@/components/green-terrain/VeritasSchool";
import PropertyRentSign from "@/components/green-terrain/PropertyRentSign";
import {WorldObjectRenderer,type WorldObjectType} from "@/components/green-terrain/WorldObjects";
function NativePreview({url}:{url:string}){
 const key=url.slice("procedural:".length);
 switch(key){
 case "stadium-elyseum":return <StadiumElyseum position={[0,0,0]} showHud={false}/>;
 case "apex":case "harborview":return <Procedural url={url}/>;
 case "nexus-corporate-tower":case "vertex":return <CorporateBuilding/>;
 case "meridian-tower":return <MeridianTower position={[0,0,0]}/>;
 case "troothhertz-tower":case "troothhertz":return <TroothhertzTower position={[0,0,0]} showBuildingHud={false}/>;
 case "veritas-school":case "veritas":return <VeritasSchool/>;
 case "for-rent-sign":return <PropertyRentSign/>;
 case "street":case "sidewalk":case "parkinglot":case "lake":case "pond":case "bench":case "lightpost":return <WorldObjectRenderer type={key as WorldObjectType} position={[0,0,0]}/>;
 default:throw new Error("Unsupported native preview");
 }
}
function Procedural({url}:{url:string}){const object=useMemo(()=>url==="procedural:apex"?buildApexExterior():buildHarborviewExterior(),[url]);return <primitive object={object}/>;}
function Model({url,wall,trim}:{url:string;wall:string;trim:string}){
 const {scene}=useGLTF(url);
 const copy=useMemo(()=>{
  const root=scene.clone(true);
  root.traverse(obj=>{
   if(!(obj instanceof Mesh))return;
   const clone=(m:Material)=>m.clone();
   obj.material=Array.isArray(obj.material)?obj.material.map(clone):clone(obj.material);
  });
  return root;
 },[scene]);
 useEffect(()=>{
  copy.traverse(obj=>{
   if(!(obj instanceof Mesh))return;
   for(const m of Array.isArray(obj.material)?obj.material:[obj.material]){
    if(!(m instanceof MeshStandardMaterial))continue;
    if(/cladding|wall/i.test(m.name)&&wall)m.color.set(wall);
    if(/frame|trim|canopy/i.test(m.name)&&trim)m.color.set(trim);
   }
  });
 },[copy,wall,trim]);
 useEffect(()=>()=>{copy.traverse(obj=>{if(obj instanceof Mesh)for(const m of Array.isArray(obj.material)?obj.material:[obj.material])m.dispose();});},[copy]);
 return <primitive object={copy} dispose={null}/>;
}
export default function BuildingPreview({url,wall,trim}:{url:string;wall:string;trim:string}){
 return <div style={{height:420,background:"#101923",borderRadius:16,overflow:"hidden"}}>
 <Canvas camera={{position:[8,5,9],fov:40}} dpr={[1,1.5]}>
 <hemisphereLight args={["#ffffff","#9aaac0",2]}/><directionalLight position={[5,10,5]} intensity={3}/><directionalLight position={[-5,4,-5]} intensity={2}/>
 <Suspense fallback={null}><Bounds fit clip observe margin={1.25}>{url.split(/[?#]/)[0]===AIRPORT.modelUrl?<ImportedTownModels placements={placeAirport([])} canFocusAirport={false}/>:url.endsWith("/stadium-elyseum.glb")?<NativePreview key={url} url="procedural:stadium-elyseum"/>:url.startsWith("procedural:")?<NativePreview key={url} url={url}/>:<Model key={url} url={url} wall={wall} trim={trim}/>}</Bounds></Suspense>
 <OrbitControls makeDefault autoRotate autoRotateSpeed={0.6} enablePan={false}/>
 </Canvas></div>;
}
