'use client';

import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from
  'three/examples/jsm/loaders/GLTFLoader.js';

import {
  SMART_TRUST_RECEPTION as reception,
  SMART_TRUST_WORKSTATION as workstation,
  smartTrustReceptionSpawn,
  withinSmartTrustReception,
  withinSmartTrustWorkstationReach,
  moveSmartTrustReception,
  crossesSmartTrustReceptionExit
} from '../../../lib/troo-world/verse-smart-trust-interior';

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

export default function VerseSmartTrustInterior({
  avatarId='',
  cameraMode='first',
  onExit,
  exitNotice=''
}:Props){

  const host=useRef<HTMLDivElement>(null);
  const keys=useRef(new Set<string>());
  const exitRef=useRef(onExit);
  const [status,setStatus]=useState('Loading Smart Trust HQ…');
  const [characterNotice,setCharacterNotice]=useState('');
  const [ready,setReady]=useState(false);
  const [workstationOpen,setWorkstationOpen]=useState(false);
  const workstationOpenRef=useRef(false);

  function closeWorkstation(){
    workstationOpenRef.current=false;
    setWorkstationOpen(false);
    keys.current.clear();
  }

  useEffect(()=>{
    exitRef.current=onExit;
  },[onExit]);

  useEffect(()=>{

    const container=host.current;
    if(!container)return;

    let disposed=false;
    let loaded=false;

    setReady(false);
    workstationOpenRef.current=false;
    setWorkstationOpen(false);
    setStatus('Loading Smart Trust HQ…');
    setCharacterNotice('');

    const controller=new AbortController();

    const scene=new THREE.Scene();
    scene.background=new THREE.Color('#10141c');

    const camera=new THREE.PerspectiveCamera(
      65,1,.05,160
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
    renderer.toneMappingExposure=1.2;

    container.appendChild(renderer.domElement);

    const ambient=new THREE.HemisphereLight(
      '#e4eaff','#53452c',2.1
    );

    scene.add(ambient);

    const receptionLight=new THREE.PointLight(
      '#ffe4b0',24,16,2
    );

    receptionLight.position.set(68,3.5,-63);
    scene.add(receptionLight);

    const visitor:{
      x:number;
      z:number;
      yaw:number;
      floorHeight:number;
      cameraHeight:number;
    }=smartTrustReceptionSpawn();

    let yaw=visitor.yaw;
    let pitch=0;
    let lastFrame=0;

    let building:THREE.Object3D|undefined;
    let furnishings:THREE.Group|undefined;

    let avatar:
      Awaited<ReturnType<typeof loadPlayerAvatar>>
      |undefined;

    function disposeModel(model:THREE.Object3D){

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
            if(value instanceof THREE.Texture){
              textures.add(value as THREE.Texture);
            }
          }
        }
      });

      textures.forEach(texture=>texture.dispose());
      materials.forEach(material=>material.dispose());
      geometries.forEach(geometry=>geometry.dispose());
    }

    function createReceptionWorkstation(){

      const group=new THREE.Group();

      group.name='Smart Trust Reception Workstation';

      const x=workstation.centerX;
      const z=workstation.centerZ;
      const floor=reception.floorHeight;

      const charcoal=new THREE.MeshStandardMaterial({
        color:'#18212b',
        roughness:.38,
        metalness:.3
      });

      const gold=new THREE.MeshStandardMaterial({
        color:'#c8a46a',
        roughness:.32,
        metalness:.65
      });

      const desktop=new THREE.MeshStandardMaterial({
        color:'#303740',
        roughness:.23,
        metalness:.15
      });

      const glow=new THREE.MeshBasicMaterial({
        color:'#ffd68a',
        toneMapped:false
      });

      function box(
        name:string,
        width:number,
        height:number,
        depth:number,
        px:number,
        py:number,
        pz:number,
        material:THREE.Material
      ){
        const mesh=new THREE.Mesh(
          new THREE.BoxGeometry(width,height,depth),
          material
        );

        mesh.name=name;
        mesh.position.set(px,py,pz);
        group.add(mesh);

        return mesh;
      }

      box(
        'Reception desk cabinet',
        workstation.depth-.06,.92,
        workstation.width-.08,
        x,floor+.46,z,charcoal
      );

      box(
        'Reception desktop',
        workstation.depth,.12,
        workstation.width,
        x,floor+.98,z,desktop
      );

      box(
        'Brushed gold base',
        workstation.depth-.04,.10,
        workstation.width-.05,
        x,floor+.05,z,gold
      );

      const front=x-workstation.depth/2;

      box(
        'Illuminated reception accent',
        .012,.018,workstation.width-.12,
        front+.006,floor+.86,z,glow
      );

      function display(
        name:string,
        heading:string,
        detail:string,
        width:number,
        height:number,
        px:number,
        py:number,
        pz:number
      ){
        const surface=document.createElement('canvas');

        surface.width=1024;
        surface.height=256;

        const ctx=surface.getContext('2d');

        if(!ctx)return;

        ctx.fillStyle='#101820';
        ctx.fillRect(0,0,1024,256);

        ctx.strokeStyle='#c8a46a';
        ctx.lineWidth=5;
        ctx.strokeRect(10,10,1004,236);

        ctx.textAlign='center';

        ctx.fillStyle='#f5d79f';
        ctx.font='600 64px Arial';
        ctx.fillText(heading,512,110);

        ctx.fillStyle='#d4dce5';
        ctx.font='36px Arial';
        ctx.fillText(detail,512,184);

        const texture=new THREE.CanvasTexture(surface);
        texture.colorSpace=THREE.SRGBColorSpace;

        const panel=new THREE.Mesh(
          new THREE.PlaneGeometry(width,height),
          new THREE.MeshBasicMaterial({
            map:texture,
            toneMapped:false
          })
        );

        panel.name=name;
        panel.rotation.y=-Math.PI/2;
        panel.position.set(px,py,pz);

        group.add(panel);
      }

      display(
        'Smart Trust illuminated branding',
        'SMART TRUST',
        'HEADQUARTERS',
        1.85,.46,
        front+.028,floor+.52,z
      );

      box(
        'Workstation monitor base',
        .29,.035,.42,
        x,floor+1.06,z,charcoal
      );

      box(
        'Workstation monitor support',
        .07,.19,.09,
        x,floor+1.17,z,gold
      );

      box(
        'Workstation monitor enclosure',
        .08,.42,.94,
        x,floor+1.45,z,charcoal
      );

      display(
        'Jarva workstation display',
        'JARVA',
        'TRUST & FAMILY OFFICE',
        .90,.38,
        x-.042,floor+1.45,z
      );

      const accent=new THREE.PointLight(
        '#ffd6a0',7,5,2
      );

      accent.position.set(
        x-.7,floor+2.1,z
      );

      group.add(accent);

      return group;
    }

    new GLTFLoader().load(
      '/troo-verse/expansion-lod-v2/smart-trust.glb',

      gltf=>{

        if(disposed){
          disposeModel(gltf.scene);
          return;
        }

        building=gltf.scene;
        scene.add(building);

        furnishings=createReceptionWorkstation();
        scene.add(furnishings);

        loaded=true;
        setReady(true);
        setStatus('');
      },

      undefined,

      ()=>{
        if(!disposed){
          setStatus(
            'Smart Trust HQ could not be loaded.'
          );
        }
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

        if(!character.animated){
          setCharacterNotice(
            'Character loaded without walking animations.'
          );
        }

      }).catch(()=>{
        if(!disposed&&!controller.signal.aborted){
          setCharacterNotice(
            'Character unavailable. First-person view remains active.'
          );
        }
      });
    }

    function resize(){

      if(!container)return;

      const width=Math.max(container.clientWidth,1);
      const height=Math.max(container.clientHeight,1);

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

    function openWorkstation(){
      if(!loaded||
         !withinSmartTrustWorkstationReach(visitor))
        return;

      keys.current.clear();
      workstationOpenRef.current=true;
      setWorkstationOpen(true);
    }

    function keyDown(event:KeyboardEvent){

      if(workstationOpenRef.current){
        if(event.code==='Escape'){
          event.preventDefault();
          event.stopPropagation();
          closeWorkstation();
        }

        if(supported.has(event.code)){
          event.preventDefault();
          event.stopPropagation();
        }

        return;
      }

      if(event.code==='KeyE'){
        event.preventDefault();
        event.stopPropagation();

        if(!event.repeat)openWorkstation();

        return;
      }

      if(!supported.has(event.code))return;

      event.preventDefault();
      event.stopPropagation();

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

    let dragging=false;
    let pointerId:number|undefined;
    let pointerDistance=0;

    const raycaster=new THREE.Raycaster();
    let previousX=0;
    let previousY=0;

    const canvas=renderer.domElement;

    function pointerDown(event:PointerEvent){
      if(!event.isPrimary||
         event.button!==0||
         workstationOpenRef.current)return;

      pointerId=event.pointerId;
      pointerDistance=0;
      dragging=true;
      previousX=event.clientX;
      previousY=event.clientY;

      canvas.setPointerCapture(event.pointerId);
    }

    function pointerMove(event:PointerEvent){

      if(!dragging||
         event.pointerId!==pointerId)return;

      pointerDistance+=Math.hypot(
        event.clientX-previousX,
        event.clientY-previousY
      );

      yaw-=(event.clientX-previousX)*.003;

      pitch=THREE.MathUtils.clamp(
        pitch-(event.clientY-previousY)*.003,
        -.9,.9
      );

      previousX=event.clientX;
      previousY=event.clientY;
    }

    function pointerEnd(event:PointerEvent){

      if(event.pointerId!==pointerId)return;

      const movement=pointerDistance+Math.hypot(
        event.clientX-previousX,
        event.clientY-previousY
      );

      const intentional=dragging&&
        event.type==='pointerup'&&movement<=6;

      dragging=false;
      pointerId=undefined;

      if(!intentional||
         !loaded||
         !building||
         !furnishings||
         !withinSmartTrustWorkstationReach(visitor))
        return;

      const bounds=canvas.getBoundingClientRect();

      if(bounds.width<=0||bounds.height<=0)return;

      raycaster.setFromCamera(
        new THREE.Vector2(
          (event.clientX-bounds.left)/bounds.width*2-1,
          -(event.clientY-bounds.top)/bounds.height*2+1
        ),
        camera
      );

      const hit=raycaster.intersectObjects(
        [building,furnishings],true
      )[0];

      if(
        hit?.object.name==='Jarva workstation display'||
        hit?.object.name==='Workstation monitor enclosure'
      ){
        openWorkstation();
      }
    }

    canvas.style.touchAction='none';

    canvas.addEventListener('pointerdown',pointerDown);
    canvas.addEventListener('pointermove',pointerMove);
    canvas.addEventListener('pointerup',pointerEnd);
    canvas.addEventListener('pointercancel',pointerEnd);

    renderer.setAnimationLoop((time:number)=>{

      if(disposed)return;

      const dt=lastFrame
        ?Math.min((time-lastFrame)/1000,.05)
        :0;

      lastFrame=time;

      const before={x:visitor.x,z:visitor.z};

      if(loaded&&!workstationOpenRef.current){

        const held=keys.current;

        const forward=
          Number(held.has('KeyW')||
                 held.has('ArrowUp'))-
          Number(held.has('KeyS')||
                 held.has('ArrowDown'));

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
          reception.walkingSpeed*dt/magnitude;

        const dx=(
          -Math.sin(yaw)*forward+
          Math.cos(yaw)*strafe
        )*distance;

        const dz=(
          -Math.cos(yaw)*forward-
          Math.sin(yaw)*strafe
        )*distance;

        const next=moveSmartTrustReception(
          visitor,dx,dz
        );

        if(crossesSmartTrustReceptionExit(
          before,next
        )){
          keys.current.clear();

          if(exitRef.current())return;

        }else{
          visitor.x=next.x;
          visitor.z=next.z;
        }
      }

      let following=false;

      if(avatar&&cameraMode==='third'){

        const motion=walkingMotion(
          before,visitor,yaw,false
        );

        avatar.pose(
          visitor.x,
          reception.floorHeight,
          visitor.z,
          motion.heading,
          motion.motion,
          dt,true
        );

        for(let distance=1.9;distance>.35;distance-=.1){

          const follow={
            x:visitor.x+Math.sin(yaw)*distance,
            z:visitor.z+Math.cos(yaw)*distance
          };

          if(!withinSmartTrustReception(follow))
            continue;

          camera.position.set(
            follow.x,
            reception.floorHeight+2.05,
            follow.z
          );

          camera.lookAt(
            visitor.x,
            reception.floorHeight+1.25+
              Math.sin(pitch)*.45,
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

    return ()=>{

      disposed=true;
      controller.abort();
      keys.current.clear();

      renderer.setAnimationLoop(null);

      observer.disconnect();

      window.removeEventListener(
        'keydown',keyDown,true
      );

      window.removeEventListener(
        'keyup',keyUp,true
      );

      window.removeEventListener(
        'blur',clearKeys
      );

      canvas.removeEventListener(
        'pointerdown',pointerDown
      );

      canvas.removeEventListener(
        'pointermove',pointerMove
      );

      canvas.removeEventListener(
        'pointerup',pointerEnd
      );

      canvas.removeEventListener(
        'pointercancel',pointerEnd
      );

      avatar?.dispose();

      if(furnishings)disposeModel(furnishings);
      if(building)disposeModel(building);

      renderer.dispose();
      canvas.remove();
    };

  },[avatarId,cameraMode]);

  return (
    <div className="absolute inset-0 z-40 overflow-hidden bg-slate-950">

      <div ref={host} className="absolute inset-0"/>

      <div className="absolute left-4 top-4 rounded-xl border border-amber-300/30 bg-black/60 px-5 py-3 text-white backdrop-blur-xl">

        <div className="text-xs tracking-[0.25em] text-amber-300">
          TROO-VERSE
        </div>

        <div className="text-lg font-semibold">
          SMART TRUST HQ
        </div>

        <div className="text-xs text-slate-300">
          Ground Floor · Reception
        </div>

      </div>

      <button
        type="button"
        onClick={()=>{
          keys.current.clear();
          onExit();
        }}
        className="absolute right-4 top-4 rounded-xl border border-amber-300/30 bg-black/60 px-4 py-3 text-sm text-white backdrop-blur-xl hover:border-amber-300"
      >
        Exit building
      </button>

      {status&&(
        <div
          role="status"
          className="absolute inset-x-4 top-28 text-center text-sm text-white"
        >
          {status}
        </div>
      )}

      {(exitNotice||characterNotice)&&(
        <div
          role="status"
          className="absolute inset-x-4 bottom-24 text-center text-sm text-amber-200"
        >
          {exitNotice||characterNotice}
        </div>
      )}

      {workstationOpen&&(
        <section
          role="region"
          aria-label="Smart Trust workstation"
          className="absolute bottom-4 right-4 z-50 w-80 max-w-[90%] rounded-2xl border border-amber-300/40 bg-slate-950/90 p-4 text-white shadow-2xl backdrop-blur-xl"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">
              Jarva Workstation
            </h2>

            <button
              type="button"
              onClick={closeWorkstation}
              aria-label="Close workstation"
              className="rounded-lg border border-slate-600 px-3 py-2 hover:border-amber-300"
            >
              Close
            </button>
          </div>

          <div className="mt-4 space-y-2">
            <a
              href="/smart-trust/dashboard"
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-xl border border-amber-300/40 bg-amber-300/10 px-4 py-3 hover:bg-amber-300/20"
            >
              Smart Trust Dashboard
            </a>

            <a
              href="/trust-records"
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-xl border border-cyan-300/30 bg-cyan-300/10 px-4 py-3 hover:bg-cyan-300/20"
            >
              Trust Records
            </a>
          </div>

          <p className="mt-3 text-xs text-slate-300">
            Services open in a separate tab.
          </p>
        </section>
      )}

      {ready&&!workstationOpen&&(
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
              onPointerUp={()=>{
                keys.current.delete(code);
              }}
              onPointerCancel={()=>{
                keys.current.delete(code);
              }}
              onLostPointerCapture={()=>{
                keys.current.delete(code);
              }}
              className="h-12 w-12 touch-none rounded-xl border border-amber-300/30 bg-black/60 text-xl text-white backdrop-blur-xl"
            >
              {label}
            </button>
          ):<span key={index}/>)}

        </div>
      )}

    </div>
  );
}
