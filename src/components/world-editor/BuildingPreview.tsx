"use client";
import { Suspense, useEffect, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Bounds, OrbitControls, useGLTF } from "@react-three/drei";
import { Mesh, Material, MeshStandardMaterial } from "three";
import {buildApexExterior} from "@/lib/troo-world/apex/ApexExterior";
import {buildHarborviewExterior} from "@/lib/troo-world/harborview/HarborviewExterior";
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
 <Suspense fallback={null}><Bounds fit clip observe margin={1.25}>{url==="procedural:apex"||url==="procedural:harborview"?<Procedural key={url} url={url}/>:<Model key={url} url={url} wall={wall} trim={trim}/>}</Bounds></Suspense>
 <OrbitControls makeDefault autoRotate autoRotateSpeed={0.6} enablePan={false}/>
 </Canvas></div>;
}
