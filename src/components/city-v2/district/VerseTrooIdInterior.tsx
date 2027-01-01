'use client';

import {useEffect,useRef,useState} from 'react';

import VerseEnterpriseHud from
  '@/components/city-v2/district/VerseEnterpriseHud';
import * as THREE from 'three';

import {loadPlayerAvatar} from './verse-player-avatar';

import {walkingMotion} from
  '@/lib/troo-world/verse-avatar-motion';

import {RoundedBoxGeometry} from
  'three/examples/jsm/geometries/RoundedBoxGeometry.js';

import {RoomEnvironment} from
  'three/examples/jsm/environments/RoomEnvironment.js';

import {GLTFLoader} from
  'three/examples/jsm/loaders/GLTFLoader.js';

import {crossesTrooIdExit} from
  '@/lib/troo-world/verse-building-entrance';

import {defaultVerseLayout} from
  '@/lib/troo-world/verse-layout';

import {
  trooIdTerminalPose,
  nearTrooIdTerminal,
  withinTrooIdReception
} from
  '@/lib/troo-world/verse-service-terminal';

import {createTrooIdMonitor} from
  '@/components/city-v2/district/verse-terminal-monitor';

type Props={
  approved:boolean;
  onExit:()=>boolean;
  exitNotice?:string;
  avatarId?:string;
  cameraMode?:'first'|'third';
};

