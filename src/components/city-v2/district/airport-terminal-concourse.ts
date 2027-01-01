import * as THREE from 'three';

import {
  VERSE_AIRPORT_TERMINAL as T,
  AIRPORT_TERMINAL_FURNITURE,
  AIRPORT_DEPARTURE_DISPLAY
} from '../../../lib/troo-world/verse-airport-terminal';

export function createAirportTerminalConcourse(){
  const group=new THREE.Group();

  group.name='TROO Airport passenger concourse';

  const metal=new THREE.MeshStandardMaterial({
    color:'#344454',
    roughness:.32,
    metalness:.65
  });

  const upholstery=new THREE.MeshStandardMaterial({
    color:'#263e51',
    roughness:.9,
    metalness:.02
  });

  const chrome=new THREE.MeshStandardMaterial({
    color:'#aabac4',
    roughness:.23,
    metalness:.8
  });

  const cyan=new THREE.MeshBasicMaterial({
    color:'#29d9f4',
    toneMapped:false
  });

  const white=new THREE.MeshBasicMaterial({
    color:'#e0f5ff',
    toneMapped:false
  });

  const casing=new THREE.MeshStandardMaterial({
    color:'#101d2a',
    metalness:.50,
    roughness:.3
  });

  function box(
    parent:THREE.Group,
    name:string,
    w:number,h:number,d:number,
    x:number,y:number,z:number,
    material:THREE.Material
  ){
    const mesh=new THREE.Mesh(
      new THREE.BoxGeometry(w,h,d),
      material
    );

    mesh.name=name;
    mesh.position.set(x,y,z);

    mesh.castShadow=true;
    mesh.receiveShadow=true;

    parent.add(mesh);

    return mesh;
  }

  const floor=T.floorHeight;

  // Passenger seating is constrained to the exact
  // previously validated furniture footprints.
  AIRPORT_TERMINAL_FURNITURE.forEach((r,index)=>{
    const bank=new THREE.Group();

    bank.name='Airport seating bank '+index;

    group.add(bank);

    const centerZ=(r.minZ+r.maxZ)/2;
    const centerX=(r.minX+r.maxX)/2;

    const width=r.maxX-r.minX;

    box(
      bank,'Seating support beam',
      width-.35,.10,.14,
      centerX,floor+.32,centerZ,
      chrome
    );

    const seats=Math.floor((width-.4)/.95);

    const startX=centerX-(seats-1)*.95/2;

    for(let i=0;i<seats;i++){
      const x=startX+i*.95;

      for(const side of [-1,1]){
        const z=centerZ+side*.53;

        box(
          bank,'Passenger seat cushion',
          .82,.15,.66,
          x,floor+.49,z,
          upholstery
        );

        box(
          bank,'Passenger backrest',
          .82,.57,.16,
          x,floor+.81,
          centerZ+side*.17,
          upholstery
        );

        box(
          bank,'Passenger seat support',
          .08,.40,.38,
          x,floor+.24,z,
          chrome
        );
      }

      box(
        bank,'Passenger armrest',
        .06,.08,.62,
        x+.44,floor+.73,centerZ+.52,
        metal
      );

      box(
        bank,'Passenger armrest',
        .06,.08,.62,
        x+.44,floor+.73,centerZ-.52,
        metal
      );
    }
  });

  // Central wayfinding strips remain flush with floor.
  for(const side of [-1,1]){
    box(
      group,'Concourse aisle guide',
      .075,.008,9.1,
      side*2.2,floor+.005,-134,
      cyan
    );
  }

  // Ceiling fixtures do not intrude into headroom.
  for(let x=-40;x<=40;x+=8){
    box(
      group,'Concourse ceiling light housing',
      5.8,.12,.55,
      x,T.roofHeight-.35,-134,
      metal
    );

    box(
      group,'Concourse ceiling light diffuser',
      5.55,.04,.42,
      x,T.roofHeight-.43,-134,
      white
    );
  }

  const d=AIRPORT_DEPARTURE_DISPLAY;

  box(
    group,'Departure board enclosure',
    d.width+.28,d.height+.20,.25,
    d.x,d.y,d.z,
    casing
  );

  box(
    group,'Departure board cyan header',
    d.width,.045,.045,
    d.x,d.y+d.height/2+.045,d.z+.145,
    cyan
  );

  box(
    group,'Departure board cyan footer',
    d.width,.045,.045,
    d.x,d.y-d.height/2-.045,d.z+.145,
    cyan
  );

  const canvas=document.createElement('canvas');

  canvas.width=2048;
  canvas.height=768;

  const ctx=canvas.getContext('2d');

  if(ctx){
    const gradient=ctx.createLinearGradient(
      0,0,2048,768
    );

    gradient.addColorStop(0,'#10243b');
    gradient.addColorStop(1,'#1a1738');

    ctx.fillStyle=gradient;

    ctx.fillRect(0,0,2048,768);

    ctx.strokeStyle='#22d3ee';
    ctx.lineWidth=5;
    ctx.strokeRect(24,24,2000,720);

    ctx.textAlign='center';

    ctx.fillStyle='#67e8f9';
    ctx.font='bold 68px Arial';

    ctx.fillText('TROO AIRPORT',1024,125);

    ctx.fillStyle='#ffffff';
    ctx.font='bold 126px Arial';

    ctx.fillText('DEPARTURES',1024,310);

    ctx.fillStyle='#c9d9e8';
    ctx.font='44px Arial';

    ctx.fillText(
      'Explore available virtual-world destinations',
      1024,415
    );

    ctx.fillStyle='#164e63';
    ctx.fillRect(520,490,1008,150);

    ctx.strokeStyle='#67e8f9';
    ctx.strokeRect(520,490,1008,150);

    ctx.fillStyle='#ffffff';
    ctx.font='bold 57px Arial';

    ctx.fillText(
      'SELECT TO VIEW SCHEDULE',
      1024,583
    );
  }

  const texture=new THREE.CanvasTexture(canvas);

  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;

  const screenMaterial=new THREE.MeshBasicMaterial({
    map:texture,
    toneMapped:false
  });

  const display=new THREE.Mesh(
    new THREE.PlaneGeometry(d.width,d.height),
    screenMaterial
  );

  display.name='Airport interactive departure display';

  display.position.set(d.x,d.y,d.z+.132);

  group.add(display);

  group.updateMatrixWorld(true);

  return {
    group,
    display,

    dispose(){
      const geometries=new Set<THREE.BufferGeometry>();
      const materials=new Set<THREE.Material>();

      group.traverse((object:THREE.Object3D)=>{
        const mesh=object as THREE.Mesh;

        if(!mesh.isMesh)return;

        geometries.add(mesh.geometry);

        for(const material of (
          Array.isArray(mesh.material)
            ?mesh.material:[mesh.material]
        ))materials.add(material);
      });

      group.removeFromParent();

      geometries.forEach(g=>g.dispose());
      materials.forEach(m=>m.dispose());

      texture.dispose();
      group.clear();
    }
  };
}
