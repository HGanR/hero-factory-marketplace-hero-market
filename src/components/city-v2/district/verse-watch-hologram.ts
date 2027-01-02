import * as THREE from 'three';

export type WatchAction='dashboard'|'close'|'summon-imperial'
  |'summon-security'|'dismiss-security';

export type WatchSecurityAction='hidden'|'summon'|'dismiss';

function hologramLabel(
  text:string,
  width:number,
  height:number,
  accent:string
){
  const canvas=document.createElement('canvas');
  canvas.width=512;
  canvas.height=128;

  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Hologram display unavailable.');

  ctx.clearRect(0,0,512,128);
  ctx.fillStyle='rgba(4,20,38,0.85)';
  ctx.fillRect(4,4,504,120);
  ctx.strokeStyle=accent;
  ctx.lineWidth=5;
  ctx.strokeRect(5,5,502,118);

  ctx.font='600 48px Arial,sans-serif';
  ctx.fillStyle='#ecfeff';
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillText(text,256,64);

  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;

  const material=new THREE.MeshBasicMaterial({
    map:texture,
    transparent:true,
    opacity:1,
    depthWrite:false,
    toneMapped:false
  });

  const mesh=new THREE.Mesh(
    new THREE.PlaneGeometry(width,height),
    material
  );

  return {mesh,texture,material};
}

type WatchOverlayOptions={
  host:HTMLElement;
  onAction:(action:WatchAction)=>void;
};

/** Native-resolution interface, independent of the world framebuffer.
 * Its anchor follows the actual wrist projection in screen space. */