export default function VerseTrooIdInterior({
  approved,onExit,exitNotice,
  avatarId='',cameraMode='first'
}:Props){
  const host=useRef<HTMLDivElement>(null);

  const [terminalOpen,setTerminalOpen]=useState(false);

  const terminalOpenRef=useRef(false);
  const nearbyRef=useRef(false);
  const [nearby,setNearby]=useState(false);
  const movement=useRef(new Set<string>());
  const exitCallbackRef=useRef(onExit);
  const avatarSelectionRef=useRef(avatarId);
  const cameraModeRef=useRef(cameraMode);

  const [characterNotice,setCharacterNotice]=useState('');

  useEffect(()=>{
    avatarSelectionRef.current=avatarId;
    cameraModeRef.current=cameraMode;
  },[avatarId,cameraMode]);

  useEffect(()=>{
    exitCallbackRef.current=onExit;
  },[onExit]);
  const closeRef=useRef<HTMLButtonElement>(null);
  const interactRef=useRef<HTMLButtonElement>(null);

  function openTerminal(){
    if(!nearbyRef.current)return;
    movement.current.clear();
    terminalOpenRef.current=true;
    setTerminalOpen(true);
  }

  function closeTerminal(){
    movement.current.clear();
    terminalOpenRef.current=false;
    setTerminalOpen(false);
  }

  useEffect(()=>{
    if(terminalOpen)
      closeRef.current?.focus();
    else
      interactRef.current?.focus();
  },[terminalOpen]);
  const [status,setStatus]=useState('Loading TROO ID…');

  useEffect(()=>{
    const container=host.current;

    if(!container)return;

    const layout=defaultVerseLayout();
    const pose=trooIdTerminalPose(layout);

    if(!pose)return;

    const scene=new THREE.Scene();

    scene.background=new THREE.Color(0x090f1c);

    const camera=new THREE.PerspectiveCamera(
      65,1,.05,150
    );

    // Initial position inside the reception corridor.
    const visitor={
      x:69,
      z:0
    };

    const floorHeight=.624;
    const eyeHeight=floorHeight+1.69;

    let avatar:
      Awaited<ReturnType<typeof loadPlayerAvatar>>
      |undefined;

    let requestedAvatar='';
    let avatarAbort:AbortController|undefined;
    let avatarDisposed=false;

    function syncInteriorAvatar(
      before:{x:number;z:number},
      dt:number
    ){
      const selected=cameraModeRef.current==='third'
        ?avatarSelectionRef.current:'';

      if(selected!==requestedAvatar){
        avatarAbort?.abort();
        avatar?.dispose();
        avatar=undefined;
        requestedAvatar=selected;
        setCharacterNotice('');

        if(selected){
          const controller=new AbortController();
          avatarAbort=controller;

          setCharacterNotice('Restoring your character…');

          void loadPlayerAvatar(
            selected,controller.signal
          ).then(model=>{
            if(
              avatarDisposed||
              controller.signal.aborted||
              requestedAvatar!==selected||
              avatarSelectionRef.current!==selected||
              cameraModeRef.current!=='third'
            ){
              model.dispose();
              return;
            }

            avatar=model;
            scene.add(model.root);

            setCharacterNotice(
              model.animated?'':
              'Character restored without walking animations.'
            );
          }).catch(()=>{
            if(
              !avatarDisposed&&
              !controller.signal.aborted
            ){
              setCharacterNotice(
                'Saved character unavailable. Walking remains available.'
              );
            }
          });
        }
      }

      if(!avatar)return;

      const motion=walkingMotion(
        before,visitor,yaw,false
      );

      avatar.pose(
        visitor.x,
        floorHeight,
        visitor.z,
        motion.heading,
        motion.motion,
        dt,
        true
      );
    }

    let yaw=-Math.PI/2;
    let pitch=0;

    camera.position.set(
      visitor.x,eyeHeight,visitor.z
    );

    camera.rotation.order='YXZ';
    camera.rotation.set(pitch,yaw,0);

    function updateProximity(){
      const next=withinTrooIdReception(visitor,layout)&&
        nearTrooIdTerminal(visitor,layout);

      if(next!==nearbyRef.current){
        nearbyRef.current=next;
        setNearby(next);
      }
    }

    function onKeyDown(event:KeyboardEvent){
      if(terminalOpenRef.current)return;

      if(event.target instanceof HTMLElement&&
         event.target.closest(
           'input,textarea,select,[contenteditable="true"]'
         ))return;

      if(event.ctrlKey||event.metaKey||event.altKey)return;

      const key=event.key.toLowerCase();

      if(key==='e'){
        if(nearbyRef.current&&!event.repeat){
          event.preventDefault();
          openTerminal();
        }
        return;
      }

      if(![
        'w','a','s','d',
        'arrowup','arrowdown',
        'arrowleft','arrowright'
      ].includes(key))return;

      event.preventDefault();
      movement.current.add(key);
    }

    function onKeyUp(event:KeyboardEvent){
      movement.current.delete(
        event.key.toLowerCase()
      );
    }

    function clearMovement(){
      movement.current.clear();
    }

    window.addEventListener('keydown',onKeyDown);
    window.addEventListener('keyup',onKeyUp);
    window.addEventListener('blur',clearMovement);

    document.addEventListener(
      'visibilitychange',clearMovement
    );

    const renderer=new THREE.WebGLRenderer({
      antialias:true
    });

    renderer.setPixelRatio(
      Math.min(
      window.devicePixelRatio,
      window.matchMedia('(pointer: coarse)').matches
        ?1.5:2
    )
    );

    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.05;

    // Procedural studio environment for PBR reflections.
    const pmrem=new THREE.PMREMGenerator(renderer);
    const room=new RoomEnvironment();

    const environmentTarget=pmrem.fromScene(
      room,.06
    );

    scene.environment=environmentTarget.texture;
    scene.environmentIntensity=.75;

    let disposeFeatureWall:(()=>void)|undefined;
    let disposeReception:(()=>void)|undefined;

    room.dispose();
    pmrem.dispose();

    container.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xfff0df,.55));

    scene.add(new THREE.HemisphereLight(
      0xc9e8ff,0x45405e,.65
    ));

    const receptionLight=new THREE.PointLight(
      0xffe4c4,8,14,2
    );

    receptionLight.position.set(72,5.8,3.5);
    scene.add(receptionLight);

    for(const side of [-1,1]){
      const accent=new THREE.PointLight(
        side===-1?0x22d3ee:0x8b5cf6,
        10,12,2
      );

      accent.position.set(77,3.8,side*3);
      scene.add(accent);
    }

    const light=new THREE.DirectionalLight(
      0xe0edff,.65
    );

    light.position.set(69,9,8);
    scene.add(light);

    const monitor=createTrooIdMonitor(layout);

    if(monitor)scene.add(monitor.group);

    const raycaster=new THREE.Raycaster();
    const pointer=new THREE.Vector2();
    const canvas=renderer.domElement;

    let pressed:{
      id:number;
      x:number;
      y:number;
      lastX:number;
      lastY:number;
      dragged:boolean;
    }|null=null;

    function hitMonitor(event:PointerEvent){
      if(!monitor||
         terminalOpenRef.current||
         !nearbyRef.current)
        return false;

      const rect=canvas.getBoundingClientRect();

      if(!rect.width||!rect.height)
        return false;

      pointer.set(
        ((event.clientX-rect.left)/rect.width)*2-1,
        -((event.clientY-rect.top)/rect.height)*2+1
      );

      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);

      raycaster.setFromCamera(pointer,camera);

      const hits=raycaster.intersectObjects(
        scene.children,true
      );

      const visibleHits=hits.filter(hit=>{
        let object:THREE.Object3D|null=hit.object;

        while(object){
          if(!object.visible)return false;
          object=object.parent;
        }

        return true;
      });

      return visibleHits[0]?.object===monitor.screen;
    }

    function onPointerDown(event:PointerEvent){
      if(!event.isPrimary||
         event.button!==0||
         terminalOpenRef.current)
        return;

      canvas.setPointerCapture(event.pointerId);

      pressed={
        id:event.pointerId,
        x:event.clientX,
        y:event.clientY,
        lastX:event.clientX,
        lastY:event.clientY,
        dragged:false
      };
    }

    function onPointerUp(event:PointerEvent){
      const start=pressed;
      pressed=null;

      if(!start||start.id!==event.pointerId)
        return;

      if(canvas.hasPointerCapture(event.pointerId))
        canvas.releasePointerCapture(event.pointerId);

      if(start.dragged||Math.hypot(
        event.clientX-start.x,
        event.clientY-start.y
      )>8)return;

      if(hitMonitor(event)){
        openTerminal();
      }
    }

    function onPointerCancel(){
      pressed=null;
    }

    function onPointerMove(event:PointerEvent){
      if(terminalOpenRef.current)return;

      if(pressed&&pressed.id===event.pointerId){
        const dx=event.clientX-pressed.lastX;
        const dy=event.clientY-pressed.lastY;

        if(Math.hypot(
          event.clientX-pressed.x,
          event.clientY-pressed.y
        )>6)pressed.dragged=true;

        if(pressed.dragged){
          yaw-=dx*.003;
          pitch=THREE.MathUtils.clamp(
            pitch-dy*.003,-1.15,1.15
          );
        }

        pressed.lastX=event.clientX;
        pressed.lastY=event.clientY;

        canvas.style.cursor='grabbing';
        return;
      }

      canvas.style.cursor=hitMonitor(event)
        ?'pointer':'grab';
    }

    canvas.style.touchAction='none';

    canvas.addEventListener(
      'pointerdown',onPointerDown
    );

    canvas.addEventListener(
      'pointerup',onPointerUp
    );

    canvas.addEventListener(
      'pointercancel',onPointerCancel
    );

    canvas.addEventListener(
      'pointermove',onPointerMove
    );

    let cancelled=false;
    let building:THREE.Object3D|null=null;

    function disposeModel(root:THREE.Object3D){
      const materials=new Set<THREE.Material>();
      const textures=new Set<THREE.Texture>();

      root.traverse(object=>{
        if(!(object instanceof THREE.Mesh))return;

        object.geometry.dispose();

        const list=Array.isArray(object.material)
          ?object.material:[object.material];

        for(const material of list){
          materials.add(material);

          for(const value of Object.values(material)){
            if(value instanceof THREE.Texture)
              textures.add(value);
          }
        }
      });

      textures.forEach(t=>t.dispose());
      materials.forEach(m=>m.dispose());
    }

    new GLTFLoader().load(
      '/models/world-assets/TROO_ID_STUDIO_V1.glb',
      gltf=>{
        if(cancelled){
          disposeModel(gltf.scene);
          return;
        }

        building=gltf.scene;

        // Preserve the calibrated city-space placement.
        building.scale.setScalar(1.4);
        building.rotation.y=-Math.PI/2;
        building.position.set(78.035,.05,0);

        // Replace only the original reception furniture.
        const replacedReceptionNames=new Set([
          'Reception desk body',
          'Reception counter',
          'Reception desk warm seam',
          '09 Reception · Electric cyan emissive',
          '09 Reception · Black structural metal',
          '09 Reception · Holographic sapphire display'
        ]);

        const replacedReceptionParts:string[]=[];

        building.traverse(object=>{
          if(replacedReceptionNames.has(object.name)){
            object.visible=false;
            replacedReceptionParts.push(object.name);
          }
        });

        console.log(
          'Original reception components replaced:',
          replacedReceptionParts
        );

        const reception=new THREE.Group();

        reception.name='TROO ID Luxury Reception';
        reception.position.set(77.195,.624,0);
        reception.rotation.y=-Math.PI/2;

        const charcoal=new THREE.MeshStandardMaterial({
          color:0x202630,
          metalness:.18,
          roughness:.27
        });

        const titanium=new THREE.MeshStandardMaterial({
          color:0x697789,
          metalness:.85,
          roughness:.31
        });

        const desktop=new THREE.MeshPhysicalMaterial({
          color:0x10151d,
          metalness:.12,
          roughness:.22,
          clearcoat:.8,
          clearcoatRoughness:.18
        });

        const cyan=new THREE.MeshStandardMaterial({
          color:0x22d3ee,
          emissive:0x22d3ee,
          emissiveIntensity:1.4
        });

        const violet=new THREE.MeshStandardMaterial({
          color:0x8b5cf6,
          emissive:0x8b5cf6,
          emissiveIntensity:1.1
        });

        function counterPart(
          width:number,
          height:number,
          depth:number,
          radius:number,
          material:THREE.Material,
          y:number,
          z=0
        ){
          const mesh=new THREE.Mesh(
            new RoundedBoxGeometry(
              width,height,depth,4,radius
            ),
            material
          );

          mesh.position.set(0,y,z);
          mesh.castShadow=true;
          mesh.receiveShadow=true;

          reception.add(mesh);

          return mesh;
        }

        // Recessed metallic foundation.
        counterPart(
          5.85,.16,1.95,.07,
          titanium,.08
        );

        // Illuminated floating base.
        counterPart(
          5.98,.035,2.02,.015,
          violet,.175
        );

        // Main sculpted reception body.
        counterPart(
          6.20,1.22,2.18,.42,
          charcoal,.80
        );

        // Architectural upper metallic seam.
        counterPart(
          6.48,.065,2.40,.025,
          titanium,1.43
        );

        // Recessed cyan accent beneath the desktop.
        counterPart(
          6.56,.025,2.46,.01,
          cyan,1.48
        );

        // Preserve the calibrated desktop height.
        counterPart(
          6.70,.07,2.56,.03,
          desktop,1.526
        );

        scene.add(reception);

        disposeReception=()=>{
          reception.removeFromParent();

          reception.traverse(object=>{
            if(object instanceof THREE.Mesh)
              object.geometry.dispose();
          });

          [
            charcoal,titanium,desktop,cyan,violet
          ].forEach(material=>material.dispose());
        };

        // Replace the reception feature wall in the preview only.
        const featureWallNames=new Set([
          'Identity verification feature wall',
          'Reception identity text',
          '09 Reception · Brushed platinum'
        ]);

        const hiddenWallParts:string[]=[];

        building.traverse(object=>{
          if(featureWallNames.has(object.name)){
            object.visible=false;
            hiddenWallParts.push(object.name);
          }
        });

        console.log(
          'Original feature wall components hidden:',
          hiddenWallParts
        );

        // The replacement panel sits in front of the original
        // architectural lighting, without altering the GLB.
        const featureWall=new THREE.Group();

        featureWall.name='TROO ID Premium Feature Wall';
        featureWall.position.set(80.45,2.92,0);
        featureWall.rotation.y=-Math.PI/2;

        const wallMaterial=new THREE.MeshStandardMaterial({
          color:0x111827,
          metalness:.55,
          roughness:.42
        });

        const trimMaterial=new THREE.MeshStandardMaterial({
          color:0x536174,
          metalness:.85,
          roughness:.3
        });

        const wallPanel=new THREE.Mesh(
          new THREE.BoxGeometry(6.55,4.6,.12),
          wallMaterial
        );

        featureWall.add(wallPanel);

        const signCanvas=document.createElement('canvas');
        signCanvas.width=2048;
        signCanvas.height=1280;

        const ctx=signCanvas.getContext('2d');

        if(!ctx)throw Error('Sign canvas unavailable.');

        const gradient=ctx.createLinearGradient(
          0,0,2048,1280
        );

        gradient.addColorStop(0,'#111c2c');
        gradient.addColorStop(.5,'#080e19');
        gradient.addColorStop(1,'#171329');

        ctx.fillStyle=gradient;
        ctx.fillRect(0,0,2048,1280);

        // Recessed perimeter detailing.
        ctx.strokeStyle='#344258';
        ctx.lineWidth=4;
        ctx.strokeRect(45,45,1958,1190);
        ctx.strokeRect(65,65,1918,1150);

        const accent=ctx.createLinearGradient(
          0,0,2048,0
        );

        accent.addColorStop(0,'#22d3ee');
        accent.addColorStop(1,'#8b5cf6');

        ctx.strokeStyle=accent;
        ctx.lineWidth=5;
        ctx.shadowColor='#67e8f9';
        ctx.shadowBlur=12;

        ctx.strokeRect(100,100,1848,1080);

        ctx.shadowBlur=0;
        ctx.textAlign='center';
        ctx.textBaseline='middle';

        // Keep branding above the visitor monitor.
        ctx.fillStyle='#a5f3fc';
        ctx.font='bold 220px Arial, sans-serif';
        ctx.fillText('TROO ID',1024,325);

        ctx.fillStyle='#e2e8f0';
        ctx.font='54px Arial, sans-serif';
        ctx.fillText(
          'IDENTITY & ENTERPRISE',1024,505
        );

        ctx.fillStyle=accent;
        ctx.fillRect(650,585,748,5);

        ctx.fillStyle='#94a3b8';
        ctx.font='38px Arial, sans-serif';
        ctx.fillText(
          'TRUEVERSE MEMBER SERVICES',1024,655
        );

        const signTexture=new THREE.CanvasTexture(
          signCanvas
        );

        signTexture.colorSpace=THREE.SRGBColorSpace;

        signTexture.anisotropy=Math.min(
          8,renderer.capabilities.getMaxAnisotropy()
        );

        const signMaterial=new THREE.MeshBasicMaterial({
          map:signTexture,
          toneMapped:false
        });

        const sign=new THREE.Mesh(
          new THREE.PlaneGeometry(6.25,4.3),
          signMaterial
        );

        sign.position.z=.071;
        featureWall.add(sign);

        // Metallic perimeter trim.
        for(const side of [-1,1]){
          const trim=new THREE.Mesh(
            new THREE.BoxGeometry(.065,4.6,.15),
            trimMaterial
          );

          trim.position.x=side*3.25;
          featureWall.add(trim);

          const edgeMaterial=new THREE.MeshStandardMaterial({
            color:side===-1?0x22d3ee:0x8b5cf6,
            emissive:side===-1?0x22d3ee:0x8b5cf6,
            emissiveIntensity:1.3,
            roughness:.45
          });

          const edge=new THREE.Mesh(
            new THREE.BoxGeometry(.025,4.25,.025),
            edgeMaterial
          );

          edge.position.set(
            side*3.12,0,.09
          );

          featureWall.add(edge);
        }

        scene.add(featureWall);

        // Dispose replacement assets when the preview closes.
        disposeFeatureWall=()=>{
          featureWall.removeFromParent();

          const materials=new Set<THREE.Material>();

          featureWall.traverse(object=>{
            if(object instanceof THREE.Mesh){
              object.geometry.dispose();

              for(const material of (
                Array.isArray(object.material)
                  ?object.material:[object.material]
              )){
                materials.add(material);
              }
            }
          });

          materials.forEach(material=>material.dispose());
          signTexture.dispose();
        };


        const processed=new Set<THREE.Material>();

        building.traverse(object=>{
          if(!(object instanceof THREE.Mesh))
            return;

          const materials=Array.isArray(object.material)
            ?object.material:[object.material];

          for(const material of materials){
            if(processed.has(material))continue;
            processed.add(material);

            if(!(material instanceof THREE.MeshStandardMaterial))
              continue;

            const name=material.name.toLowerCase();

            // Preserve emissive architectural accents.
            if(material.emissiveIntensity>0&&
               material.emissive.getHex()!==0)
              continue;

            // Preserve existing transparent glazing.
            if(material.transparent||
               material.opacity<1||
               name.includes('glass'))
              continue;

            if(material instanceof THREE.MeshPhysicalMaterial&&
               material.transmission>0)
              continue;

            if(/metal|titanium|platinum/.test(name)){
              material.metalness=.8;
              material.roughness=.32;
            }else if(/stone|terrazzo|charcoal/.test(name)){
              material.metalness=.08;
              material.roughness=.36;
            }else{
              material.roughness=Math.max(
                material.roughness,.32
              );
            }

            material.envMapIntensity=.85;

            if(material.map){
              material.map.anisotropy=Math.min(
                8,
                renderer.capabilities.getMaxAnisotropy()
              );
            }

            material.needsUpdate=true;
          }
        });

        console.log(
          'TROO ID material inventory:',
          [...processed].map(m=>m.name)
        );
        scene.add(building);

        setStatus('TROO ID · Interior exploration');
      },
      undefined,
      ()=>{
        if(!cancelled)
          setStatus('Building failed to load.');
      }
    );

    function resize(){
      const w=container!.clientWidth;
      const h=container!.clientHeight;

      if(!w||!h)return;

      renderer.setSize(w,h);
      camera.aspect=w/h;
      camera.updateProjectionMatrix();
    }

    const observer=new ResizeObserver(resize);

    observer.observe(container);
    resize();

    let lastFrame=0;

    renderer.setAnimationLoop((time)=>{
      const dt=lastFrame
        ?Math.min((time-lastFrame)/1000,.05)
        :0;

      lastFrame=time;

      const avatarBefore={...visitor};

      if(building&&!terminalOpenRef.current){
        const keys=movement.current;

        if(keys.has('arrowleft'))yaw+=1.8*dt;
        if(keys.has('arrowright'))yaw-=1.8*dt;

        const forward=
          Number(keys.has('w')||keys.has('arrowup'))-
          Number(keys.has('s')||keys.has('arrowdown'));

        const sideways=
          Number(keys.has('d'))-
          Number(keys.has('a'));

        const magnitude=Math.hypot(forward,sideways);

        if(magnitude>0){
          const distance=2.4*dt/magnitude;

          const dx=(
            -Math.sin(yaw)*forward+
             Math.cos(yaw)*sideways
          )*distance;

          const dz=(
            -Math.cos(yaw)*forward-
             Math.sin(yaw)*sideways
          )*distance;

          const before={...visitor};

          const nextX={
            x:visitor.x+dx,
            z:visitor.z
          };

          const next={
            x:withinTrooIdReception(nextX,layout)
              ?nextX.x:visitor.x,
            z:visitor.z
          };

          const nextZ={
            x:next.x,
            z:visitor.z+dz
          };

          if(withinTrooIdReception(nextZ,layout))
            next.z=nextZ.z;

          if(crossesTrooIdExit(before,next,layout)){
            movement.current.clear();

            if(exitCallbackRef.current()){
              return;
            }

            // Keep the visitor inside the threshold
            // when the exterior is obstructed.
            visitor.x=before.x;
            visitor.z=before.z;
          }else{
            visitor.x=next.x;
            visitor.z=next.z;
          }
        }

        updateProximity();
      }

      if(building){
        syncInteriorAvatar(avatarBefore,dt);

        if(cameraModeRef.current==='third'&&avatar){
          // Compact follow camera constrained to the
          // existing reception corridor.
          let distance=1.9;

          while(distance>.35){
            const candidate={
              x:visitor.x+Math.sin(yaw)*distance,
              z:visitor.z+Math.cos(yaw)*distance
            };

            if(withinTrooIdReception(candidate,layout))
              break;

            distance-=.1;
          }

          const candidate={
            x:visitor.x+Math.sin(yaw)*distance,
            z:visitor.z+Math.cos(yaw)*distance
          };

          const followAvailable=
            distance>.35&&
            withinTrooIdReception(candidate,layout);

          avatar.root.visible=followAvailable;

          if(followAvailable){
            camera.position.set(
              candidate.x,
              floorHeight+2.05,
              candidate.z
            );

            camera.lookAt(
              visitor.x,
              floorHeight+1.25+
                Math.sin(pitch)*.45,
              visitor.z
            );
          }else{
            camera.position.set(
              visitor.x,eyeHeight,visitor.z
            );
            camera.rotation.set(pitch,yaw,0,'YXZ');
          }
        }else{
          camera.position.set(
            visitor.x,eyeHeight,visitor.z
          );

          camera.rotation.set(pitch,yaw,0,'YXZ');
        }
      }

      renderer.render(scene,camera);
    });

    return ()=>{
      cancelled=true;

      avatarDisposed=true;
      avatarAbort?.abort();
      avatar?.dispose();
      avatar=undefined;

      clearMovement();

      window.removeEventListener(
        'keydown',onKeyDown
      );

      window.removeEventListener(
        'keyup',onKeyUp
      );

      window.removeEventListener(
        'blur',clearMovement
      );

      document.removeEventListener(
        'visibilitychange',clearMovement
      );

      canvas.removeEventListener(
        'pointerdown',onPointerDown
      );

      canvas.removeEventListener(
        'pointerup',onPointerUp
      );

      canvas.removeEventListener(
        'pointercancel',onPointerCancel
      );

      canvas.removeEventListener(
        'pointermove',onPointerMove
      );

      observer.disconnect();
      renderer.setAnimationLoop(null);

      monitor?.dispose();

      if(building)disposeModel(building);

      disposeFeatureWall?.();
      disposeReception?.();
      scene.environment=null;
      environmentTarget.dispose();

      renderer.dispose();
      renderer.domElement.remove();
    };
  },[]);

  return (
    <section aria-label="TROO ID interior" className="relative h-full min-h-[340px] w-full overflow-hidden bg-slate-950 text-white">
      <div ref={host} className="absolute inset-0"/>

      {characterNotice&&!terminalOpen&&(
        <div
          role="status"
          className="absolute bottom-20 left-1/2 z-30 w-[90%] max-w-md -translate-x-1/2 rounded-xl border border-cyan-400/40 bg-slate-950/85 p-3 text-center text-sm text-cyan-100 backdrop-blur-xl"
        >
          {characterNotice}
        </div>
      )}

      {exitNotice&&(
        <div
          role="status"
          className="absolute bottom-4 left-1/2 z-30 w-[90%] max-w-md -translate-x-1/2 rounded-xl border border-amber-400/50 bg-slate-950/90 p-3 text-center text-sm text-amber-100 backdrop-blur-xl"
        >
          {exitNotice}
        </div>
      )}

      {!terminalOpen&&(
        <button
          type="button"
          onClick={()=>{
            movement.current.clear();
            onExit();
          }}
          className="absolute right-4 top-4 z-20 rounded-xl border border-cyan-400/50 bg-slate-950/85 px-4 py-3 text-sm font-semibold text-cyan-100 backdrop-blur-xl hover:bg-cyan-950"
        >
          Return to TRUEVERSE
        </button>
      )}

      <div className="absolute left-4 top-4 rounded-xl border border-violet-400/40 bg-slate-950/80 p-4 backdrop-blur-xl">
        <p className="text-xs tracking-widest text-cyan-300">
          TRUEVERSE · MEMBER SERVICES
        </p>

        <h1 className="mt-1 text-xl font-bold">
          TROO ID
        </h1>

        <p className="mt-2 text-sm text-slate-300">
          {status}
        </p>

        <p className="mt-2 text-xs text-violet-300">
          Identity & enterprise services
        </p>
      </div>
      {!terminalOpen&&(
        <div className="absolute bottom-5 left-5 select-none">
          <div className="grid grid-cols-3 gap-1">
            {[
              ['arrowleft','↶'],
              ['w','↑'],
              ['arrowright','↷'],
              ['a','←'],
              ['s','↓'],
              ['d','→']
            ].map(([key,label])=>(
              <button
                key={key}
                aria-label={'Movement '+key}
                className="h-12 w-12 touch-none rounded-xl border border-cyan-400/40 bg-slate-950/80 text-xl text-cyan-200 backdrop-blur-md active:bg-violet-800"
                onPointerDown={event=>{
                  event.currentTarget.setPointerCapture(
                    event.pointerId
                  );
                  movement.current.add(key);
                }}
                onPointerUp={()=>{
                  movement.current.delete(key);
                }}
                onPointerCancel={()=>{
                  movement.current.delete(key);
                }}
                onLostPointerCapture={()=>{
                  movement.current.delete(key);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!terminalOpen&&!nearby&&(
        <div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 rounded-xl border border-slate-600 bg-slate-950/80 px-4 py-3 text-center text-sm text-slate-200">
          Walk toward the reception computer
        </div>
      )}

      {!terminalOpen&&nearby&&(
        <button
          ref={interactRef}
          onClick={openTerminal}
          className="absolute bottom-8 left-1/2 -translate-x-1/2 rounded-xl border border-cyan-400/50 bg-slate-950/85 px-5 py-3 text-sm font-semibold text-cyan-200 backdrop-blur-xl hover:bg-cyan-950"
        >
          Interact with TROO ID monitor · E
        </button>
      )}

      {terminalOpen&&(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="TROO ID enterprise terminal"
          className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-sm"
          onKeyDown={event=>{
            if(event.key==='Escape'){
              event.stopPropagation();
              closeTerminal();
            }

            if(event.key==='Tab'){
              const elements=Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>(
                  'button:not([disabled]),input:not([disabled]),a[href],[tabindex="0"]'
                )
              );

              const first=elements[0];
              const last=elements[elements.length-1];

              if(event.shiftKey&&
                 document.activeElement===first){
                event.preventDefault();
                last?.focus();
              }else if(!event.shiftKey&&
                 document.activeElement===last){
                event.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <section className="my-auto w-full max-w-xl rounded-2xl border border-violet-400/50 bg-slate-950/95 p-5 shadow-2xl shadow-violet-950/60">

            <div className="mb-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs tracking-widest text-cyan-300">
                  TROO ID WORKSTATION
                </p>
                <p className="text-xs text-slate-400">
                  Identity & enterprise workstation
                </p>
              </div>

              <button
                ref={closeRef}
                onClick={closeTerminal}
                className="rounded-lg border border-slate-600 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
              >
                Close terminal
              </button>
            </div>

            <VerseEnterpriseHud approved={approved}/>

            <p className="mt-4 text-center text-xs text-violet-300">
              Enterprise registration is not yet enabled.
            </p>
          </section>
        </div>
      )}
    </section>
  );
}
