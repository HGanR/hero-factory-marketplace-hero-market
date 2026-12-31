import * as THREE from 'three';

import {RoundedBoxGeometry} from
  'three/examples/jsm/geometries/RoundedBoxGeometry.js';


import type {VerseLayout} from
  '../../../lib/troo-world/verse-layout';

import {trooIdTerminalPose} from
  '../../../lib/troo-world/verse-service-terminal';

export const TROO_ID_MONITOR_NAME=
  'TROO ID interactive monitor';

export function createTrooIdMonitor(
  layout:VerseLayout
){
  const pose=trooIdTerminalPose(layout);

  if(!pose)return null;

  const group=new THREE.Group();

  group.name='TROO ID reception workstation';

  group.position.set(
    pose.screen.x,
    pose.screen.y,
    pose.screen.z
  );

  group.rotation.y=pose.screenYaw;

  const w=pose.screenWidth;
  const h=pose.screenHeight;
  const scale=w/1.2;

  const casing=new THREE.MeshStandardMaterial({
    color:0x101827,
    metalness:.75,
    roughness:.28
  });

  const violet=new THREE.MeshBasicMaterial({
    color:0x9b72ff
  });

  const cyan=new THREE.MeshBasicMaterial({
    color:0x22d3ee
  });

  function box(
    width:number,
    height:number,
    depth:number,
    material:THREE.Material,
    x=0,y=0,z=0
  ){
    const mesh=new THREE.Mesh(
      new RoundedBoxGeometry(width,height,depth,3,Math.min(0.025,(width),(height),(depth))*0.45),
      material
    );

    mesh.position.set(x,y,z);
    group.add(mesh);

    return mesh;
  }

  // Brushed metallic pedestal and desktop base.
  box(.12*scale,.30*scale,.14*scale,
    casing,0,-.49*scale,-.025*scale);

  box(.48*scale,.045*scale,.34*scale,
    casing,0,-.64*scale,.035*scale);

  // Visitor keyboard, positioned toward the front.
  box(.52*scale,.035*scale,.19*scale,
    casing,-.08*scale,-.64*scale,.48*scale);

  const keyMaterial=new THREE.MeshStandardMaterial({
    color:0x64748b,
    roughness:.65
  });

  for(let row=0;row<4;row++){
    for(let col=0;col<14;col++){
      box(.029*scale,.012*scale,.029*scale,
        keyMaterial,
        (-.305+col*.034)*scale,
        -.615*scale,
        (.415+row*.038)*scale
      );
    }
  }

  box(.46*scale,.008*scale,.012*scale,
    cyan,-.08*scale,-.615*scale,.57*scale);

  // Desktop mouse.
  const mouse=new THREE.Mesh(
    new THREE.SphereGeometry(.055*scale,16,12),
    casing
  );

  mouse.scale.set(1,.48,1.55);
  mouse.position.set(
    .36*scale,-.63*scale,.48*scale
  );

  group.add(mouse);

  // Metallic monitor enclosure.
  box(
    w+.12*scale,
    h+.12*scale,
    .12*scale,
    casing
  );

  // Illuminated screen surround.
  box(
    w+.045*scale,
    h+.045*scale,
    .015*scale,
    violet,
    0,0,.067*scale
  );

  const canvas=document.createElement('canvas');

  canvas.width=1280;
  canvas.height=720;

  const ctx=canvas.getContext('2d');

  if(!ctx){
    group.traverse(object=>{
      if(object instanceof THREE.Mesh)
        object.geometry.dispose();
    });

    casing.dispose();
      keyMaterial.dispose();
    violet.dispose();
    cyan.dispose();

    return null;
  }

  const gradient=ctx.createLinearGradient(
    0,0,1280,720
  );

  gradient.addColorStop(0,'#21183d');
  gradient.addColorStop(1,'#092b39');

  ctx.fillStyle=gradient;
  ctx.fillRect(0,0,1280,720);

  ctx.strokeStyle='#8b5cf6';
  ctx.lineWidth=3;
  ctx.strokeRect(32,32,1216,656);

  ctx.textAlign='center';

  ctx.fillStyle='#67e8f9';
  ctx.font='bold 110px Arial';
  ctx.fillText('TROO ID',640,220);

  ctx.fillStyle='#c4b5fd';
  ctx.font='32px Arial';
  ctx.fillText(
    'ENTERPRISE SERVICES',640,290
  );

  ctx.fillStyle='#ffffff';
  ctx.font='42px Arial';
  ctx.fillText(
    'Establish your enterprise',640,390
  );

  ctx.fillStyle='#6943bb';
  ctx.fillRect(340,460,600,100);

  ctx.fillStyle='#ffffff';
  ctx.font='bold 36px Arial';
  ctx.fillText(
    'TOUCH TO BEGIN',640,522
  );

  ctx.fillStyle='#94a3b8';
  ctx.font='24px Arial';
  ctx.fillText(
    'TRUEVERSE DIGITAL ENTERPRISE',640,635
  );

  const texture=new THREE.CanvasTexture(canvas);

  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;

  const displayMaterial=new THREE.MeshBasicMaterial({
    map:texture,
    toneMapped:false
  });

  const screen=new THREE.Mesh(
    new THREE.PlaneGeometry(w,h),
    displayMaterial
  );

  screen.name=TROO_ID_MONITOR_NAME;
  screen.position.z=.08*scale;

  group.add(screen);

  // Cyan illuminated lower bezel.
  box(
    w,.025*scale,.02*scale,
    cyan,
    0,-h/2-.035*scale,.08*scale
  );

  return {
    group,
    screen,
    dispose(){
      group.removeFromParent();

      group.traverse(object=>{
        if(object instanceof THREE.Mesh)
          object.geometry.dispose();
      });

      texture.dispose();
      displayMaterial.dispose();
      casing.dispose();
      keyMaterial.dispose();
      violet.dispose();
      cyan.dispose();
    }
  };
}