function createWatchOverlay({host,onAction}:WatchOverlayOptions){
  const panel=document.createElement('div');
  panel.className='troo-watch-projection';
  panel.setAttribute('role','group');
  panel.setAttribute('aria-label','TROO-VERSE smartwatch');
  panel.hidden=true;
  const style=document.createElement('style');
  style.textContent=`
    .troo-watch-projection{position:absolute;z-index:15;box-sizing:border-box;
      width:min(352px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;
      padding:14px;transform:translate(-50%,-50%);border:1px solid #67e8f9;
      border-radius:14px;color:#f0fdff;background:linear-gradient(145deg,#10283cf5,#071321fa 72%);
      box-shadow:0 0 0 1px #22d3ee44,0 0 24px #22d3ee55,inset 0 0 18px #22d3ee16;
      font:600 16px/1.3 system-ui,sans-serif;isolation:isolate;touch-action:manipulation}
    .troo-watch-projection[hidden],.troo-watch-projection button[hidden]{display:none!important}
    .troo-watch-projection .troo-watch-heading{display:flex;align-items:center;justify-content:space-between;
      margin:0 0 12px;font-size:16px;letter-spacing:.12em;font-weight:800;color:#a5f3fc;
      text-shadow:0 0 10px #22d3ee88}
    .troo-watch-projection .troo-watch-actions{display:grid;gap:8px}
    .troo-watch-projection button{appearance:none;display:block;width:100%;min-height:44px;
      border:1px solid var(--watch-accent);border-radius:8px;background:linear-gradient(110deg,#122c43,#0b1528);
      color:#f0fdff;font:700 16px/1.25 system-ui,sans-serif;letter-spacing:.015em;
      padding:10px 12px;text-align:center;cursor:pointer;box-shadow:inset 0 0 10px #22d3ee12;
      transition:background .15s ease,box-shadow .15s ease}
    .troo-watch-projection button:hover,.troo-watch-projection button:focus-visible{
      background:#173c50;box-shadow:0 0 12px var(--watch-accent);outline:2px solid #d9faff;outline-offset:2px}
    .troo-watch-projection button:disabled{cursor:default;opacity:.7}
    .troo-watch-projection button[data-watch-action="close"]{min-height:36px;font-size:14px;
      background:#0b1929;color:#c7dbe9;border-color:#52778e}
    @media(max-width:480px){.troo-watch-projection{padding:12px}.troo-watch-projection button{font-size:15px}}
    @media(prefers-reduced-motion:reduce){.troo-watch-projection button{transition:none}}
  `;
  panel.appendChild(style);
  const title=document.createElement('div');
  title.className='troo-watch-heading';
  title.textContent='TROO-VERSE';
  panel.appendChild(title);
  const actions=document.createElement('div');
  actions.className='troo-watch-actions';
  panel.appendChild(actions);
  const definitions:[WatchAction,string,string][]=[
    ['dashboard','Dashboard','#67e8f9'],
    ['summon-imperial','Summon Imperial','#22d3ee'],
    ['summon-security','Summon Security','#c4b5fd'],
    ['dismiss-security','Dismiss Security','#fbbf24'],
    ['close','Close','#67e8f9']
  ];
  const buttons=new Map<WatchAction,HTMLButtonElement>();
  let active=false,ready=false;
  let imperial=false,security:WatchSecurityAction='hidden';
  for(const [action,label,accent] of definitions){
    const button=document.createElement('button');
    button.type='button';
    button.dataset.watchAction=action;
    button.textContent=label;
    button.style.setProperty('--watch-accent',accent);
    button.addEventListener('click',()=>{
      if(!active||!ready||button.hidden||button.disabled)return;
      onAction(action);
    });
    actions.appendChild(button);
    buttons.set(action,button);
  }
  host.appendChild(panel);
  const projected=new THREE.Vector3();
  function sync(){
    for(const [action,button] of buttons){
      button.hidden=action==='summon-imperial'?!imperial:
        action==='summon-security'?security!=='summon':
        action==='dismiss-security'?security!=='dismiss':false;
      button.disabled=!ready;
    }
  }
  sync();
  return {
    availability(nextImperial:boolean,nextSecurity:WatchSecurityAction){
      if(imperial===nextImperial&&security===nextSecurity)return;
      imperial=nextImperial;security=nextSecurity;sync();
    },
    update(anchor:THREE.Vector3,camera:THREE.Camera,reveal:number,canSelect:boolean){
      camera.updateMatrixWorld(true);
      projected.copy(anchor).project(camera);
      const w=host.clientWidth,h=host.clientHeight;
      if(w<=0||h<=0||![projected.x,projected.y,projected.z].every(Number.isFinite)||
         projected.z < -1||projected.z > 1){
        this.hide();return;
      }
      active=true;panel.hidden=false;
      if(ready!==canSelect){ready=canSelect;sync();}
      panel.style.opacity=String(reveal);
      const halfW=panel.offsetWidth/2,halfH=panel.offsetHeight/2;
      const clamp=(v:number,half:number,extent:number)=>
        half+12>=extent/2?extent/2:Math.max(half+12,Math.min(extent-half-12,v));
      panel.style.left=clamp((projected.x*.5+.5)*w,halfW,w)+'px';
      panel.style.top=clamp((-.5*projected.y+.5)*h,halfH,h)+'px';
    },
    hide(){
      active=false;ready=false;panel.hidden=true;sync();
    },
    dispose(){active=false;ready=false;panel.remove();}
  };
}

