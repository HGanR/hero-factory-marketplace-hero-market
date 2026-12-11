"use client";
import {useEffect,useRef} from "react";
import {useFrame,useThree} from "@react-three/fiber";
import * as THREE from "three";
import {RoomEnvironment} from "three/examples/jsm/environments/RoomEnvironment.js";
import {EffectComposer} from "three/examples/jsm/postprocessing/EffectComposer.js";
import {RenderPass} from "three/examples/jsm/postprocessing/RenderPass.js";
import {UnrealBloomPass} from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {OutputPass} from "three/examples/jsm/postprocessing/OutputPass.js";

export default function TownRenderQuality(){
 const {gl,scene,camera,size}=useThree();
 const pipeline=useRef<EffectComposer|null>(null);
 useEffect(()=>{
  const previous=scene.environment, intensity=scene.environmentIntensity;
  const generator=new THREE.PMREMGenerator(gl), room=new RoomEnvironment();
  const reflection=generator.fromScene(room,.04);
  room.dispose();generator.dispose();
  if(!new URLSearchParams(window.location.search).has("noReflections")){scene.environment=reflection.texture;scene.environmentIntensity=.40;}
  const composer=new EffectComposer(gl);
  const render=new RenderPass(scene,camera);
  const bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.45,.35,1.2);
  const output=new OutputPass();
  composer.addPass(render);composer.addPass(bloom);composer.addPass(output);
  pipeline.current=composer;
  return()=>{pipeline.current=null;scene.environment=previous;scene.environmentIntensity=intensity;reflection.dispose();bloom.dispose();output.dispose();composer.dispose()};
 },[gl,scene,camera]);
 useEffect(()=>{pipeline.current?.setPixelRatio(Math.min(gl.getPixelRatio(),1.5));pipeline.current?.setSize(size.width,size.height)},[gl,size.width,size.height,camera,scene]);
 useFrame(()=>{if(pipeline.current && new URLSearchParams(window.location.search).get("render")!=="direct")pipeline.current.render();else gl.render(scene,camera)},1);
 return null;
}
