import * as THREE from 'three';

import {
  VERSE_AIRPORT_TERMINAL as T
} from '../../../lib/troo-world/verse-airport-terminal';

type ShellOptions={
  wallMaterial?:THREE.Material;
  includeCeiling?:boolean;
};

/**
 * Walkable architectural shell matching the original
 * airport terminal's calibrated dimensions.
 *
 * The original GLB is never modified on disk.
 */
export function createAirportTerminalShell(
  options:ShellOptions={}
){
  const root=new THREE.Group();

  root.name='TROO Airport walkable terminal shell';

  const wall=options.wallMaterial??
    new THREE.MeshStandardMaterial({
      color:'#b8c3cb',
      roughness:.75,
      metalness:.06
    });

  const metal=new THREE.MeshStandardMaterial({
    color:'#344958',
    metalness:.55,
    roughness:.35
  });

  const floor=new THREE.MeshStandardMaterial({
    color:'#82939e',
    roughness:.34,
    metalness:.12
  });

  const glass=new THREE.MeshStandardMaterial({
    color:'#a1d5eb',
    transparent:true,
    opacity:.28,
    roughness:.16,
    metalness:.08,
    depthWrite:false,
    side:THREE.DoubleSide
  });

  const ceiling=new THREE.MeshStandardMaterial({
    color:'#dce6ec',
    roughness:.82
  });

  const light=new THREE.MeshBasicMaterial({
    color:'#9feaff',
    toneMapped:false
  });

  function box(
    name:string,
    minX:number,maxX:number,
    minY:number,maxY:number,
    minZ:number,maxZ:number,
    material:THREE.Material
  ){
    const mesh=new THREE.Mesh(
      new THREE.BoxGeometry(
        maxX-minX,
        maxY-minY,
        maxZ-minZ
      ),
      material
    );

    mesh.name=name;

    mesh.position.set(
      (minX+maxX)/2,
      (minY+maxY)/2,
      (minZ+maxZ)/2
    );

    mesh.castShadow=true;
    mesh.receiveShadow=true;

    root.add(mesh);

    return mesh;
  }

  const thickness=T.wallThickness;

  const frontInner=T.maxZ-thickness;
  const rearInner=T.minZ+thickness;

  const leftInner=T.minX+thickness;
  const rightInner=T.maxX-thickness;

  // Continuous passenger floor.
  box(
    'Airport concourse floor',
    T.minX,T.maxX,
    T.baseHeight,T.floorHeight,
    T.minZ,T.maxZ,
    floor
  );

  // Preserve full terminal width and depth.
  box(
    'Terminal west structural wall',
    T.minX,leftInner,
    T.floorHeight,T.roofHeight,
    T.minZ,T.maxZ,
    wall
  );

  box(
    'Terminal east structural wall',
    rightInner,T.maxX,
    T.floorHeight,T.roofHeight,
    T.minZ,T.maxZ,
    wall
  );

  // Front passenger facade with a true central opening.
  for(const [minX,maxX] of [
    [leftInner,-T.doorHalfWidth],
    [T.doorHalfWidth,rightInner]
  ]){
    box(
      'Terminal front lower facade',
      minX,maxX,
      T.floorHeight,1.45,
      frontInner,T.maxZ,
      wall
    );

    box(
      'Terminal front glazing',
      minX,maxX,
      1.45,4.65,
      T.maxZ-.09,T.maxZ-.04,
      glass
    );

    box(
      'Terminal front upper facade',
      minX,maxX,
      4.65,T.roofHeight,
      frontInner,T.maxZ,
      wall
    );
  }

  // The lintel is above the pedestrian clearance.
  box(
    'Terminal entrance lintel',
    -T.doorHalfWidth,T.doorHalfWidth,
    T.doorHeight,T.roofHeight,
    frontInner,T.maxZ,
    wall
  );

  for(const side of [-1,1]){
    const x=side*(T.doorHalfWidth+.08);

    box(
      'Terminal entrance structural jamb',
      x-.08,x+.08,
      T.floorHeight,T.doorHeight,
      T.maxZ-.28,T.maxZ+.06,
      metal
    );

    box(
      'Terminal entrance illuminated trim',
      x-.015,x+.015,
      .22,T.doorHeight-.08,
      T.maxZ+.06,T.maxZ+.08,
      light
    );
  }

  box(
    'Terminal entrance illuminated header',
    -T.doorHalfWidth,T.doorHalfWidth,
    T.doorHeight+.04,T.doorHeight+.09,
    T.maxZ+.06,T.maxZ+.08,
    light
  );

  // Panoramic runway-facing windows.
  box(
    'Terminal rear lower wall',
    leftInner,rightInner,
    T.floorHeight,1.05,
    T.minZ,rearInner,
    wall
  );

  box(
    'Terminal rear panoramic glazing',
    leftInner,rightInner,
    1.05,4.8,
    T.minZ+.08,T.minZ+.13,
    glass
  );

  box(
    'Terminal rear structural header',
    leftInner,rightInner,
    4.8,T.roofHeight,
    T.minZ,rearInner,
    wall
  );

  for(let x=-40;x<=40;x+=4){
    box(
      'Terminal rear glazing mullion',
      x-.055,x+.055,
      1.05,4.8,
      T.minZ+.03,T.minZ+.20,
      metal
    );
  }

  // Front glazing divisions avoid the clear doorway.
  for(let x=-40;x<=40;x+=4){
    if(Math.abs(x)<T.doorHalfWidth+.2)
      continue;

    box(
      'Terminal front glazing mullion',
      x-.055,x+.055,
      1.45,4.65,
      T.maxZ-.18,T.maxZ,
      metal
    );
  }

  // Exterior rendering retains the original airport roof.
  // A standalone interior receives its own ceiling.
  if(options.includeCeiling!==false){
    box(
      'Terminal concourse ceiling',
      leftInner,rightInner,
      T.roofHeight-.20,T.roofHeight,
      rearInner,frontInner,
      ceiling
    );
  }else{
    ceiling.dispose();
  }

  root.updateMatrixWorld(true);

  return root;
}