export function createWatchHologram(options?:WatchOverlayOptions){
  const root=new THREE.Group();
  root.name='TROO-VERSE wrist hologram';
  root.visible=false;

  const glassMaterial=new THREE.MeshBasicMaterial({
    color:'#073b63',
    transparent:true,
    opacity:.58,
    depthWrite:false,
    toneMapped:false,
    side:THREE.DoubleSide
  });

  const glass=new THREE.Mesh(
    new THREE.PlaneGeometry(1.55,.85),
    glassMaterial
  );
  glass.name='Holographic glass';
  root.add(glass);

  const edgeMaterial=new THREE.LineBasicMaterial({
    color:'#67e8f9',
    transparent:true,
    opacity:.95,
    depthWrite:false,
    toneMapped:false
  });

  const outline=new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-.775,-.425,.012),
      new THREE.Vector3(.775,-.425,.012),
      new THREE.Vector3(.775,.425,.012),
      new THREE.Vector3(-.775,.425,.012)
    ]),
    edgeMaterial
  );

  root.add(outline);

  const title=hologramLabel(
    'TROO-VERSE',1.34,.23,'#22d3ee'
  );

  title.mesh.position.set(0,.255,.025);
  root.add(title.mesh);

  const dashboard=hologramLabel(
    'Dashboard',1.22,.31,'#a78bfa'
  );

  dashboard.mesh.name='Watch Dashboard action';
  dashboard.mesh.position.set(0,-.015,.035);
  root.add(dashboard.mesh);

  const summon=hologramLabel(
    'Summon Imperial',1.22,.18,'#22d3ee'
  );

  summon.mesh.name='Watch Summon Imperial action';
  summon.mesh.position.set(0,-.145,.035);
  summon.mesh.visible=false;
  root.add(summon.mesh);

  const securitySummon=hologramLabel(
    'Summon Security',1.22,.16,'#a78bfa'
  );
  securitySummon.mesh.name='Watch Summon Security action';
  securitySummon.mesh.visible=false;
  root.add(securitySummon.mesh);

  const securityDismiss=hologramLabel(
    'Dismiss Security',1.22,.16,'#fbbf24'
  );
  securityDismiss.mesh.name='Watch Dismiss Security action';
  securityDismiss.mesh.visible=false;
  root.add(securityDismiss.mesh);

  const close=hologramLabel(
    'Close',.48,.18,'#67e8f9'
  );

  close.mesh.name='Watch Close action';
  close.mesh.position.set(.40,-.275,.035);
  root.add(close.mesh);

  const beamGeometry=new THREE.BufferGeometry();

  const beamPoints=new THREE.Float32BufferAttribute(
    new Float32Array(6),3
  );

  beamGeometry.setAttribute('position',beamPoints);

  const beamMaterial=new THREE.LineBasicMaterial({
    color:'#a78bfa',
    transparent:true,
    opacity:.8,
    depthWrite:false,
    toneMapped:false
  });

  const beam=new THREE.Line(
    beamGeometry,beamMaterial
  );

  beam.name='Wrist projection beam';
  beam.frustumCulled=false;
  root.add(beam);

  const towardsCamera=new THREE.Vector3();
  const localWrist=new THREE.Vector3();

  let ready=false;
  let summonAvailable=false;
  let securityAction:WatchSecurityAction='hidden';
  const overlay=options?createWatchOverlay(options):undefined;
  // Keep the physical wrist beam; the readable display is a native DOM layer.
  if(overlay){
    glassMaterial.visible=false;
    edgeMaterial.visible=false;
    for(const label of [title,dashboard,summon,securitySummon,securityDismiss,close])
      label.material.visible=false;
  }

  function layoutActions(){
    const securityVisible=securityAction!=='hidden';

    securitySummon.mesh.visible=securityAction==='summon';
    securityDismiss.mesh.visible=securityAction==='dismiss';

    if(securityVisible){
      title.mesh.position.y=.315;
      title.mesh.scale.y=.65;

      dashboard.mesh.position.y=.13;
      dashboard.mesh.scale.y=.45;

      summon.mesh.position.y=-.045;
      summon.mesh.scale.y=.85;

      const securityY=summonAvailable?-.215:-.045;
      securitySummon.mesh.position.set(0,securityY,.035);
      securityDismiss.mesh.position.set(0,securityY,.035);

      close.mesh.position.y=-.355;
      close.mesh.scale.y=.55;
    }else{
      title.mesh.position.y=.255;
      title.mesh.scale.y=1;

      dashboard.mesh.position.y=summonAvailable?.055:-.015;
      dashboard.mesh.scale.y=summonAvailable?.58:1;

      summon.mesh.position.y=-.145;
      summon.mesh.scale.y=1;

      close.mesh.position.y=summonAvailable?-.325:-.275;
      close.mesh.scale.y=summonAvailable?.78:1;
    }

    overlay?.availability(summonAvailable,securityAction);
    root.updateMatrixWorld(true);
  }

  function setSecurityAction(action:WatchSecurityAction){
    if(securityAction===action)return;
    securityAction=action;
    layoutActions();
  }

  function setSummonAvailable(enabled:boolean){
    summonAvailable=enabled;
    summon.mesh.visible=enabled;

    layoutActions();
  }

  function hide(){
    ready=false;
    root.visible=false;
    overlay?.hide();
  }

  function update(
    wrist:THREE.Vector3,
    camera:THREE.Camera,
    progress:number
  ){
    if(![
      wrist.x,wrist.y,wrist.z,progress
    ].every(Number.isFinite)||progress<=0){
      hide();
      return;
    }

    const amount=THREE.MathUtils.clamp(progress,0,1);

    const reveal=THREE.MathUtils.smoothstep(
      amount,0,1
    );

    root.visible=true;
    ready=amount>=.95;

    towardsCamera
      .subVectors(camera.position,wrist);

    towardsCamera.y=0;

    if(towardsCamera.lengthSq()>.0001){
      towardsCamera.normalize();
    }

    root.position
      .copy(wrist)
      .addScaledVector(towardsCamera,.65);

    root.position.y+=.50;

    root.lookAt(camera.position);

    root.scale.setScalar(.4+.6*reveal);

    glassMaterial.opacity=.58*reveal;
    edgeMaterial.opacity=.95*reveal;
    beamMaterial.opacity=.8*reveal;

    for(const label of [title,dashboard,summon,securitySummon,securityDismiss,close]){
      label.material.opacity=reveal;
    }

    root.updateMatrixWorld(true);

    localWrist.copy(wrist);
    root.worldToLocal(localWrist);

    beamPoints.setXYZ(
      0,localWrist.x,localWrist.y,localWrist.z
    );

    beamPoints.setXYZ(1,0,-.425,0);
    beamPoints.needsUpdate=true;
    overlay?.update(root.position,camera,reveal,ready);
  }

  function hit(raycaster:THREE.Raycaster):WatchAction|null{
    if(overlay||!root.visible||!ready)return null;

    const result=raycaster.intersectObjects(
      [
        dashboard.mesh,
        ...(summonAvailable?[summon.mesh]:[]),
        ...(securityAction==='summon'?[securitySummon.mesh]:[]),
        ...(securityAction==='dismiss'?[securityDismiss.mesh]:[]),
        close.mesh
      ],
      false
    )[0];

    if(result?.object===dashboard.mesh)return 'dashboard';
    if(summonAvailable&&result?.object===summon.mesh)
      return 'summon-imperial';

    if(securityAction==='summon'&&
       result?.object===securitySummon.mesh)
      return 'summon-security';

    if(securityAction==='dismiss'&&
       result?.object===securityDismiss.mesh)
      return 'dismiss-security';

    if(result?.object===close.mesh)return 'close';

    return null;
  }

  function dispose(){
    hide();
    overlay?.dispose();

    glass.geometry.dispose();
    glassMaterial.dispose();

    outline.geometry.dispose();
    edgeMaterial.dispose();

    beamGeometry.dispose();
    beamMaterial.dispose();

    for(const label of [title,dashboard,summon,securitySummon,securityDismiss,close]){
      label.mesh.geometry.dispose();
      label.material.dispose();
      label.texture.dispose();
    }

    root.removeFromParent();
    root.clear();
  }

  return {
    root,
    setSummonAvailable,
    setSecurityAction,
    update,
    hit,
    hide,
    dispose
  };
}

