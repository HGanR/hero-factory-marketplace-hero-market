'use client';

import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from
  'three/examples/jsm/loaders/GLTFLoader.js';

import {
  NFT_GALLERY as gallery,
  NFT_DISPLAY,
  nftDisplayService,
  nftGallerySpawn,
  withinNftGallery,
  moveNftGallery,
  crossesNftGalleryExit
} from '../../../lib/troo-world/verse-nft-interior';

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

export default function VerseNftInterior({
  avatarId='',
  cameraMode='first',
  onExit,
  exitNotice=''
}:Props){

  const host=useRef<HTMLDivElement>(null);
  const keys=useRef(new Set<string>());
  const exitRef=useRef(onExit);
  const [status,setStatus]=useState('Loading NFT Studio…');
  const [characterNotice,setCharacterNotice]=useState('');
  const [ready,setReady]=useState(false);

  type GalleryService='studio'|'marketplace';

  const [selectedDisplay,setSelectedDisplay]=
    useState<GalleryService|null>(null);

  const displayRef=
    useRef<GalleryService|null>(null);

  function closeDisplay(){
    displayRef.current=null;
    setSelectedDisplay(null);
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
    displayRef.current=null;
    setSelectedDisplay(null);
    setStatus('Loading NFT Studio…');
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

    const galleryLight=new THREE.PointLight(
      '#c4edff',18,15,2
    );

    galleryLight.position.set(152,3.2,-65);
    scene.add(galleryLight);

    const southGalleryLight=new THREE.PointLight(
      '#cbbaff',16,12,2
    );

    southGalleryLight.position.set(
      152,3.2,-61
    );

    scene.add(southGalleryLight);

    const visitor:{
      x:number;
      z:number;
      yaw:number;
      floorHeight:number;
      cameraHeight:number;
    }=nftGallerySpawn();

    let yaw=visitor.yaw;
    let pitch=0;
    let lastFrame=0;

    let building:THREE.Object3D|undefined;
    let displays:THREE.Group|undefined;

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

    function createGalleryDisplays(){

      const group=new THREE.Group();

      group.name='NFT Studio Interactive Displays';

      const x=NFT_DISPLAY.centerX;
      const z=NFT_DISPLAY.centerZ;
      const platformFloor=.625;

      const frame=new THREE.MeshStandardMaterial({
        color:'#172230',
        metalness:.6,
        roughness:.3
      });

      const support=new THREE.Mesh(
        new THREE.BoxGeometry(.14,.55,.20),
        frame
      );

      support.position.set(
        x,platformFloor+.275,z
      );

      group.add(support);

      const enclosure=new THREE.Mesh(
        new THREE.BoxGeometry(1.84,.94,.20),
        frame
      );

      enclosure.position.set(
        x,platformFloor+1,z
      );

      group.add(enclosure);

      function screen(
        name:string,
        heading:string,
        detail:string,
        color:string,
        north:boolean
      ){

        const surface=document.createElement('canvas');

        surface.width=1024;
        surface.height=512;

        const ctx=surface.getContext('2d');

        if(!ctx)return;

        const gradient=ctx.createLinearGradient(
          0,0,1024,512
        );

        gradient.addColorStop(0,'#071522');
        gradient.addColorStop(1,'#24153b');

        ctx.fillStyle=gradient;
        ctx.fillRect(0,0,1024,512);

        ctx.strokeStyle=color;
        ctx.lineWidth=7;
        ctx.strokeRect(12,12,1000,488);

        ctx.beginPath();
        ctx.moveTo(512,50);
        ctx.lineTo(610,145);
        ctx.lineTo(512,240);
        ctx.lineTo(414,145);
        ctx.closePath();
        ctx.stroke();

        ctx.textAlign='center';
        ctx.fillStyle='#ffffff';
        ctx.font='600 65px Arial';
        ctx.fillText(heading,512,340);

        ctx.fillStyle=color;
        ctx.font='34px Arial';
        ctx.fillText(detail,512,415);

        const texture=new THREE.CanvasTexture(surface);
        texture.colorSpace=THREE.SRGBColorSpace;

        const panel=new THREE.Mesh(
          new THREE.PlaneGeometry(1.8,.9),
          new THREE.MeshBasicMaterial({
            map:texture,
            toneMapped:false
          })
        );

        panel.name=name;

        panel.position.set(
          x,platformFloor+1,
          z+(north?-.104:.104)
        );

        panel.rotation.y=north?Math.PI:0;

        group.add(panel);
      }

      screen(
        'NFT_STUDIO_DISPLAY',
        'NFT STUDIO',
        'SELECT TO OPEN WORKSPACE',
        '#67e8f9',
        true
      );

      screen(
        'NFT_MARKETPLACE_DISPLAY',
        'NFT MARKETPLACE',
        'SELECT TO EXPLORE',
        '#c4b5fd',
        false
      );

      return group;
    }

    new GLTFLoader().load(
      '/troo-verse/expansion-lod/nft.glb',

      gltf=>{

        if(disposed){
          disposeModel(gltf.scene);
          return;
        }

        building=gltf.scene;
        scene.add(building);

        displays=createGalleryDisplays();
        scene.add(displays);

        loaded=true;
        setReady(true);
        setStatus('');
      },

      undefined,

      ()=>{
        if(!disposed){
          setStatus(
            'NFT Studio could not be loaded.'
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

    function openDisplay(service:GalleryService){

      if(!loaded||
         nftDisplayService(visitor)!==service)return;

      keys.current.clear();

      displayRef.current=service;
      setSelectedDisplay(service);
    }

    function keyDown(event:KeyboardEvent){

      if(displayRef.current){

        if(event.code==='Escape'){
          event.preventDefault();
          event.stopPropagation();
          closeDisplay();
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

        if(!event.repeat){
          const service=nftDisplayService(visitor);

          if(service)openDisplay(service);
        }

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
         event.button!==0)return;

      if(displayRef.current)return;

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

      const distance=pointerDistance+Math.hypot(
        event.clientX-previousX,
        event.clientY-previousY
      );

      const intentional=
        dragging&&event.type==='pointerup'&&distance<=6;

      dragging=false;
      pointerId=undefined;

      if(!intentional||
         !loaded||
         !building||
         !displays)return;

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
        [building,displays],true
      )[0];

      if(hit?.object.name==='NFT_STUDIO_DISPLAY'){
        openDisplay('studio');
      }

      if(hit?.object.name==='NFT_MARKETPLACE_DISPLAY'){
        openDisplay('marketplace');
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

      if(loaded&&!displayRef.current){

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
          gallery.walkingSpeed*dt/magnitude;

        const dx=(
          -Math.sin(yaw)*forward+
          Math.cos(yaw)*strafe
        )*distance;

        const dz=(
          -Math.cos(yaw)*forward-
          Math.sin(yaw)*strafe
        )*distance;

        const next=moveNftGallery(
          visitor,dx,dz
        );

        if(crossesNftGalleryExit(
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
          gallery.floorHeight,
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

          if(!withinNftGallery(follow))
            continue;

          // Do not let the follow camera cross
          // the raised central gallery section.

          const clearPath=[.25,.5,.75].every(t=>
            withinNftGallery({
              x:visitor.x+(follow.x-visitor.x)*t,
              z:visitor.z+(follow.z-visitor.z)*t
            })
          );

          if(!clearPath)continue;

          camera.position.set(
            follow.x,
            gallery.floorHeight+2.05,
            follow.z
          );

          camera.lookAt(
            visitor.x,
            gallery.floorHeight+1.25+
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

      if(displays)disposeModel(displays);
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
          NFT STUDIO
        </div>

        <div className="text-xs text-slate-300">
          Ground Floor · Gallery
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

      {selectedDisplay&&(
        <section
          aria-label="NFT Studio service display"
          className="absolute bottom-4 right-4 z-50 w-80 max-w-[90%] rounded-2xl border border-cyan-300/30 bg-slate-950/90 p-4 text-white shadow-2xl backdrop-blur-xl"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">
              {selectedDisplay==='studio'
                ?'NFT Studio'
                :'NFT Marketplace'}
            </h2>

            <button
              type="button"
              onClick={closeDisplay}
              className="rounded-lg border border-slate-600 px-3 py-2"
            >
              Close
            </button>
          </div>

          <a
            href={selectedDisplay==='studio'
              ?'/dashboard/nft-studio'
              :'/nft-marketplace'}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 block rounded-xl border border-cyan-300/40 bg-cyan-300/10 px-4 py-3 hover:bg-cyan-300/20"
          >
            {selectedDisplay==='studio'
              ?'Open creator workspace'
              :'Explore NFT Marketplace'}
          </a>
        </section>
      )}

      {ready&&!selectedDisplay&&(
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