/**
 * Replace only the calibrated terminal body mesh.
 * Retain original roof, tower, apron, aircraft,
 * runway and all other authored GLB meshes.
 */
export function replaceAirportTerminalBody(
  model:THREE.Object3D
){
  const candidates:THREE.Mesh[]=[];

  model.updateMatrixWorld(true);

  model.traverse((object:THREE.Object3D)=>{
    const mesh=object as THREE.Mesh;

    if(!mesh.isMesh)return;

    if(
      !Array.isArray(mesh.material)&&
      mesh.material.name==='terminal'
    )candidates.push(mesh);
  });

  if(candidates.length!==1)
    throw new Error(
      'Unexpected airport terminal geometry.'
    );

  const original=candidates[0];

  const bounds=new THREE.Box3()
    .setFromObject(original);

  const calibrated=[
    [bounds.min.x,T.minX],
    [bounds.max.x,T.maxX],
    [bounds.min.z,T.minZ],
    [bounds.max.z,T.maxZ],
    [bounds.min.y,T.baseHeight],
    [bounds.max.y,T.roofHeight]
  ];

  if(calibrated.some(
    ([actual,expected])=>
      Math.abs(actual-expected)>.035
  ))throw new Error(
    'Airport terminal bounds require recalibration.'
  );

  const shell=createAirportTerminalShell({
    wallMaterial:original.material as THREE.Material,
    includeCeiling:false
  });

  // Maintain the existing physically repeated stone
  // texture mapping on replacement wall surfaces.
  shell.traverse((object:THREE.Object3D)=>{
    const mesh=object as THREE.Mesh;

    if(
      !mesh.isMesh||
      mesh.material!==original.material
    )return;

    const position=mesh.geometry.attributes.position;
    const normal=mesh.geometry.attributes.normal;

    const uv:number[]=[];

    const period=1.65;

    for(let i=0;i<position.count;i++){
      const x=position.getX(i)+mesh.position.x;
      const y=position.getY(i)+mesh.position.y;
      const z=position.getZ(i)+mesh.position.z;

      const nx=Math.abs(normal.getX(i));
      const ny=Math.abs(normal.getY(i));
      const nz=Math.abs(normal.getZ(i));

      uv.push(
        (nx>ny&&nx>nz?z:x)/period,
        (ny>=nx&&ny>=nz?-z:y)/period
      );
    }

    mesh.geometry.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(uv,2)
    );
  });

  original.removeFromParent();

  let sharedGeometry=false;

  model.traverse((object:THREE.Object3D)=>{
    const mesh=object as THREE.Mesh;

    if(
      mesh.isMesh&&
      mesh.geometry===original.geometry
    )sharedGeometry=true;
  });

  if(!sharedGeometry)
    original.geometry.dispose();

  model.add(shell);

  model.updateMatrixWorld(true);

  return shell;
}
