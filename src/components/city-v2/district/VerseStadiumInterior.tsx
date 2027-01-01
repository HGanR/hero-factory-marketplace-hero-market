'use client';

import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';

import {
  cloneStadiumExterior,
  disposeStadiumExterior
} from '../../../lib/troo-world/stadium-signage';

import {
  renovateStadium
} from '../../../lib/troo-world/stadium-renovation';

import {
  VERSE_STADIUM_ACCESS as access,
  stadiumPublicSpawn,
  stadiumPublicFloor,
  withinStadiumPublic,
  moveStadiumPublic,
  crossesStadiumPublicExit
} from '../../../lib/troo-world/verse-stadium-interior';

import {
  walkingMotion
} from '../../../lib/troo-world/verse-avatar-motion';

import {loadPlayerAvatar} from './verse-player-avatar';

type Props={
  avatarId?:string;
  cameraMode?:'first'|'third';
  onExit:()=>boolean;
  exitNotice?:string;
};

export default function VerseStadiumInterior({
  avatarId='',
  cameraMode='first',
  onExit,
  exitNotice=''
}:Props){

  const host=useRef<HTMLDivElement>(null);
  const keys=useRef(new Set<string>());
  const exitRef=useRef(onExit);

  const [status,setStatus]=useState('Loading TROOTHHERTZ Stadium…');
  const [ready,setReady]=useState(false);
  const [characterNotice,setCharacterNotice]=useState('');

  useEffect(()=>{
    exitRef.current=onExit;
  },[onExit]);

  useEffect(()=>{

    const container=host.current;
    if(!container)return;

    let disposed=false;
    let loaded=false;

    setReady(false);
    setStatus('Loading TROOTHHERTZ Stadium…');
    setCharacterNotice('');

    const abort=new AbortController();

    const scene=new THREE.Scene();
    scene.background=new THREE.Color('#101929');

    const camera=new THREE.PerspectiveCamera(
      65,1,.05,300
    );

    const renderer=new THREE.WebGLRenderer({
      antialias:true
    });

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio,1.75)
    );

    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.15;

    const canvas=renderer.domElement;
    canvas.style.touchAction='none';
    container.appendChild(canvas);

    const visitor:{
      x:number;
      z:number;
      yaw:number;
      floorHeight:number;
      cameraHeight:number;
    }=stadiumPublicSpawn();

    let yaw=visitor.yaw;
    let pitch=-.18;
    let lastFrame=0;

    let original:THREE.Object3D|undefined;
    let venue:THREE.Object3D|undefined;

    let renovation:
      ReturnType<typeof renovateStadium>|undefined;

    let avatar:
      Awaited<ReturnType<typeof loadPlayerAvatar>>|
      undefined;

    function disposeOriginal(model:THREE.Object3D){

      const geometries=new Set<THREE.BufferGeometry>();
      const materials=new Set<THREE.Material>();

      model.traverse(object=>{
        const mesh=object as THREE.Mesh;

        if(!mesh.isMesh)return;

        geometries.add(mesh.geometry);

        for(const material of (
          Array.isArray(mesh.material)
            ?mesh.material:[mesh.material]
        )){
          materials.add(material);
        }
      });

      geometries.forEach(g=>g.dispose());
      materials.forEach(m=>m.dispose());
    }

    new GLTFLoader().load(
      '/models/world-assets/stadium-elyseum.glb',

      gltf=>{

        if(disposed){
          disposeOriginal(gltf.scene);
          return;
        }

        original=gltf.scene;

        try{
          venue=cloneStadiumExterior(original);
          renovation=renovateStadium(venue);

          scene.add(venue);

          loaded=true;
          setReady(true);
          setStatus('');

        }catch{
          setStatus('The stadium interior could not be prepared.');
        }
      },

      undefined,

      ()=>{
        if(!disposed){
          setStatus('The stadium model could not be loaded.');
        }
      }
    );

    if(cameraMode==='third'&&avatarId){

      loadPlayerAvatar(avatarId,abort.signal)
        .then(character=>{

          if(disposed||abort.signal.aborted){
            character.dispose();
            return;
          }

          avatar=character;
          scene.add(character.root);

          if(!character.animated){
            setCharacterNotice(
              'Character loaded without walking animations.'
            );
          }

        }).catch(()=>{

          if(!disposed&&!abort.signal.aborted){
            setCharacterNotice(
              'Character unavailable. First-person view remains active.'
            );
          }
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

    function down(event:KeyboardEvent){

      if(!supported.has(event.code))return;

      event.preventDefault();
      event.stopPropagation();
      keys.current.add(event.code);
    }

    function up(event:KeyboardEvent){
      keys.current.delete(event.code);
    }

    function clear(){
      keys.current.clear();
    }

    window.addEventListener('keydown',down,true);
    window.addEventListener('keyup',up,true);
    window.addEventListener('blur',clear);

    let pointer:number|undefined;
    let previousX=0;
    let previousY=0;

    function pointerDown(event:PointerEvent){

      if(!event.isPrimary||event.button!==0)return;

      pointer=event.pointerId;
      previousX=event.clientX;
      previousY=event.clientY;

      canvas.setPointerCapture(event.pointerId);
    }

    function pointerMove(event:PointerEvent){

      if(event.pointerId!==pointer)return;

      yaw-=(event.clientX-previousX)*.003;

      pitch=THREE.MathUtils.clamp(
        pitch-(event.clientY-previousY)*.003,
        -1.1,1.1
      );

      previousX=event.clientX;
      previousY=event.clientY;
    }

    function pointerEnd(event:PointerEvent){
      if(event.pointerId===pointer){
        pointer=undefined;
      }
    }

    canvas.addEventListener('pointerdown',pointerDown);
    canvas.addEventListener('pointermove',pointerMove);
    canvas.addEventListener('pointerup',pointerEnd);
    canvas.addEventListener('pointercancel',pointerEnd);
    canvas.addEventListener('lostpointercapture',pointerEnd);

    renderer.setAnimationLoop((time:number)=>{

      if(disposed)return;

      const dt=lastFrame
        ?Math.min((time-lastFrame)/1000,.05)
        :0;

      lastFrame=time;

      const before={x:visitor.x,z:visitor.z};

      if(loaded){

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

        const magnitude=Math.max(
          1,Math.hypot(forward,strafe)
        );

        const distance=
          access.walkingSpeed*dt/magnitude;

        const next=moveStadiumPublic(
          visitor,
          (-Math.sin(yaw)*forward+
            Math.cos(yaw)*strafe)*distance,
          (-Math.cos(yaw)*forward-
            Math.sin(yaw)*strafe)*distance
        );

        if(crossesStadiumPublicExit(before,next)){

          keys.current.clear();

          if(exitRef.current())return;

        }else{
          visitor.x=next.x;
          visitor.z=next.z;
        }
      }

      const floor=stadiumPublicFloor(
        visitor.x,visitor.z
      );

      visitor.floorHeight=floor;
      visitor.cameraHeight=floor+access.eyeHeight;

      let following=false;

      if(avatar&&cameraMode==='third'){

        const motion=walkingMotion(
          before,visitor,yaw,false
        );

        avatar.pose(
          visitor.x,floor,visitor.z,
          motion.heading,motion.motion,dt,true
        );

        for(let distance=2.8;distance>.5;distance-=.2){

          const follow={
            x:visitor.x+Math.sin(yaw)*distance,
            z:visitor.z+Math.cos(yaw)*distance
          };

          if(!withinStadiumPublic(follow))continue;

          const clearPath=[.2,.4,.6,.8].every(t=>
            withinStadiumPublic({
              x:visitor.x+(follow.x-visitor.x)*t,
              z:visitor.z+(follow.z-visitor.z)*t
            })
          );

          if(!clearPath)continue;

          const followFloor=stadiumPublicFloor(
            follow.x,follow.z
          );

          camera.position.set(
            follow.x,followFloor+2.15,follow.z
          );

          camera.lookAt(
            visitor.x,
            floor+1.25+Math.sin(pitch)*.45,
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
          visitor.cameraHeight,
          visitor.z
        );

        camera.rotation.set(
          pitch,yaw,0,'YXZ'
        );
      }

      renderer.render(scene,camera);
    });

    return()=>{

      disposed=true;
      abort.abort();

      renderer.setAnimationLoop(null);

      keys.current.clear();
      observer.disconnect();

      window.removeEventListener('keydown',down,true);
      window.removeEventListener('keyup',up,true);
      window.removeEventListener('blur',clear);

      canvas.removeEventListener('pointerdown',pointerDown);
      canvas.removeEventListener('pointermove',pointerMove);
      canvas.removeEventListener('pointerup',pointerEnd);
      canvas.removeEventListener('pointercancel',pointerEnd);
      canvas.removeEventListener('lostpointercapture',pointerEnd);

      avatar?.dispose();

      renovation?.dispose();

      if(venue){
        scene.remove(venue);
        disposeStadiumExterior(venue);
      }

      if(original)disposeOriginal(original);

      renderer.dispose();
      canvas.remove();
    };

  },[avatarId,cameraMode]);

  return (
    <div className="absolute inset-0 z-40 overflow-hidden bg-slate-950">

      <div ref={host} className="absolute inset-0"/>

      <div className="absolute left-4 top-4 rounded-xl border border-cyan-300/30 bg-black/60 px-4 py-3 text-white backdrop-blur-xl">
        <div className="text-xs tracking-widest text-cyan-200">
          TROO-VERSE
        </div>

        <div className="font-semibold">
          TROOTHHERTZ STADIUM
        </div>

        <div className="text-xs text-slate-300">
          Public venue preview
        </div>
      </div>

      <button
        type="button"
        onClick={()=>{
          keys.current.clear();
          onExit();
        }}
        className="absolute right-4 top-4 rounded-xl border border-cyan-300/40 bg-black/70 px-4 py-3 text-sm text-white"
      >
        Exit stadium
      </button>

      {status&&(
        <div role="status" className="absolute inset-x-4 top-28 text-center text-white">
          {status}
        </div>
      )}

      {(exitNotice||characterNotice)&&(
        <div role="status" className="absolute inset-x-4 bottom-28 text-center text-amber-200">
          {exitNotice||characterNotice}
        </div>
      )}

      {ready&&(
        <div className="absolute bottom-4 left-4 grid grid-cols-3 gap-1 select-none">

          {[
            ['', ''],
            ['ArrowUp','↑'],
            ['', ''],
            ['ArrowLeft','←'],
            ['ArrowDown','↓'],
            ['ArrowRight','→']
          ].map(([code,label],index)=>code?(
            <button
              key={code}
              type="button"
              aria-label={code}
              onPointerDown={event=>{
                event.preventDefault();
                event.currentTarget.setPointerCapture(
                  event.pointerId
                );
                keys.current.add(code);
              }}
              onPointerUp={()=>keys.current.delete(code)}
              onPointerCancel={()=>keys.current.delete(code)}
              onLostPointerCapture={()=>keys.current.delete(code)}
              className="h-12 w-12 touch-none rounded-xl border border-cyan-300/30 bg-black/60 text-xl text-white backdrop-blur-xl"
            >
              {label}
            </button>
          ):<span key={index}/>)}

        </div>
      )}

    </div>
  );
}
