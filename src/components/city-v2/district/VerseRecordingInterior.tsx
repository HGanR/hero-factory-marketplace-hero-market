'use client';

import {
 lazy,Suspense,useCallback,useEffect,useRef,useState
} from 'react';

import * as THREE from 'three';

import {GLTFLoader} from
 'three/examples/jsm/loaders/GLTFLoader.js';

import StudioReservations,{
 studioCanUse,useStudioAvailability
} from '../../green-terrain/StudioReservations';

import {
 RECORDING_INTERIOR_MODEL,
 recordingInteriorEntry,
 createRecordingInteriorNavigation
} from '../../../lib/troo-world/verse-recording-interior';

import {
 names,type Near,type Station
} from '../../../lib/troo-world/studio-v9-interactions';

import {walkingMotion} from
 '../../../lib/troo-world/verse-avatar-motion';

import {loadPlayerAvatar} from './verse-player-avatar';

const Workbench=lazy(
 ()=>import('../../green-terrain/StudioWorkbench')
);

type Props={
 avatarId?:string;
 cameraMode?:'first'|'third';
 onExit:()=>boolean;
 exitNotice?:string;
};

type Panel='reservations'|Station|null;

export default function VerseRecordingInterior({
 avatarId='',
 cameraMode='first',
 onExit,
 exitNotice=''
}:Props){

 const host=useRef<HTMLDivElement>(null);
 const keys=useRef(new Set<string>());
 const nearRef=useRef<Near>(null);
 const panelRef=useRef<Panel>(null);
 const generation=useRef(0);

 const [near,setNear]=useState<Near>(null);
 const [panel,setPanel]=useState<Panel>(null);
 const [station,setStation]=useState<Station>('keys');
 const [workbenchLoaded,setWorkbenchLoaded]=useState(false);
 const [ready,setReady]=useState(false);
 const [status,setStatus]=useState('Loading TROO Studio…');
 const [floor,setFloor]=useState(1);

 const {availability,refresh,current}=
  useStudioAvailability('recording');

 const close=useCallback(()=>{
  generation.current++;
  panelRef.current=null;
  setPanel(null);
  keys.current.clear();
 },[]);

 const book=useCallback(()=>{
  if(panelRef.current)return;
  generation.current++;
  keys.current.clear();
  panelRef.current='reservations';
  setPanel('reservations');
  void refresh();
 },[refresh]);

 const enter=useCallback(async(value:Station)=>{
  if(panelRef.current||nearRef.current!==value)return;

  const request=++generation.current;
  const access=await refresh();

  if(request!==generation.current||
     panelRef.current||
     nearRef.current!==value||
     !studioCanUse(access)||
     !studioCanUse(current.current))return;

  keys.current.clear();
  panelRef.current=value;
  setStation(value);
  setWorkbenchLoaded(true);
  setPanel(value);
 },[refresh,current]);

 useEffect(()=>{
  if(panel&&panel!=='reservations'&&
     !studioCanUse(availability))close();
 },[panel,availability,close]);

 useEffect(()=>()=>{generation.current++},[]);

 useEffect(()=>{

  const container=host.current;
  if(!container)return;

  let disposed=false;
  let loaded=false;

  const controller=new AbortController();
  const scene=new THREE.Scene();

  scene.background=new THREE.Color('#101421');

  const camera=new THREE.PerspectiveCamera(
   65,1,.05,100
  );

  const renderer=new THREE.WebGLRenderer({
   antialias:true,
   alpha:false
  });

  renderer.setPixelRatio(
   Math.min(window.devicePixelRatio,1.75)
  );

  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.15;

  container.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(
   '#e6edff','#42304e',2
  ));

  for(const height of [2.8,7,11.2]){
   const light=new THREE.PointLight(
    '#e3dcff',30,20,2
   );
   light.position.set(0,height,0);
   scene.add(light);
  }

  let building:THREE.Object3D|undefined;

  let avatar:
   Awaited<ReturnType<typeof loadPlayerAvatar>>
   |undefined;

  const nav=createRecordingInteriorNavigation(
   ()=>building,
   ()=>studioCanUse(current.current)
  );

  const entry=recordingInteriorEntry();

  let position:[number,number,number]=
   [...entry.position];

  let yaw=Math.atan2(
   entry.position[0]-entry.lookAt[0],
   entry.position[2]-entry.lookAt[2]
  );

  let pitch=0;
  let lastFrame=0;
  let lastFloor=1;

  function release(model:THREE.Object3D){
   const geometries=new Set<THREE.BufferGeometry>();
   const materials=new Set<THREE.Material>();
   const textures=new Set<THREE.Texture>();

   model.traverse(object=>{
    const mesh=object as THREE.Mesh;
    if(!mesh.isMesh)return;

    geometries.add(mesh.geometry);

    for(const material of (
     Array.isArray(mesh.material)
      ?mesh.material:[mesh.material]
    )){
     materials.add(material);

     for(const value of Object.values(material)){
      if(value instanceof THREE.Texture)
       textures.add(value);
     }
    }
   });

   textures.forEach(t=>t.dispose());
   materials.forEach(m=>m.dispose());
   geometries.forEach(g=>g.dispose());
  }

  setReady(false);
  setStatus('Loading TROO Studio…');

  new GLTFLoader().load(
   RECORDING_INTERIOR_MODEL,
   gltf=>{
    if(disposed){
     release(gltf.scene);
     return;
    }

    building=gltf.scene;

    // Preserve emissive materials while limiting
    // the number of imported active light sources.
    let lights=0;

    building.traverse(object=>{
     if(object instanceof THREE.Light){
      object.castShadow=false;
      object.visible=++lights<=8;
     }
    });

    nav.prepare(building);
    scene.add(building);

    loaded=true;
    setReady(true);
    setStatus('');
   },
   undefined,
   ()=>{
    if(!disposed)
     setStatus('Recording Studio could not be loaded.');
   }
  );

  if(cameraMode==='third'&&avatarId){
   loadPlayerAvatar(
    avatarId,controller.signal
   ).then(character=>{
    if(disposed||controller.signal.aborted){
     character.dispose();
     return;
    }

    avatar=character;
    scene.add(character.root);
   }).catch(()=>{
    if(!disposed)
     setStatus('Character unavailable. First-person view active.');
   });
  }

  function resize(){
   const width=Math.max(container!.clientWidth,1);
   const height=Math.max(container!.clientHeight,1);

   renderer.setSize(width,height);
   camera.aspect=width/height;
   camera.updateProjectionMatrix();
  }

  const observer=new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const supported=new Set([
   'KeyW','KeyA','KeyS','KeyD',
   'ArrowUp','ArrowDown',
   'ArrowLeft','ArrowRight'
  ]);

  function keyDown(event:KeyboardEvent){
   if(panelRef.current)return;

   if(event.target instanceof HTMLElement&&
      (/^(INPUT|TEXTAREA|SELECT)$/.test(
       event.target.tagName
      )||event.target.isContentEditable))return;

   if(event.code==='KeyE'){
    event.preventDefault();
    event.stopImmediatePropagation();

    if(!event.repeat){
     const station=nearRef.current;
     if(station==='reception')book();
     else if(station)void enter(station);
    }
    return;
   }

   if(!supported.has(event.code))return;

   event.preventDefault();
   event.stopImmediatePropagation();
   keys.current.add(event.code);
  }

  function keyUp(event:KeyboardEvent){
   keys.current.delete(event.code);
  }

  function clearKeys(){
   keys.current.clear();
  }

  window.addEventListener('keydown',keyDown,true);
  window.addEventListener('keyup',keyUp,true);
  window.addEventListener('blur',clearKeys);

  const canvas=renderer.domElement;
  canvas.style.touchAction='none';

  let pointer:number|undefined;
  let previousX=0;
  let previousY=0;

  function pointerDown(event:PointerEvent){
   if(panelRef.current||!event.isPrimary||
      event.button!==0)return;

   pointer=event.pointerId;
   previousX=event.clientX;
   previousY=event.clientY;

   canvas.setPointerCapture(pointer);
  }

  function pointerMove(event:PointerEvent){
   if(pointer!==event.pointerId||
      panelRef.current)return;

   yaw-=(event.clientX-previousX)*.003;

   pitch=THREE.MathUtils.clamp(
    pitch-(event.clientY-previousY)*.003,
    -.85,.85
   );

   previousX=event.clientX;
   previousY=event.clientY;
  }

  function pointerEnd(event:PointerEvent){
   if(pointer===event.pointerId)
    pointer=undefined;
  }

  canvas.addEventListener('pointerdown',pointerDown);
  canvas.addEventListener('pointermove',pointerMove);
  canvas.addEventListener('pointerup',pointerEnd);
  canvas.addEventListener('pointercancel',pointerEnd);

  const ray=new THREE.Raycaster();

  renderer.setAnimationLoop((time:number)=>{
   if(disposed)return;

   const dt=lastFrame
    ?Math.min((time-lastFrame)/1000,.05):0;

   lastFrame=time;

   const before={
    x:position[0],z:position[2]
   };

   if(loaded&&!panelRef.current){
    const held=keys.current;

    const forward=
     Number(held.has('KeyW')||held.has('ArrowUp'))-
     Number(held.has('KeyS')||held.has('ArrowDown'));

    const strafe=
     Number(held.has('KeyD'))-
     Number(held.has('KeyA'));

    yaw+=(
     Number(held.has('ArrowLeft'))-
     Number(held.has('ArrowRight'))
    )*dt*1.8;

    const distance=3.2*dt/
     Math.max(1,Math.hypot(forward,strafe));

    if(forward||strafe){
     position=nav.move(position,[
      position[0]+(
       -Math.sin(yaw)*forward+
       Math.cos(yaw)*strafe
      )*distance,
      position[1],
      position[2]+(
       -Math.cos(yaw)*forward-
       Math.sin(yaw)*strafe
      )*distance
     ]);
    }

    const next=nav.station(position);

    if(next!==nearRef.current){
     nearRef.current=next;
     setNear(next);
    }

    const level=Math.max(1,Math.min(
     3,Math.floor((position[1]-1.7+.3)/4.2)+1
    ));

    if(level!==lastFloor){
     lastFloor=level;
     setFloor(level);
    }
   }

   let following=false;

   if(avatar&&cameraMode==='third'&&loaded){
    const motion=walkingMotion(
     before,
     {x:position[0],z:position[2]},
     yaw,false
    );

    avatar.pose(
     position[0],position[1]-1.7,position[2],
     motion.heading,motion.motion,dt,true
    );

    const origin=new THREE.Vector3(
     position[0],position[1],position[2]
    );

    const direction=new THREE.Vector3(
     Math.sin(yaw),.18,Math.cos(yaw)
    ).normalize();

    ray.set(origin,direction);
    ray.far=2.2;

    const obstruction=building
     ?ray.intersectObject(building,true)[0]
     :undefined;

    const distance=Math.min(
     1.9,(obstruction?.distance??2.2)-.2
    );

    if(distance>.45){
     camera.position.copy(origin)
      .addScaledVector(direction,distance);

     camera.lookAt(
      position[0],
      position[1]-.35+Math.sin(pitch)*.4,
      position[2]
     );

     following=true;
    }

    avatar.root.visible=following;
   }

   if(!following){
    camera.position.set(...position);
    camera.rotation.set(pitch,yaw,0,'YXZ');
   }

   renderer.render(scene,camera);
  });

  return ()=>{
   disposed=true;
   generation.current++;
   controller.abort();
   keys.current.clear();
   renderer.setAnimationLoop(null);
   observer.disconnect();

   window.removeEventListener('keydown',keyDown,true);
   window.removeEventListener('keyup',keyUp,true);
   window.removeEventListener('blur',clearKeys);

   canvas.removeEventListener('pointerdown',pointerDown);
   canvas.removeEventListener('pointermove',pointerMove);
   canvas.removeEventListener('pointerup',pointerEnd);
   canvas.removeEventListener('pointercancel',pointerEnd);

   avatar?.dispose();

   if(building)release(building);

   renderer.dispose();
   canvas.remove();
  };

 },[avatarId,cameraMode,current,book,enter]);

 const control=
  'rounded-xl border border-cyan-300/40 bg-slate-950/80 px-4 py-2 text-white backdrop-blur-xl';

 return (
  <div className="absolute inset-0 z-40 overflow-hidden bg-slate-950 text-white">

   <div ref={host} className="absolute inset-0"/>

   <header className="absolute left-4 top-4 rounded-xl border border-violet-400/40 bg-black/60 p-4 backdrop-blur-xl">
    <div className="text-xs tracking-widest text-cyan-300">
     TROO VERSE
    </div>
    <div className="text-lg font-semibold">
     TROO RECORDING STUDIO
    </div>
    <div className="text-sm text-slate-300">
     Floor {floor}
    </div>
   </header>

   <button
    className={'absolute right-4 top-4 '+control}
    onClick={()=>{
     close();
     onExit();
    }}
   >
    Exit building
   </button>

   {(status||exitNotice)&&(
    <div role="status" className="absolute inset-x-4 top-28 text-center">
     {exitNotice||status}
    </div>
   )}

   {ready&&!panel&&near&&(
    <section className="absolute bottom-24 left-1/2 w-[min(400px,90%)] -translate-x-1/2 rounded-2xl border border-cyan-300/40 bg-slate-950/90 p-4 text-center backdrop-blur-xl">

     <h2 className="font-semibold">{names[near]}</h2>

     {near==='reception'?(
      <>
       <p className="my-2 text-sm text-slate-300">
        Welcome to TROO Studio. Verified availability
        is required to access the upper floors.
       </p>
       <button className={control} onClick={book}>
        Reserve a session · E
       </button>
      </>
     ):studioCanUse(availability)?(
      <button
       className={'mt-3 '+control}
       onClick={()=>void enter(near)}
      >
       Open workstation · E
      </button>
     ):(
      <>
       <p className="my-2 text-sm text-amber-200">
        Equipment unavailable until access is verified.
       </p>
       <button className={control} onClick={book}>
        View reservations
       </button>
      </>
     )}
    </section>
   )}

   {ready&&!panel&&(
    <div className="absolute bottom-4 left-4 grid grid-cols-3 gap-1 select-none">
     {[
      ['', ''],['ArrowUp','↑'],['',''],
      ['ArrowLeft','←'],['ArrowDown','↓'],
      ['ArrowRight','→']
     ].map(([code,label],i)=>code?(
      <button
       key={code}
       aria-label={code}
       className="h-12 w-12 touch-none rounded-xl border border-cyan-300/40 bg-black/60 text-xl"
       onPointerDown={e=>{
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        keys.current.add(code);
       }}
       onPointerUp={()=>keys.current.delete(code)}
       onPointerCancel={()=>keys.current.delete(code)}
       onLostPointerCapture={()=>keys.current.delete(code)}
      >
       {label}
      </button>
     ):<span key={i}/>)}
    </div>
   )}

   {panel==='reservations'&&(
    <div className="absolute inset-0 z-50 bg-black/40">
     <StudioReservations
      studio="recording"
      availability={availability}
      refresh={refresh}
      onClose={close}
     />
    </div>
   )}

   {workbenchLoaded&&(
    <div className="pointer-events-none absolute inset-0 z-50">
     <Suspense fallback={
      panel&&panel!=='reservations'?(
       <button
        className={'pointer-events-auto absolute left-1/2 top-1/2 '+control}
        onClick={close}
       >
        Loading workstation… Return
       </button>
      ):null
     }>
      <Workbench
       station={station}
       open={panel!==null&&
        panel!=='reservations'&&
        studioCanUse(availability)}
       onClose={close}
      />
     </Suspense>
    </div>
   )}

  </div>
 );
}
