'use client';

import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';

import {GLTFLoader} from
  'three/examples/jsm/loaders/GLTFLoader.js';

import {
  VERSE_AIRPORT_TERMINAL as T,
  airportTerminalSpawn,
  withinAirportTerminal,
  moveAirportTerminal,
  crossesAirportTerminalExit,
  nearAirportDepartureDisplay
} from '../../../lib/troo-world/verse-airport-terminal';

import {
  walkingMotion
} from '../../../lib/troo-world/verse-avatar-motion';

import {loadPlayerAvatar} from './verse-player-avatar';

import {
  createAirportTerminalShell
} from './airport-terminal-shell';

import {
  createAirportTerminalConcourse
} from './airport-terminal-concourse';

import VerseDepartures from './VerseDepartures';

type Props={
  avatarId?:string;
  cameraMode?:'first'|'third';
  onExit:()=>boolean;
  exitNotice?:string;
};

type Character=Awaited<
  ReturnType<typeof loadPlayerAvatar>
>;

function disposeScene(root:THREE.Object3D){
  const geometries=new Set<THREE.BufferGeometry>();
  const materials=new Set<THREE.Material>();

  root.traverse(object=>{
    const mesh=object as THREE.Mesh;

    if(!mesh.isMesh)return;

    geometries.add(mesh.geometry);

    for(const material of (
      Array.isArray(mesh.material)
        ?mesh.material:[mesh.material]
    ))materials.add(material);
  });

  geometries.forEach(g=>g.dispose());
  materials.forEach(m=>m.dispose());

  root.removeFromParent();
  root.clear();
}

