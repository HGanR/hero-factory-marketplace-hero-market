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

export function createWatchHologram(){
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
  }

  function hit(raycaster:THREE.Raycaster):WatchAction|null{
    if(!root.visible||!ready)return null;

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
