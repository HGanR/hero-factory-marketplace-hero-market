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
 const capture=useRef(false);
 const report=useRef<HTMLPreElement|null>(null);
 useEffect(()=>{if(!new URLSearchParams(window.location.search).has("frameDiagnostics"))return;const panel=document.createElement("div");panel.style.cssText="position:fixed;bottom:12px;right:12px;z-index:10000;background:#102030;color:white;padding:10px;max-width:340px;max-height:45vh;overflow:auto;font:12px monospace";const button=document.createElement("button");button.textContent="Capture rendering fault";button.onclick=()=>{capture.current=true};const pre=document.createElement("pre");pre.style.whiteSpace="pre-wrap";pre.textContent="Capture while cyan is visible.";panel.append(button,pre);document.body.append(panel);report.current=pre;return()=>{report.current=null;panel.remove()};},[]);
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
 useFrame(()=>{if(pipeline.current && new URLSearchParams(window.location.search).get("render")!=="direct")pipeline.current.render();else gl.render(scene,camera);if(capture.current){capture.current=false;const ctx=gl.getContext();const pixel=new Uint8Array(4);ctx.readPixels(Math.floor(ctx.drawingBufferWidth/2),Math.floor(ctx.drawingBufferHeight/2),1,1,ctx.RGBA,ctx.UNSIGNED_BYTE,pixel);let meshes=0,visible=0,lights=0;scene.traverse(o=>{if(o instanceof THREE.Mesh)meshes++;if(o instanceof THREE.Light)lights++});scene.traverseVisible(o=>{if(o instanceof THREE.Mesh)visible++});const c=camera as THREE.PerspectiveCamera;const data={camera:c.position.toArray(),quaternion:c.quaternion.toArray(),near:c.near,far:c.far,fov:c.fov,drawCalls:gl.info.render.calls,triangles:gl.info.render.triangles,meshes,visible,lights,fog:scene.fog instanceof THREE.Fog?{near:scene.fog.near,far:scene.fog.far,color:scene.fog.color.getHexString()}:null,centerPixel:Array.from(pixel),webglError:ctx.getError(),contextLost:ctx.isContextLost(),viewport:gl.getViewport(new THREE.Vector4()).toArray(),renderTarget:!!gl.getRenderTarget()};if(report.current)report.current.textContent=JSON.stringify(data,null,2);console.log("TOWN_FRAME_DIAGNOSTIC",data);}},1);
 return null;
}