export default function VerseAirportInterior({
  avatarId='',
  cameraMode='first',
  onExit,
  exitNotice=''
}:Props){

  const host=useRef<HTMLDivElement>(null);
  const keys=useRef(new Set<string>());
  const exitRef=useRef(onExit);

  const departureOpenRef=useRef(false);
  const nearDisplayRef=useRef(false);

  const [departuresOpen,setDeparturesOpen]=useState(false);
  const [nearDisplay,setNearDisplay]=useState(false);
  const [notice,setNotice]=useState('');

  useEffect(()=>{
    exitRef.current=onExit;
  },[onExit]);

  function openDepartures(){
    if(!nearDisplayRef.current)return;

    keys.current.clear();

    departureOpenRef.current=true;
    setDeparturesOpen(true);
  }

  function closeDepartures(){
    keys.current.clear();

    departureOpenRef.current=false;
    setDeparturesOpen(false);

    host.current?.querySelector('canvas')?.focus();
  }

  useEffect(()=>{
    const hostElement=host.current;

    if(!hostElement)return;

    const container:HTMLDivElement=hostElement;

    let disposed=false;

    let renderer:THREE.WebGLRenderer;

    try{
      renderer=new THREE.WebGLRenderer({
        antialias:true,
        powerPreference:'high-performance'
      });
    }catch{
      setNotice('Airport graphics unavailable.');
      return;
    }

    setNotice('');

    keys.current.clear();

    const controller=new AbortController();

    const scene=new THREE.Scene();

    const hour=new Date().getHours();
    const day=hour>=6&&hour<19;

    scene.background=new THREE.Color(
      day?'#9fbfd3':'#101d32'
    );

    const camera=new THREE.PerspectiveCamera(
      68,1,.05,500
    );

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio||1,1.75)
    );

    renderer.outputColorSpace=THREE.SRGBColorSpace;

    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.15;

    const canvas=renderer.domElement;

    canvas.tabIndex=0;
    canvas.style.width='100%';
    canvas.style.height='100%';
    canvas.style.touchAction='none';

    container.appendChild(canvas);

    // Architectural shell and passenger furnishings.
    const shell=createAirportTerminalShell();

    scene.add(shell);

    const concourse=createAirportTerminalConcourse();

    scene.add(concourse.group);

    // Soft professional interior lighting.
    scene.add(new THREE.HemisphereLight(
      '#e3f3ff','#506474',2.1
    ));

    const fill=new THREE.DirectionalLight(
      '#eefaff',1.8
    );

    fill.position.set(0,10,-130);

    scene.add(fill);

    const daylight=new THREE.DirectionalLight(
      day?'#fff2d8':'#6384c5',
      day?1.4:.45
    );

    daylight.position.set(25,20,-185);

    scene.add(daylight);

    // Ground beneath the original runway and apron.
    const terrain=new THREE.Mesh(
      new THREE.PlaneGeometry(340,140),
      new THREE.MeshStandardMaterial({
        color:'#55676b',
        roughness:1
      })
    );

    terrain.rotation.x=-Math.PI/2;
    terrain.position.set(0,.025,-161);

    scene.add(terrain);

    // Reuse authentic airport runway and apron
    // surfaces for the interior window outlook.
    void fetch(
      '/troo-verse/expansion-detail/airport.glb',
      {signal:controller.signal}
    ).then(async response=>{
      if(!response.ok)
        throw Error('Airport outlook unavailable.');

      const bytes=await response.arrayBuffer();

      if(bytes.byteLength>2*1024*1024)
        throw Error('Airport outlook exceeds budget.');

      return new GLTFLoader().parseAsync(bytes,'');
    }).then(gltf=>{
      const model=gltf.scene;

      if(disposed||controller.signal.aborted){
        disposeScene(model);
        return;
      }

      const exteriorMaterials=new Set([
        'runway','taxi','apron',
        'white_mark','yellow_mark','tower'
      ]);

      model.traverse(object=>{
        const mesh=object as THREE.Mesh;

        if(!mesh.isMesh)return;

        mesh.visible=
          !Array.isArray(mesh.material)&&
          exteriorMaterials.has(mesh.material.name);
      });

      scene.add(model);

    }).catch(()=>{
      // Retain the functional interior and ground
      // if the optional window outlook fails.
    });

    let avatar:Character|undefined;

    if(cameraMode==='third'&&avatarId){
      void loadPlayerAvatar(
        avatarId,controller.signal
      ).then(character=>{
        if(disposed||controller.signal.aborted){
          character.dispose();
          return;
        }

        avatar=character;

        scene.add(character.root);

        if(!character.animated){
          setNotice(
            'Character loaded without walking animations.'
          );
        }

      }).catch(()=>{
        if(!disposed&&!controller.signal.aborted){
          setNotice(
            'Character unavailable. First-person view remains active.'
          );
        }
      });
    }

    const spawn=airportTerminalSpawn();

    let visitor={
      x:Number(spawn.x),
      z:Number(spawn.z)
    };

    let yaw=Number(spawn.yaw);
    let pitch=0;

    let lastTime=0;
    let dragging=false;
    let pointerId=-1;
    let startX=0;
    let startY=0;
    let lastX=0;
    let lastY=0;
    let dragged=false;

    let wasNear=false;

    const ray=new THREE.Raycaster();

    function selectDepartures(){
      if(!nearAirportDepartureDisplay(visitor))
        return;

      keys.current.clear();

      departureOpenRef.current=true;

      setDeparturesOpen(true);
    }

    function resize(){
      const width=Math.max(container.clientWidth,1);
      const height=Math.max(container.clientHeight,1);

      camera.aspect=width/height;
      camera.updateProjectionMatrix();

      renderer.setSize(width,height,false);
    }

    const observer=new ResizeObserver(resize);

    observer.observe(container);

    resize();

    const walkingKeys=new Set([
      'w','a','s','d',
      'arrowup','arrowdown',
      'arrowleft','arrowright',
      'q','e','shift'
    ]);

    function down(event:KeyboardEvent){
      if(departureOpenRef.current){
        if(event.key==='Escape'){
          event.preventDefault();

          departureOpenRef.current=false;

          setDeparturesOpen(false);

          canvas.focus();
        }

        return;
      }

      const key=event.key.toLowerCase();

      if(!walkingKeys.has(key))return;

      event.preventDefault();
      event.stopImmediatePropagation();

      if(key==='e'){
        if(!event.repeat)selectDepartures();
        return;
      }

      keys.current.add(key);
    }

    function up(event:KeyboardEvent){
      const key=event.key.toLowerCase();

      keys.current.delete(key);

      if(walkingKeys.has(key)){
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }

    function blur(){
      keys.current.clear();
    }

    function pointerDown(event:PointerEvent){
      if(departureOpenRef.current)return;

      if(event.button!==0)return;

      dragging=true;
      dragged=false;
      pointerId=event.pointerId;

      startX=lastX=event.clientX;
      startY=lastY=event.clientY;

      canvas.setPointerCapture(pointerId);
      canvas.focus();
    }

    function pointerMove(event:PointerEvent){
      if(!dragging||event.pointerId!==pointerId)
        return;

      if(Math.hypot(
        event.clientX-startX,
        event.clientY-startY
      )>5)dragged=true;

      if(dragged){
        yaw-=(event.clientX-lastX)*.004;

        pitch=Math.max(-.9,Math.min(
          .9,
          pitch-(event.clientY-lastY)*.004
        ));
      }

      lastX=event.clientX;
      lastY=event.clientY;
    }

    function pointerUp(event:PointerEvent){
      if(event.pointerId!==pointerId)return;

      dragging=false;
      pointerId=-1;

      if(
        dragged||
        departureOpenRef.current||
        !nearAirportDepartureDisplay(visitor)
      )return;

      const bounds=canvas.getBoundingClientRect();

      ray.setFromCamera(
        new THREE.Vector2(
          (event.clientX-bounds.left)/bounds.width*2-1,
          -(event.clientY-bounds.top)/bounds.height*2+1
        ),
        camera
      );

      if(ray.intersectObject(
        concourse.display
      ).length>0)selectDepartures();
    }

    function cancelPointer(){
      dragging=false;
      pointerId=-1;
      keys.current.clear();
    }

    window.addEventListener('keydown',down,true);
    window.addEventListener('keyup',up,true);
    window.addEventListener('blur',blur);

    document.addEventListener(
      'visibilitychange',blur
    );

    canvas.addEventListener(
      'pointerdown',pointerDown
    );

    canvas.addEventListener(
      'pointermove',pointerMove
    );

    canvas.addEventListener(
      'pointerup',pointerUp
    );

    canvas.addEventListener(
      'pointercancel',cancelPointer
    );

    canvas.addEventListener(
      'lostpointercapture',cancelPointer
    );

    function followClear(x:number,z:number){
      for(let i=1;i<=10;i++){
        const fraction=i/10;

        if(!withinAirportTerminal({
          x:visitor.x+(x-visitor.x)*fraction,
          z:visitor.z+(z-visitor.z)*fraction
        },.18))return false;
      }

      return true;
    }

    renderer.setAnimationLoop((time:number)=>{
      if(disposed)return;

      const dt=lastTime
        ?Math.min(.04,(time-lastTime)/1000)
        :0;

      lastTime=time;

      const held=keys.current;
      const before={...visitor};

      if(!departureOpenRef.current){

        yaw+=(
          Number(held.has('arrowleft'))-
          Number(held.has('arrowright'))
        )*1.8*dt;

        const forward=
          Number(
            held.has('w')||held.has('arrowup')
          )-
          Number(
            held.has('s')||held.has('arrowdown')
          );

        const strafe=
          Number(held.has('d'))-
          Number(held.has('a'));

        const distance=
          T.walkingSpeed*dt/
          Math.max(1,Math.hypot(forward,strafe));

        const dx=(
          -Math.sin(yaw)*forward+
          Math.cos(yaw)*strafe
        )*distance;

        const dz=(
          -Math.cos(yaw)*forward-
          Math.sin(yaw)*strafe
        )*distance;

        const next=moveAirportTerminal(
          visitor,dx,dz
        );

        if(crossesAirportTerminalExit(
          visitor,next
        )){
          held.clear();

          if(exitRef.current())return;
        }else{
          visitor=next;
        }
      }

      const near=nearAirportDepartureDisplay(visitor);

      nearDisplayRef.current=near;

      if(near!==wasNear){
        wasNear=near;
        setNearDisplay(near);
      }

      let following=false;

      if(avatar&&cameraMode==='third'){
        const motion=walkingMotion(
          before,visitor,yaw,false
        );

        avatar.pose(
          visitor.x,
          T.floorHeight,
          visitor.z,
          motion.heading,
          motion.motion,
          dt,true
        );

        for(let distance=2.8;
          distance>.65;
          distance-=.15){

          const x=visitor.x+
            Math.sin(yaw)*distance;

          const z=visitor.z+
            Math.cos(yaw)*distance;

          if(!followClear(x,z))continue;

          camera.position.set(
            x,T.floorHeight+2.15,z
          );

          camera.lookAt(
            visitor.x,
            T.floorHeight+1.35+
              Math.sin(pitch)*.5,
            visitor.z
          );

          following=true;

          break;
        }

        avatar.root.visible=following;
      }

      if(!following){
        camera.position.set(
          visitor.x,
          T.floorHeight+T.eyeHeight,
          visitor.z
        );

        camera.rotation.order='YXZ';
        camera.rotation.set(pitch,yaw,0);
      }

      renderer.render(scene,camera);
    });

    canvas.focus();

    return ()=>{
      disposed=true;

      controller.abort();

      keys.current.clear();

      renderer.setAnimationLoop(null);

      observer.disconnect();

      window.removeEventListener(
        'keydown',down,true
      );

      window.removeEventListener(
        'keyup',up,true
      );

      window.removeEventListener(
        'blur',blur
      );

      document.removeEventListener(
        'visibilitychange',blur
      );

      canvas.removeEventListener(
        'pointerdown',pointerDown
      );

      canvas.removeEventListener(
        'pointermove',pointerMove
      );

      canvas.removeEventListener(
        'pointerup',pointerUp
      );

      canvas.removeEventListener(
        'pointercancel',cancelPointer
      );

      canvas.removeEventListener(
        'lostpointercapture',cancelPointer
      );

      avatar?.dispose();

      concourse.dispose();

      disposeScene(scene);

      renderer.dispose();

      canvas.remove();

      nearDisplayRef.current=false;
      departureOpenRef.current=false;
    };

  },[avatarId,cameraMode]);

  const button=
    'rounded-lg border border-cyan-700 bg-slate-950/85 px-3 py-2 text-sm text-cyan-100 hover:border-cyan-300';

  function direction(key:string,label:string){
    return <button
      type="button"
      className={button+' min-w-12 touch-none'}
      aria-label={label}
      onPointerDown={event=>{
        event.preventDefault();

        event.currentTarget.setPointerCapture(
          event.pointerId
        );

        keys.current.add(key);
      }}
      onPointerUp={()=>keys.current.delete(key)}
      onPointerCancel={()=>keys.current.delete(key)}
      onLostPointerCapture={()=>keys.current.delete(key)}
    >
      {label}
    </button>;
  }

  return <div className="relative h-full w-full overflow-hidden bg-slate-950 text-white">

    <div ref={host} className="absolute inset-0"/>

    <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 bg-slate-950/75 p-3 backdrop-blur-md">

      <strong className="text-cyan-100">
        TROO AIRPORT
      </strong>

      <button
        type="button"
        className={button}
        onClick={()=>{
          keys.current.clear();
          exitRef.current();
        }}
      >
        Exit terminal
      </button>

    </div>

    {(notice||exitNotice)&&<div
      role="status"
      className="absolute left-3 top-20 max-w-sm rounded-lg bg-slate-950/85 p-3 text-xs"
    >
      {exitNotice||notice}
    </div>}

    {!departuresOpen&&<div className="absolute bottom-4 left-4 flex flex-col items-center gap-1">

      {direction('arrowup','↑')}

      <div className="flex gap-1">
        {direction('arrowleft','←')}
        {direction('arrowdown','↓')}
        {direction('arrowright','→')}
      </div>

    </div>}

    {!departuresOpen&&nearDisplay&&<button
      type="button"
      className="absolute bottom-4 right-4 rounded-xl border border-cyan-300 bg-slate-950/85 px-4 py-3 font-semibold text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,.3)]"
      onClick={openDepartures}
    >
      View departures · E
    </button>}

    {departuresOpen&&<div
      role="dialog"
      aria-modal="true"
      aria-label="Airport departure schedule"
      className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/55 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-cyan-500/60 bg-slate-950/95 p-5 shadow-xl backdrop-blur-xl">

        <div className="mb-4 flex justify-end">
          <button
            type="button"
            className={button}
            onClick={closeDepartures}
          >
            Close
          </button>
        </div>

        <VerseDepartures canEdit={false}/>

      </div>
    </div>}

  </div>;
}
