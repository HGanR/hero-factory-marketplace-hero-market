'use client';
import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {buildDistrict,loadDistrictMaps,type DistrictMaps} from './district-scene';
import {BLOCKS,buildingRect,currentInterior,EYE_HEIGHT,moveWalker,SPAWN,WALK_SPEED,walkingHeight} from '../../../lib/troo-world/district-layout';

type ViewState={x:number;z:number;heading:number;interior:string|null};
const startView:ViewState={x:SPAWN.x,z:SPAWN.z,heading:SPAWN.yaw,interior:null};
const supportedKeys=new Set(['w','a','s','d','q','e','arrowup','arrowdown','arrowleft','arrowright','shift']);
const controls: {label:string;key:string}[]=[{label:'Turn left',key:'q'},{label:'Walk forward',key:'w'},{label:'Turn right',key:'e'},{label:'Strafe left',key:'a'},{label:'Walk back',key:'s'},{label:'Strafe right',key:'d'}];
export default function DistrictWalkthrough(){
 const [running,setRunning]=useState(false),[loading,setLoading]=useState(false),[failed,setFailed]=useState(''),[view,setView]=useState(startView);
 const viewport=useRef<HTMLDivElement>(null),held=useRef(new Set<string>()),reset=useRef<()=>void>(()=>{});
 useEffect(()=>{
  if(!running||!viewport.current)return;
  const host=viewport.current;let renderer:THREE.WebGLRenderer|undefined,world:ReturnType<typeof buildDistrict>|undefined,maps:DistrictMaps|undefined,frame=0,observer:ResizeObserver|undefined,disposed=false,cleanupInput=()=>{};
  const keys=held.current;keys.clear();let position={x:SPAWN.x,z:SPAWN.z},yaw=SPAWN.yaw,pitch=-.012,drag=false,pointerId=-1,lastX=0,lastY=0,lastRender=0,lastUI=0,dirty=true;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(64,1,.12,260);camera.rotation.order='YXZ';
  const updateUI=()=>setView({x:position.x,z:position.z,heading:yaw,interior:currentInterior(position)?.name??null});
  const render=()=>{if(disposed||!renderer)return;camera.position.set(position.x,EYE_HEIGHT+walkingHeight(position),position.z);camera.rotation.set(pitch,yaw,0,'YXZ');renderer.render(scene,camera);dirty=false;};
  const fail=(message:string)=>{if(!disposed){keys.clear();setFailed(message);setRunning(false);}};
  setLoading(true);
  async function start(){
  try{
   maps=await loadDistrictMaps();
   if(disposed){Object.values(maps).forEach(t=>t.dispose());maps=undefined;return;}
   renderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true,preserveDrawingBuffer:false,stencil:false});
   renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.shadowMap.enabled=false;
   renderer.domElement.style.cssText='display:block;width:100%;height:100%;touch-action:none;outline:none';renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','Troo-Verse first-person street view');host.appendChild(renderer.domElement);
   world=buildDistrict(scene,maps);maps=undefined;setLoading(false);
  }catch{if(!disposed){setLoading(false);setFailed('Could not load the 3D district on this device. Your world drafts are safe.');setRunning(false);}return;}
  const canvas=renderer!.domElement;
  const resize=()=>{if(disposed||!renderer)return;const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),scale=Math.min(1,1280/w,720/h);renderer.setSize(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)),false);camera.aspect=w/h;camera.updateProjectionMatrix();dirty=true;};
  observer=new ResizeObserver(resize);observer.observe(host);resize();
  const blur=()=>{keys.clear();drag=false;pointerId=-1;};
  const down=(e:KeyboardEvent)=>{const k=e.key.toLowerCase();if(e.key==='Escape'){setRunning(false);return;}if(!supportedKeys.has(k)||e.ctrlKey||e.altKey||e.metaKey||e.target instanceof HTMLInputElement)return;e.preventDefault();keys.add(k);};
  const up=(e:KeyboardEvent)=>{keys.delete(e.key.toLowerCase());};
  const pointerDown=(e:PointerEvent)=>{if(e.button!==0||drag)return;canvas.focus();drag=true;pointerId=e.pointerId;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture(e.pointerId);};
  const pointerMove=(e:PointerEvent)=>{if(!drag||e.pointerId!==pointerId)return;yaw-=(e.clientX-lastX)*.004;pitch=THREE.MathUtils.clamp(pitch-(e.clientY-lastY)*.003,-1.05,1.05);lastX=e.clientX;lastY=e.clientY;dirty=true;};
  const pointerUp=(e:PointerEvent)=>{if(e.pointerId!==pointerId)return;drag=false;pointerId=-1;};
  const contextLost=(e:Event)=>{e.preventDefault();fail('Graphics context lost. The 3D preview has been stopped; do not reopen it if this device has experienced GPU crashes.');};
  const tick=(time:number)=>{if(disposed)return;frame=requestAnimationFrame(tick);if(document.hidden){lastRender=time;return;}
   if(time-lastRender<33)return;const dt=Math.min(.06,(time-lastRender)/1000);lastRender=time;
   const left=Number(keys.has('q')||keys.has('arrowleft')),right=Number(keys.has('e')||keys.has('arrowright'));if(left!==right){yaw+=(left-right)*dt*1.55;dirty=true;}
   const f=Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown'));const s=Number(keys.has('d'))-Number(keys.has('a'));
   if(f||s){const length=Math.hypot(f,s),speed=WALK_SPEED*(keys.has('shift')?1.65:1)*dt;const dx=(-Math.sin(yaw)*f+Math.cos(yaw)*s)/length*speed,dz=(-Math.cos(yaw)*f-Math.sin(yaw)*s)/length*speed;const next=moveWalker(position,dx,dz);if(next.x!==position.x||next.z!==position.z){position=next;dirty=true;}}
   if(dirty){try{render();}catch{fail('3D rendering stopped. Your draft is unchanged.');}if(time-lastUI>100){updateUI();lastUI=time;}}
  };
  reset.current=()=>{position={x:SPAWN.x,z:SPAWN.z};yaw=SPAWN.yaw;pitch=-.012;keys.clear();dirty=true;updateUI();canvas.focus();};
  window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',blur);document.addEventListener('visibilitychange',blur);canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointerup',pointerUp);canvas.addEventListener('pointercancel',pointerUp);canvas.addEventListener('lostpointercapture',pointerUp);canvas.addEventListener('webglcontextlost',contextLost);frame=requestAnimationFrame(tick);canvas.focus();updateUI();
  cleanupInput=()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',blur);canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointermove',pointerMove);canvas.removeEventListener('pointerup',pointerUp);canvas.removeEventListener('pointercancel',pointerUp);canvas.removeEventListener('lostpointercapture',pointerUp);canvas.removeEventListener('webglcontextlost',contextLost);};
  }
  void start();
  return()=>{disposed=true;keys.clear();reset.current=()=>{};cancelAnimationFrame(frame);observer?.disconnect();cleanupInput();world?.dispose();if(maps){Object.values(maps).forEach(t=>t.dispose());maps=undefined;}renderer?.dispose();renderer?.domElement.remove();};
 },[running]);
 const btn='rounded-lg border border-slate-500/70 bg-slate-950/75 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200';
 return <div className="space-y-3">
  <div className="relative overflow-hidden rounded-2xl border border-cyan-900/80 bg-[#0e1c26] shadow-2xl">
   <div ref={viewport} className={running?'h-[min(69vh,720px)] min-h-[340px] w-full':'hidden'}/>
   {!running&&<div className="flex min-h-72 flex-col items-center justify-center gap-4 p-5 text-center"><figure className="w-full overflow-hidden rounded-xl border border-slate-700"><img src="/troo-verse/meridian/street-review.jpg" width={1152} height={648} alt="Offline render of the actual Meridian Boulevard geometry and materials" className="aspect-video w-full object-cover"/><figcaption className="bg-slate-950/80 px-3 py-2 text-xs text-slate-300">Offline geometry render · real-time browser lighting differs</figcaption></figure><p className="text-lg font-medium text-slate-100">Explore Meridian Boulevard</p><p className="max-w-md text-sm text-slate-300">Walk the boulevard and enter TROO Exchange, TROO Works or Oak & Ivy. The view loads only when you choose to start. If this device previously experienced a GPU crash, do not start 3D on it; use the still view and district map instead.</p><button className="rounded-lg bg-cyan-300 px-5 py-3 font-semibold text-slate-950 hover:bg-cyan-200" onClick={()=>{setFailed('');setView(startView);setRunning(true);}}>Start first-person preview</button>{failed&&<p role="alert" className="max-w-md text-sm text-amber-200">{failed}</p>}</div>}
   {running&&<><div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-white/20 bg-slate-950/75 px-3 py-2 text-sm"><strong>{loading?'Loading district materials…':view.interior??'Meridian Boulevard'}</strong><p className="mt-1 text-xs text-slate-300">{loading?'Preparing textures and geometry.':view.interior?'Walk through the open entrance to exit.':'Walk to the open entrances at TROO Exchange, TROO Works or Oak & Ivy.'}</p></div><div className="absolute right-3 top-3 flex gap-2"><button className={btn} disabled={loading} onClick={()=>reset.current()}>Reset</button><button className={btn} onClick={()=>setRunning(false)}>Exit 3D</button></div></>}
  </div>
  {running&&!loading&&<div className="flex flex-wrap items-center justify-between gap-3"><div className="grid grid-cols-3 gap-1.5 sm:flex">{controls.map(c=><button key={c.key} className={`${btn} select-none touch-none`} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);held.current.add(c.key)}} onPointerUp={()=>held.current.delete(c.key)} onPointerCancel={()=>held.current.delete(c.key)} onLostPointerCapture={()=>held.current.delete(c.key)} onKeyDown={e=>{if(e.key===' '||e.key==='Enter')held.current.add(c.key)}} onKeyUp={e=>{if(e.key===' '||e.key==='Enter')held.current.delete(c.key)}} onBlur={()=>held.current.delete(c.key)}>{c.label}</button>)}</div><p className="text-xs text-slate-300">WASD to move · Q/E or drag to look · Shift to walk faster · Esc to exit</p></div>}
  <div className="grid items-start gap-4 rounded-xl border border-slate-800 bg-[#101d29] p-4 sm:grid-cols-[220px_1fr]">
   <svg viewBox="0 0 150 235" className="mx-auto max-h-60 w-full rounded-md bg-[#263a33]" role="img" aria-label="Street diagram showing player and entry to TROO Exchange"><rect x="64" y="0" width="22" height="235" fill="#424b4f"/><path d="M75 0V235" stroke="#c9b578" strokeDasharray="8 7"/><rect y="50" width="150" height="20" fill="#424b4f"/>{BLOCKS.map(b=>{const r=buildingRect(b);return <g key={b.name}><rect x={75+r.minX*1.66} y={117.5+r.minZ*1.60} width={(r.maxX-r.minX)*1.66} height={(r.maxZ-r.minZ)*1.60} rx="2" fill={b.interior?'#76d4c3':'#788b94'}/>{b.interior&&<circle cx={75+b.side*11*1.66} cy={117.5+b.z*1.60} r="2.6" fill="#f9d17c" stroke="#1c3431" strokeWidth=".8"/>}</g>})}<circle cx={75+view.x*1.66} cy={117.5+view.z*1.60} r="4.5" fill="#f9d17c" stroke="#1b262d" strokeWidth="1.5"/><path d={`M${75+view.x*1.66} ${117.5+view.z*1.60} l${-Math.sin(view.heading)*9} ${-Math.cos(view.heading)*9}`} stroke="#fff1cc" strokeWidth="2"/></svg>
   <div><h2 className="font-semibold text-slate-100">District map</h2><p className="mt-1 text-sm text-slate-300">Green buildings have open ground-floor entrances. Other buildings are exterior studies. This preview is separate from your saved planning map and does not change the live city.</p><p className="mt-3 text-sm text-slate-400">Private city study. Parked vehicles are not yet drivable. The full-body avatar and NPCs will be added after importing approved rigged models.</p></div>
  </div>
 </div>;
}
