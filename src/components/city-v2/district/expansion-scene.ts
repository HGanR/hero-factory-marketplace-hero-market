import * as THREE from 'three';
import {renovateStadium} from '../../../lib/troo-world/stadium-renovation';
import {cloneStadiumExterior,stadiumSignagePlacement,STADIUM_TICKER_TEXT} from '../../../lib/troo-world/stadium-signage';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {replaceAirportTerminalBody} from './airport-terminal-shell';
import {AIRPORT_VIEWING_APRON,AIRPORT_DROPOFFS,AIRPORT_HELIPAD,HELIPAD_SUPPORT_BOUNDS,EXPANSION_ROADS,PARCELS,POPULATED_ASSETS,POPULATED_BUDGET,inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
import {placementMatrix,type DistrictMaps} from './district-scene';
import {MEMBER_SLOTS,type MemberAsset,findPlacement,placementRect,LANDMARK_IDS,ROAD_RECTS,ROAD_SPECS,streetDefinitions,streetName,STREET_SOLIDS,inside,type VerseLayout} from '../../../lib/troo-world/verse-layout';
import {buildingWalkway} from '../../../lib/troo-world/verse-navigation';
export type PreviewSession={dispose:()=>void;updateView:(x:number,z:number,overview:boolean)=>boolean;updateCoast:(day:number,sky:THREE.Color,time:number)=>void};
const check=(signal:AbortSignal)=>{if(signal.aborted)throw Error('Review cancelled.');};
async function readAsset(url:string,signal:AbortSignal,budget:number){
 const response=await fetch(url,{signal,redirect:'error'});
 if(!response.ok||!response.body)throw Error('Original model unavailable: '+url.split('/').pop());
 if(Number(response.headers.get('content-length'))>budget)throw Error('City model exceeds the download budget.');
 const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>budget){await reader.cancel();throw Error('City model exceeds the download budget.');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const buffer=new Uint8Array(size);let at=0;for(const chunk of chunks){buffer.set(chunk,at);at+=chunk.byteLength;}
 return buffer.buffer;
}
function textureDimensions(image:unknown){
 if(!image||typeof image!=='object'||
    !('width' in image)||!('height' in image)||
    typeof image.width!=='number'||
    typeof image.height!=='number')
  return {w:NaN,h:NaN};
 return {w:image.width,h:image.height};
}

function resources(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse(o=>{if((o as THREE.Mesh).isMesh){const mesh=o as THREE.Mesh;geometries.add(mesh.geometry);for(const m of (Array.isArray(mesh.material)?mesh.material:[mesh.material])){materials.add(m);for(const v of Object.values(m))if(v instanceof THREE.Texture)textures.add(v);}}});
 return {textures,dispose(){for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures){t.dispose();const image=t.image;if(image&&typeof image==='object'&&'close' in image&&typeof image.close==='function')image.close();}}};
}
/** Strengthen the actual authored luminous strips and ceiling fixtures in imported
 * buildings. No bounding-box overlays, no material recoloring, no extra draw calls.
 * Leave glass, signs/displays, foliage, floors and non-light surfaces untouched. */
export function enhanceBuildingLighting(model:THREE.Object3D){
 const seen=new Set<THREE.Material>();
 model.traverse(o=>{
  const mesh=o as THREE.Mesh;if(!mesh.isMesh)return;
  for(const candidate of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
   const m=candidate as THREE.MeshStandardMaterial;if(!m.isMeshStandardMaterial||seen.has(m))continue;
   seen.add(m);
   const name=m.name.toLowerCase();
   if(/glass|glazing/.test(name)&&!m.transparent&&m.emissive.getHex()===0){
    m.emissive.set('#254b62');m.emissiveIntensity=.18;m.emissiveMap=m.map;m.userData.trooArchitecturalGlazing=true;continue;
   }
   if(m.emissive.getHex()===0)continue;
   // Preserve authored hues and maps; cap potentially overexposed signs and trims.
   const sign=/sign|letter|display|emblem|logo|text/.test(name);
   const glass=/glass|glazing/.test(name);
   m.emissiveIntensity=Math.min(m.emissiveIntensity,sign?.48:glass?.55:1.05);
   m.userData.trooArchitecturalCap=sign?.60:glass?.85:1.25;

  }
 });
}
/** Small baked-style signboards, no realtime lights, shaders or external assets. */
function airportSign(root:THREE.Object3D,name:string,headline:string,detail:string,x:number,y:number,z:number,w:number,h:number,yaw=0){
 let map:THREE.CanvasTexture|undefined;
 if(typeof document!=='undefined'){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=256;
  const ctx=canvas.getContext('2d');
  if(ctx){
   ctx.scale(2,2);ctx.fillStyle='#0c2432';ctx.fillRect(0,0,512,128);ctx.strokeStyle='#75d9df';ctx.lineWidth=5;ctx.strokeRect(4,4,504,120);
   ctx.fillStyle='#f0fcff';ctx.font='bold 38px sans-serif';ctx.textAlign='center';ctx.fillText(headline,256,52,474);
   ctx.fillStyle='#9ae6e7';ctx.font='bold 25px sans-serif';ctx.fillText(detail,256,97,474);
   map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  }
 }
 const board=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({color:map?'#ffffff':'#0c2432',map:map??null,side:THREE.DoubleSide,toneMapped:false}));
 board.name=name;board.position.set(x,y,z);board.rotation.y=yaw;root.add(board);
}
function airportInstances(root:THREE.Object3D,name:string,geometry:THREE.BufferGeometry,material:THREE.Material,points:readonly (readonly number[])[]){
 const mesh=new THREE.InstancedMesh(geometry,material,points.length),matrix=new THREE.Matrix4();
 for(const [i,p] of points.entries())mesh.setMatrixAt(i,matrix.makeTranslation(p[0],p[1],p[2]));
 mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();mesh.name=name;root.add(mesh);return mesh;
}
const glow=(color:string)=>new THREE.MeshBasicMaterial({color,toneMapped:false});
function roundedPane(w:number,h:number,depth:number){
 const r=Math.min(w,h)*.24,x=-w/2,y=-h/2,s=new THREE.Shape();
 s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);
 const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:false,curveSegments:4});g.translate(0,0,-depth/2);return g;
}
/** The source preview contains two parked jets. Remove only the gate jet's
 * indexed faces, retaining the larger east-apron original and service truck.
 * The original GLB bytes, livery and source normals remain untouched. */
export function removeDuplicateGateJet(model:THREE.Object3D){
 model.traverse(o=>{
  const mesh=o as THREE.Mesh;if(!mesh.isMesh||Array.isArray(mesh.material))return;
  const name=mesh.material.name;
  if(!/^plane_|^strut$|^tire$/.test(name))return;
  const g=mesh.geometry,p=g.getAttribute('position'),idx=g.index;if(!idx)return;
  const keep:number[]=[];
  for(let i=0;i<idx.count;i+=3){const a=idx.getX(i),b=idx.getX(i+1),c=idx.getX(i+2),x=(p.getX(a)+p.getX(b)+p.getX(c))/3;
   if(x>85||name==='tire'&&x>10)keep.push(a,b,c);
  }
  g.setIndex(keep);
 });
}
/** Refine the retained airframe's original circular fuselage rings at runtime.
 * All longitudinal stations and color/livery components stay at the supplied
 * coordinates; only the angular tessellation and in-between profile improve. */
export function refineAirlinerBody(mesh:THREE.Mesh){
 const g=mesh.geometry,p=g.getAttribute('position'),rings=new Map<number,{x:number;loY:number;hiY:number;loZ:number;hiZ:number}>();
 for(let i=0;i<p.count;i++){const x=p.getX(i);if(x<85)continue;const key=Math.round(x*1000),y=p.getY(i),z=p.getZ(i),r=rings.get(key);
  if(r){r.loY=Math.min(r.loY,y);r.hiY=Math.max(r.hiY,y);r.loZ=Math.min(r.loZ,z);r.hiZ=Math.max(r.hiZ,z);}else rings.set(key,{x,loY:y,hiY:y,loZ:z,hiZ:z});
 }
 const source=[...rings.values()].sort((a,b)=>a.x-b.x);if(source.length<12)return;
 const center=source.reduce((a,r)=>a.add(new THREE.Vector2((r.loY+r.hiY)/2,(r.loZ+r.hiZ)/2)),new THREE.Vector2()).divideScalar(source.length);
 const profile=source.map(r=>({x:r.x,r:Math.max(0,(r.hiY-r.loY+r.hiZ-r.loZ)/4)}));
 const points:THREE.Vector2[]=[];
 for(let i=0;i<profile.length-1;i++){const a=profile[i],b=profile[i+1],d=b.x-a.x,slope=(b.r-a.r)/d;
  const before=i?(a.r-profile[i-1].r)/(a.x-profile[i-1].x):slope,after=i+2<profile.length?(profile[i+2].r-b.r)/(profile[i+2].x-b.x):slope;
  const tangent=(u:number,v:number)=>u*v<=0?0:2*u*v/(u+v),m0=tangent(before,slope),m1=tangent(slope,after);
  const steps=Math.max(2,Math.ceil(d/.2));for(let j=0;j<steps;j++){const t=j/steps,t2=t*t,t3=t2*t,rad=(2*t3-3*t2+1)*a.r+(t3-2*t2+t)*d*m0+(-2*t3+3*t2)*b.r+(t3-t2)*d*m1;points.push(new THREE.Vector2(Math.max(0,rad),a.x+t*d));}
 }
 const end=profile.at(-1)!;points.push(new THREE.Vector2(end.r,end.x));if(end.r>.001)points.push(new THREE.Vector2(0,end.x));
 const detailed=new THREE.LatheGeometry(points,64);detailed.rotateZ(-Math.PI/2);detailed.translate(0,center.x,center.y);detailed.computeBoundingSphere();
 mesh.geometry=detailed;g.dispose();mesh.name='Original airliner refined fuselage';
}
function airportDetail(model:THREE.Object3D,maps:DistrictMaps){
 removeDuplicateGateJet(model);
 // Preserve the original airframe, livery and source normals. Reuse Meridian's
 // physically repeated paving, stone and glass texture maps on airport surfaces.
 model.traverse(o=>{
  const mesh=o as THREE.Mesh,m=mesh.material as THREE.MeshStandardMaterial;if(!mesh.isMesh||!m?.isMeshStandardMaterial)return;
  const name=m.name;
  const map=name==='runway'||name==='taxi'?maps.asphalt:name==='apron'?maps.paving:name==='terminal'||name==='tower'?maps.limestone:name==='glass_dark'?maps['glass-blue']:null;
  if(map){const pos=mesh.geometry.attributes.position,normal=mesh.geometry.attributes.normal,uv:number[]=[];
   const period=name==='runway'||name==='taxi'?2.5:1.65;
   for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),nx=Math.abs(normal.getX(i)),ny=Math.abs(normal.getY(i)),nz=Math.abs(normal.getZ(i));uv.push((nx>ny&&nx>nz?z:x)/period,(ny>=nx&&ny>=nz?-z:y)/period);}
   mesh.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));m.map=map;m.needsUpdate=true;
  }
  if(name==='plane_white'||name==='plane_blue'||name==='plane_gray'){m.roughness=.29;m.metalness=.16;}
  if(name==='glass_dark'){m.emissive.set('#285677');m.emissiveIntensity=.45;}
 });
 replaceAirportTerminalBody(model);
 const glazing=new THREE.MeshStandardMaterial({color:'#97bdd1',map:maps['glass-blue'],roughness:.24,metalness:.1,emissive:'#28516c',emissiveIntensity:.35});
 const panes:number[][]=[],mullions:number[][]=[],lamps:number[][]=[];
 for(let x=-40;x<=40;x+=4){if(x!==0)panes.push([x,3.1,-125.91]);mullions.push([x-2,3.1,-125.85]);lamps.push([x,5.7,-125.83]);}
 airportInstances(model,'Terminal glazed passenger facade',new THREE.BoxGeometry(3.80,3,.065),glazing,panes);
 airportInstances(model,'Terminal aluminium mullions',new THREE.BoxGeometry(.12,3.1,.12),new THREE.MeshStandardMaterial({color:'#52626d',metalness:.55,roughness:.32}),mullions);
 airportInstances(model,'Terminal canopy lights',new THREE.BoxGeometry(2.6,.08,.10),glow('#d8efff'),lamps);
 // Physical fascia channels and narrow diffusers sit below the existing canopy lamps.
 const fascia=lamps.map(([x])=>[x,5.42,-125.84]);
 airportInstances(model,'Terminal recessed light channels',new THREE.BoxGeometry(3.82,.16,.14),new THREE.MeshStandardMaterial({color:'#1d3340',metalness:.45,roughness:.38}),fascia);
 airportInstances(model,'Terminal cyan fascia piping',new THREE.BoxGeometry(3.72,.055,.035),glow('#6bdeff'),fascia.map(([x,y,z])=>[x,y,z+.081]));
 const pillars:number[][]=[];for(let x=-42;x<=42;x+=6)if(x!==0)pillars.push([x,2.86,-126.16]);
 airportInstances(model,'Terminal structural exterior columns',new THREE.BoxGeometry(.24,5.6,.32),new THREE.MeshStandardMaterial({color:'#667682',metalness:.45,roughness:.4}),pillars);


 const blue:number[][]=[],white:number[][]=[];
 for(let x=-143;x<=143;x+=5){for(const edge of [-1,1]){blue.push([x,.14,-190.155+edge*5.75]);}if(Math.abs(x)<138)white.push([x,.145,-190.155]);}
 airportInstances(model,'Runway blue edge lights',new THREE.SphereGeometry(.105,8,6),glow('#369aff'),blue);
 airportInstances(model,'Runway white centre lights',new THREE.SphereGeometry(.065,8,6),glow('#e9f7ff'),white);
 // Ray-cast each individual pane onto the retained aircraft, rather than
 // placing a flat black bar or hidden windows inside the fuselage.
 const fuselage:THREE.Mesh[]=[];
 model.traverse(o=>{const m=o as THREE.Mesh;if(m.isMesh&&!Array.isArray(m.material)&&m.material.name==='plane_white'){refineAirlinerBody(m);fuselage.push(m);
  // Smooth coincident body vertices only; preserve indexed geometry and livery.
  const p=m.geometry.getAttribute('position'),n=m.geometry.getAttribute('normal'),sum=new Map<string,THREE.Vector3>(),v=new THREE.Vector3();
  const key=(i:number)=>[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Math.round(v*10000)).join(',');
  for(let i=0;i<p.count;i++){v.fromBufferAttribute(n,i);const k=key(i),old=sum.get(k);if(old)old.add(v);else sum.set(k,v.clone());}
  for(let i=0;i<p.count;i++){const a=sum.get(key(i))!.clone().normalize();n.setXYZ(i,a.x,a.y,a.z);}n.needsUpdate=true;
 }});
 model.updateMatrixWorld(true);
 const frames:THREE.Matrix4[]=[],windows:THREE.Matrix4[]=[],cockpit:THREE.Matrix4[]=[],doors:THREE.Matrix4[]=[];
 const ray=new THREE.Raycaster(),normal=new THREE.Vector3(),up=new THREE.Vector3(0,0,1);
 const pane=(x:number,y:number,side:number,offset:number)=>{
  ray.set(new THREE.Vector3(x,y,-160+side*5),new THREE.Vector3(0,0,-side));
  const hit=ray.intersectObjects(fuselage,false)[0];if(!hit?.face)return null;
  normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);if(normal.z*side<0)normal.negate();
  // Keep the pane upright relative to the cabin while wrapping it against the body.
  const q=new THREE.Quaternion().setFromUnitVectors(up,normal);
  return new THREE.Matrix4().compose(hit.point.clone().addScaledVector(normal,offset),q,new THREE.Vector3(1,1,1));
 };
 for(const side of [-1,1]){
  for(let i=0;i<18;i++){const x=97.55+i*.76,y=3.14,a=pane(x,y,side,.047),b=pane(x,y,side,.085);if(a&&b){frames.push(a);windows.push(b);}}
  for(const x of [94.8,95.63]){const p=pane(x,3.34,side,.075);if(p)cockpit.push(p);}
  for(const x of [96.65,111.5]){const p=pane(x,2.83,side,.055);if(p)doors.push(p);}
 }
 const inst=(name:string,g:THREE.BufferGeometry,m:THREE.Material,matrices:THREE.Matrix4[])=>{const o=new THREE.InstancedMesh(g,m,matrices.length);matrices.forEach((a,i)=>o.setMatrixAt(i,a));o.instanceMatrix.needsUpdate=true;o.computeBoundingSphere();o.name=name;model.add(o);};
 const frame=new THREE.MeshStandardMaterial({color:'#a6b7c3',roughness:.3,metalness:.55}),window=new THREE.MeshStandardMaterial({color:'#152d40',roughness:.13,metalness:.18,emissive:'#4c748c',emissiveIntensity:.55});
 inst('Airliner window surrounds',roundedPane(.46,.42,.055),frame,frames);
 inst('Airliner individual cabin windows',roundedPane(.36,.32,.045),window,windows);
 inst('Airliner cockpit glazing',roundedPane(.64,.38,.07),new THREE.MeshStandardMaterial({color:'#122839',roughness:.12,metalness:.3,emissive:'#254b62',emissiveIntensity:.3}),cockpit);
 const doorShape=new THREE.Shape();doorShape.moveTo(-.36,-.64);doorShape.lineTo(.36,-.64);doorShape.lineTo(.36,.64);doorShape.lineTo(-.36,.64);doorShape.closePath();
 const hole=new THREE.Path();hole.moveTo(-.325,-.605);hole.lineTo(-.325,.605);hole.lineTo(.325,.605);hole.lineTo(.325,-.605);hole.closePath();doorShape.holes.push(hole);
 inst('Airliner passenger door seals',new THREE.ShapeGeometry(doorShape),new THREE.MeshStandardMaterial({color:'#647888',side:THREE.DoubleSide,roughness:.5}),doors);
 for(const [name,color,points] of [['Aircraft port nav lights','#ff283b',[[106.86,2.58,-149.46]]],['Aircraft starboard nav lights','#59ff8a',[[106.86,2.58,-170.54]]],['Aircraft landing lights','#fff6c4',[[98.18,1.90,-160.34],[98.18,1.90,-159.66]]]] as const)airportInstances(model,name,new THREE.SphereGeometry(.13,10,8),glow(color),points);
 // Segmented tower glazing, substantial rails and architectural vertical fins.
 const towerGlass=new THREE.MeshStandardMaterial({color:'#7aa5c3',map:maps['glass-blue'],roughness:.17,metalness:.28,emissive:'#496e95',emissiveIntensity:.65});
 const towerMetal=new THREE.MeshStandardMaterial({color:'#354654',roughness:.35,metalness:.65});
 const towerPanes:number[][]=[],towerMullions:number[][]=[];
 for(let i=0;i<5;i++){const d=(i-2)*.88;for(const side of [-1,1]){towerPanes.push([68.60+d,15.89,-133.81+side*2.48]);towerMullions.push([68.60+d-.43,15.89,-133.81+side*2.53]);}}
 airportInstances(model,'Control tower panoramic observation windows',new THREE.BoxGeometry(.80,1.83,.10),towerGlass,towerPanes);
 airportInstances(model,'Control tower window mullions',new THREE.BoxGeometry(.095,2,.12),towerMetal,towerMullions);
 const sidePanes:number[][]=[],sideMullions:number[][]=[];
 for(let i=0;i<5;i++)for(const side of [-1,1]){sidePanes.push([68.60+side*2.48,15.89,-133.81+(i-2)*.88]);sideMullions.push([68.60+side*2.53,15.89,-133.81+(i-2)*.88-.43]);}
 airportInstances(model,'Tower side observation windows',new THREE.BoxGeometry(.10,1.83,.80),towerGlass,sidePanes);
 airportInstances(model,'Tower side mullions',new THREE.BoxGeometry(.12,2,.095),towerMetal,sideMullions);
 const collars:number[][]=[];for(let y=1.2;y<14;y+=2.35)collars.push([68.60,y,-133.81]);
 airportInstances(model,'Tower structural shaft collars',new THREE.CylinderGeometry(1.54,1.54,.10,32),towerMetal,collars);
 const beams:number[][]=[];for(const y of [14.91,16.91])for(const side of [-1,1])beams.push([68.60,y,-133.81+side*2.52]);
 airportInstances(model,'Tower observation fascia',new THREE.BoxGeometry(4.96,.14,.16),glow('#79d9f9'),beams);
 airportInstances(model,'Control tower obstruction beacon',new THREE.SphereGeometry(.21,10,8),glow('#ff3345'),[[68.6,17.8,-133.8]]);
}
function helipadSupport(group:THREE.Group,maps:DistrictMaps){
 const b=HELIPAD_SUPPORT_BOUNDS,x=(b.minX+b.maxX)/2,z=(b.minZ+b.maxZ)/2;
 const box=(name:string,w:number,h:number,d:number,y:number,px:number,pz:number,material:THREE.Material)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);mesh.name=name;mesh.position.set(px,y,pz);group.add(mesh);};
 // Cloned map repeat keeps the shared street map unchanged.
 const stone=maps.limestone.clone();stone.repeat.set(4,2);stone.needsUpdate=true;
 box('Helipad operations pavilion',12,3.8,8,1.9,x,z,new THREE.MeshStandardMaterial({color:'#b8b8b0',map:stone,roughness:.8}));
 box('Operations pavilion roof',12.4,.22,8.4,3.9,x,z,new THREE.MeshStandardMaterial({color:'#26343e',roughness:.55}));
 box('Operations pavilion glazed front',10,2.5,.12,1.66,x,b.minZ-.07,new THREE.MeshStandardMaterial({color:'#305577',map:maps['glass-blue'],emissive:'#183a58',emissiveIntensity:.4,roughness:.22}));
 box('Operations pavilion illuminated fascia',11,.08,.12,3.5,x,b.minZ-.12,glow('#75e6ff'));
 const structural=new THREE.MeshStandardMaterial({color:'#354955',metalness:.48,roughness:.35});
 const glass=new THREE.MeshStandardMaterial({color:'#779eb9',map:maps['glass-blue'],metalness:.16,roughness:.21,emissive:'#305b75',emissiveIntensity:.65});
 const facade= b.minZ-.16;
 for(const side of [-1,1]){
  box('Operations glazed lobby wing',4,2.30,.09,1.8,x+side*3.45,facade,glass);
  for(let i=0;i<4;i++)box('Operations window mullion',.10,2.47,.18,1.8,x+side*(1.42+i*1.28),facade-.07,structural);
  box('Operations stone plinth',4.1,.4,.23,.3,x+side*3.45,facade,structural);
  for(let i=0;i<3;i++){box('Operations side glazing',.10,1.9,1.78,1.98,x+side*6.04,z-2.55+i*2.55,glass);box('Operations side mullion',.14,2.08,.10,1.98,x+side*6.08,z-3.45+i*2.55,structural);}
 }
 box('Operations recessed entry portal',2.35,2.65,.18,1.50,x,facade-.08,structural);
 box('Operations double glass doors',2.0,2.38,.10,1.44,x,facade-.19,glass);
 box('Operations door meeting stile',.07,2.4,.13,1.44,x,facade-.25,structural);
 box('Operations entrance canopy',4.4,.17,1.2,3.16,x,b.minZ-.55,structural);
 box('Operations canopy warm light',3.8,.04,.18,3.05,x,b.minZ-.78,glow('#ffe6bf'));

 const channel=new THREE.MeshStandardMaterial({color:'#253440',metalness:.4,roughness:.36}),violet=glow('#a886ff');
 for(const side of [-1,1]){
  box('Operations pavilion roof-edge channel',.15,.15,8.0,3.79,x+side*6.04,z,channel);
  box('Operations pavilion violet roof-edge piping',.04,.052,7.9,3.79,x+side*6.13,z,violet);
 }

 airportSign(group,'Helipad operations sign','TROO FLIGHT OPERATIONS','MEMBER HELICOPTER ACCESS',x,3.12,b.minZ-.16,8,.85,Math.PI);
 const markers:number[][]=[];for(let i=0;i<8;i++){const a=i*Math.PI/4;markers.push([AIRPORT_HELIPAD.x+9.25*Math.cos(a),.13,AIRPORT_HELIPAD.z+9.25*Math.sin(a)]);}
 airportInstances(group,'Helipad perimeter lamps',new THREE.SphereGeometry(.12,8,6),glow('#7affbf'),markers);
}
/** Street furniture is derived from the same road rectangles as the driving graph.
 * Sign faces are instanced per name, with both sides correctly oriented. */
export function addStreetFurniture(group:THREE.Group,layout:VerseLayout,extraReserved:readonly ReturnType<typeof placementRect>[]=[]){
 const streets=streetDefinitions(),occupied=layout.placements.filter(p=>p.enabled).map(placementRect);
 occupied.push(...extraReserved);
 const clear=(x:number,z:number)=>x>-204&&x<204&&z>-217&&z<224&&![...ROAD_RECTS,...occupied,...STREET_SOLIDS].some(r=>inside({minX:r.minX-.25,maxX:r.maxX+.25,minZ:r.minZ-.25,maxZ:r.maxZ+.25},{x,z}));
 const posts:number[][]=[],lampPosts:number[][]=[],signs=new Map<string,{street:typeof streets[number];x:number;z:number}[]>();
 const used=new Set<string>();
 const signSpot=(s:typeof streets[number],t:number)=>{
  // Avoid lane edges, building envelopes, and existing street furniture.
  for(const offset of [7.6,8.5,9.3,10.4])for(const along of [7.6,-7.6,9.6,-9.6,0])for(const side of [1,-1]){
   const x=s.axis==='x'?t+along:s.fixed+side*offset,z=s.axis==='x'?s.fixed+side*offset:t+along;
   if(!clear(x,z)||used.has(x.toFixed(1)+','+z.toFixed(1)))continue;
   used.add(x.toFixed(1)+','+z.toFixed(1));return {street:s,x,z};
  }
  return null;
 };
 for(const s of streets){
  const crosses=streets.filter(o=>o.axis!==s.axis&&o.fixed>=s.min&&o.fixed<=s.max&&s.fixed>=o.min&&s.fixed<=o.max&&ROAD_SPECS.some(r=>Math.abs((s.axis==='x'?r.z:r.x)-s.fixed)<.01&&(s.axis==='x'?r.w>r.d:r.d>r.w)&&o.fixed>=(s.axis==='x'?r.x-r.w/2:r.z-r.d/2)&&o.fixed<=(s.axis==='x'?r.x+r.w/2:r.z+r.d/2)));
  const entries=[];for(const cross of crosses){const p=signSpot(s,cross.fixed);if(p)entries.push(p);}
  if(!entries.length)for(let t=s.min+12;t<s.max-6;t+=12){const p=signSpot(s,t);if(p){entries.push(p);break;}}
  signs.set(s.id,entries);
  for(const p of entries)posts.push([p.x,1.235,p.z]);
  // Regular, restrained street lighting; core's actual poles are retained.
  if(s.id==='z:0')continue;
  for(let t=s.min+18;t<s.max-8;t+=24){
   const x=s.axis==='x'?t:s.fixed+6.6,z=s.axis==='x'?s.fixed+6.6:t;
   if(!ROAD_RECTS.some(r=>inside(r,s.axis==='x'?{x:t,z:s.fixed}:{x:s.fixed,z:t}))||!clear(x,z))continue;
   if(lampPosts.some(p=>Math.hypot(p[0]-x,p[2]-z)<12)||posts.some(p=>Math.hypot(p[0]-x,p[2]-z)<1.0))continue;
   lampPosts.push([x,2.7,z]);
  }
 }
 const metal=new THREE.MeshStandardMaterial({color:'#334754',roughness:.4,metalness:.55});
 airportInstances(group,'TROO street sign poles',new THREE.CylinderGeometry(.065,.09,2.47,10),metal,posts);
 const matrix=new THREE.Matrix4(),panels:THREE.Matrix4[]=[];
 for(const [id,entries] of signs){if(!entries.length)continue;const s=entries[0].street,name=streetName(layout,s);
  let map:THREE.CanvasTexture|undefined;
  if(typeof document!=='undefined'){const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=192;const c=canvas.getContext('2d');if(c){c.fillStyle='#103b51';c.fillRect(0,0,1024,192);c.strokeStyle='#6ce7ff';c.lineWidth=9;c.strokeRect(6,6,1012,180);c.fillStyle='#f1fbff';c.font='bold 77px sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(name,512,98,960);map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;}}
  const face=new THREE.InstancedMesh(new THREE.PlaneGeometry(3.1,.59),new THREE.MeshBasicMaterial({color:map?'#ffffff':'#103b51',map:map??null,toneMapped:false}),entries.length*2);
  face.name='Street sign · '+name;face.userData.streetId=id;
  entries.forEach(({x,z},i)=>{const yaw=s.axis==='x'?0:Math.PI/2,dx=Math.sin(yaw)*.051,dz=Math.cos(yaw)*.051;
   for(let j=0;j<2;j++){const k=j===0?1:-1;matrix.makeRotationY(yaw+j*Math.PI);matrix.setPosition(x+dx*k,2.78,z+dz*k);face.setMatrixAt(i*2+j,matrix);}
   const backing=new THREE.Matrix4().makeRotationY(yaw);backing.setPosition(x,2.78,z);panels.push(backing);
  });face.instanceMatrix.needsUpdate=true;face.computeBoundingSphere();group.add(face);
 }
 const back=new THREE.InstancedMesh(new THREE.BoxGeometry(3.17,.64,.095),metal,panels.length);panels.forEach((p,i)=>back.setMatrixAt(i,p));back.instanceMatrix.needsUpdate=true;back.computeBoundingSphere();back.name='TROO street sign housings';group.add(back);
 airportInstances(group,'TROO expansion street lamp poles',new THREE.CylinderGeometry(.085,.12,5.4,10),metal,lampPosts);
 airportInstances(group,'TROO expansion street lamp housings',new THREE.BoxGeometry(.66,.15,.37),metal,lampPosts.map(([x,,z])=>[x,5.44,z]));
 airportInstances(group,'TROO expansion street lamp diffusers',new THREE.BoxGeometry(.54,.06,.29),glow('#fff0c3'),lampPosts.map(([x,,z])=>[x,5.36,z]));
 // Baked radial pools provide illuminated roadway and pavement with no dynamic
 // point lights or costly realtime shadow pass. Runtime opacity follows local time.
 const size=64,pixels=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const i=(y*size+x)*4,r=Math.hypot((x+.5)/size*2-1,(y+.5)/size*2-1);pixels.set([255,224,162,Math.round(255*Math.max(0,1-r)**1.4)],i);}
 const tex=new THREE.DataTexture(pixels,size,size);tex.needsUpdate=true;tex.colorSpace=THREE.SRGBColorSpace;tex.generateMipmaps=true;tex.minFilter=THREE.LinearMipmapLinearFilter;tex.magFilter=THREE.LinearFilter;
 const poolPoints=[...lampPosts.map(([x,,z])=>[x,.055,z]),...[-1,1].flatMap(side=>[-65,-45,-24,-1,20,43,65].map(z=>[side*5.6,.055,z]))];
 const poolGeo=new THREE.PlaneGeometry(15,18);poolGeo.rotateX(-Math.PI/2);
 const pools=airportInstances(group,'TROO street light pools',poolGeo,new THREE.MeshBasicMaterial({map:tex,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:false}),poolPoints);pools.visible=false;pools.renderOrder=3;
 // Stable baked pools remain at the actual lamp positions, in every camera mode.
 // Do not recycle point lights or change shader light counts as the camera moves.
 return (_x:number,_z:number,_overview:boolean)=>false;

}
/** Landmark exteriors: school and LLC reproduce the existing procedural facade dimensions
 * and palette in compact Three geometry; stadium uses the original authored GLB shell. */
export async function landmarkExterior(id:string,signal:AbortSignal,loader=new GLTFLoader()){
 const model=new THREE.Group(),parcel=PARCELS.find(p=>p.id===id)!;
 const box=(name:string,x:number,y:number,z:number,w:number,h:number,d:number,m:THREE.Material)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);mesh.name=name;mesh.position.set(x,y,z);model.add(mesh);return mesh;};
 const mat=(color:string,roughness=.6,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
 const light=(color:string)=>new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:1.5,roughness:.4});
 if(id==='veritas'){
  const brick=mat('#8b3a2a'),concrete=mat('#c8c0b0'),roof=mat('#555555'),glass=mat('#88aacc',.18,.32),warm=light('#e6b36f');
  box('School main body',0,7,-4,50,14,24,brick);box('School flat roof',0,14.75,-4,52,1.5,26,roof);
  for(const x of [-26,26])box('Roof parapet',x,15.5,-4,1,2,26,concrete);
  for(const z of [-17,9])box('Roof parapet',0,15.5,z,52,2,1,concrete);
  for(const x of [-30,30]){box('School wing',x,5,-4,10,10,24,brick);box('Wing roof',x,10.5,-4,12,1,26,roof);}
  box('Portico',0,8,9,14,16,4,concrete);box('Portico roof',0,15,9,16,1.5,6,concrete);
  for(const x of [-4,0,4]){const col=new THREE.Mesh(new THREE.CylinderGeometry(.4,.4,14,12),concrete);col.position.set(x,7,11.4);model.add(col);}
  for(const x of [-18,-12,-6,6,12,18])for(const y of [4,9])for(const side of [-1,1]){const z=-4+side*12;box('Window stone surround',x,y,z+side*.08,4,4.5,.2,concrete);box('Window glazing',x,y,z+side*.24,3.5,4,.15,glass);box('Recessed school ceiling lighting',x,y+1.7,z+side*.34,3,.11,.09,warm);}
  box('School entrance door',0,4.1,11.1,6.8,7.8,.25,glass);
  airportSign(model,'Veritas school sign','VERITAS EDUCATION','SCHOOL OF VERITAS',0,12.9,11.1,13,2.2);
  model.scale.setScalar(.74);
 }else if(id==='troothhurtz'){
  // Exact box transforms and material colours extracted from the existing
  // TroothhertzTower ExteriorShell (W=14, D=11, FH=4.2); keep transparent facade.
  const parts:[number[],number[],number,number][]=[
 [[0,-0.25,0],[16,0.5,13],1710618,1],
 [[-6.85,2.1,-5.5],[0.15,4.2,0.15],1710634,1],
 [[-3.5,2.1,-5.5],[0.15,4.2,0.15],1710634,1],
 [[0,2.1,-5.5],[0.15,4.2,0.15],1710634,1],
 [[3.5,2.1,-5.5],[0.15,4.2,0.15],1710634,1],
 [[6.85,2.1,-5.5],[0.15,4.2,0.15],1710634,1],
 [[0,4.1000000000000005,-5.5],[14,0.12,0.15],1710634,1],
 [[0,0.1,-5.5],[14,0.12,0.15],1710634,1],
 [[-5.25,2.1,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[-1.75,2.1,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[1.75,2.1,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[5.25,2.1,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[-7,2.1,-5.35],[0.15,4.2,0.15],1710634,1],
 [[-7,2.1,-2.75],[0.15,4.2,0.15],1710634,1],
 [[-7,2.1,0],[0.15,4.2,0.15],1710634,1],
 [[-7,2.1,2.75],[0.15,4.2,0.15],1710634,1],
 [[-7,2.1,5.35],[0.15,4.2,0.15],1710634,1],
 [[-7,4.1000000000000005,0],[0.15,0.12,11],1710634,1],
 [[-7,0.1,0],[0.15,0.12,11],1710634,1],
 [[-6.98,2.1,-4.125],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[-6.98,2.1,-1.375],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[-6.98,2.1,1.375],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[-6.98,2.1,4.125],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[7,0.5,0],[0.25,1,11],1710634,1],
 [[7,3.9000000000000004,0],[0.25,0.6,11],1710634,1],
 [[7,2.1,-2.5],[0.12,2.6,1.8],1710634,1],
 [[7,2.1,-2.5],[0.08,2.4000000000000004,1.6],8969727,0.35],
 [[7,2.1,0],[0.12,2.6,1.8],1710634,1],
 [[7,2.1,0],[0.08,2.4000000000000004,1.6],8969727,0.35],
 [[7,2.1,2.5],[0.12,2.6,1.8],1710634,1],
 [[7,2.1,2.5],[0.08,2.4000000000000004,1.6],8969727,0.35],
 [[7,2.1,-3.75],[0.25,4.2,0.5],1710634,1],
 [[7,2.1,-1.25],[0.25,4.2,0.5],1710634,1],
 [[7,2.1,1.25],[0.25,4.2,0.5],1710634,1],
 [[7,2.1,3.75],[0.25,4.2,0.5],1710634,1],
 [[-4.5,2.1,5.5],[4,4.2,0.12],8969727,0.35],
 [[4.5,2.1,5.5],[4,4.2,0.12],8969727,0.35],
 [[0,3.9000000000000004,5.5],[3,0.6,0.14],1710634,1],
 [[-1.4,1.6800000000000002,5.5],[0.15,3.3600000000000003,0.14],1710634,1],
 [[1.4,1.6800000000000002,5.5],[0.15,3.3600000000000003,0.14],1710634,1],
 [[-0.65,1.596,5.5],[1.1,3.192,0.08],4491468,0.6],
 [[0.65,1.596,5.5],[1.1,3.192,0.08],4491468,0.6],
 [[-7.05,0.6,4],[0.3,0.08,2.2],4491468,1],
 [[-7.05,1.15,4],[0.3,0.08,2.2],4491468,1],
 [[-7.05,1.7000000000000002,4],[0.3,0.08,2.2],4491468,1],
 [[-7.05,2.25,4],[0.3,0.08,2.2],4491468,1],
 [[-7.05,2.8000000000000003,4],[0.3,0.08,2.2],4491468,1],
 [[-7.05,3.35,4],[0.3,0.08,2.2],4491468,1],
 [[-6.85,6.300000000000001,-5.5],[0.15,4.2,0.15],1710634,1],
 [[-3.5,6.300000000000001,-5.5],[0.15,4.2,0.15],1710634,1],
 [[0,6.300000000000001,-5.5],[0.15,4.2,0.15],1710634,1],
 [[3.5,6.300000000000001,-5.5],[0.15,4.2,0.15],1710634,1],
 [[6.85,6.300000000000001,-5.5],[0.15,4.2,0.15],1710634,1],
 [[0,8.3,-5.5],[14,0.12,0.15],1710634,1],
 [[0,4.3,-5.5],[14,0.12,0.15],1710634,1],
 [[-5.25,6.300000000000001,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[-1.75,6.300000000000001,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[1.75,6.300000000000001,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[5.25,6.300000000000001,-5.48],[3.3,3.9000000000000004,0.06],8969727,0.2],
 [[-7,6.300000000000001,-5.35],[0.15,4.2,0.15],1710634,1],
 [[-7,6.300000000000001,-2.75],[0.15,4.2,0.15],1710634,1],
 [[-7,6.300000000000001,0],[0.15,4.2,0.15],1710634,1],
 [[-7,6.300000000000001,2.75],[0.15,4.2,0.15],1710634,1],
 [[-7,6.300000000000001,5.35],[0.15,4.2,0.15],1710634,1],
 [[-7,8.3,0],[0.15,0.12,11],1710634,1],
 [[-7,4.3,0],[0.15,0.12,11],1710634,1],
 [[-6.98,6.300000000000001,-4.125],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[-6.98,6.300000000000001,-1.375],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[-6.98,6.300000000000001,1.375],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[-6.98,6.300000000000001,4.125],[0.06,3.9000000000000004,2.55],8969727,0.2],
 [[7,4.7,0],[0.25,1,11],1710634,1],
 [[7,8.1,0],[0.25,0.6,11],1710634,1],
 [[7,6.300000000000001,-2.5],[0.12,2.6,1.8],1710634,1],
 [[7,6.300000000000001,-2.5],[0.08,2.4000000000000004,1.6],8969727,0.35],
 [[7,6.300000000000001,0],[0.12,2.6,1.8],1710634,1],
 [[7,6.300000000000001,0],[0.08,2.4000000000000004,1.6],8969727,0.35],
 [[7,6.300000000000001,2.5],[0.12,2.6,1.8],1710634,1],
 [[7,6.300000000000001,2.5],[0.08,2.4000000000000004,1.6],8969727,0.35],
 [[7,6.300000000000001,-3.75],[0.25,4.2,0.5],1710634,1],
 [[7,6.300000000000001,-1.25],[0.25,4.2,0.5],1710634,1],
 [[7,6.300000000000001,1.25],[0.25,4.2,0.5],1710634,1],
 [[7,6.300000000000001,3.75],[0.25,4.2,0.5],1710634,1],
 [[-4,6.300000000000001,5.5],[3.6,3.9000000000000004,0.12],8969727,0.35],
 [[0,6.300000000000001,5.5],[3.6,3.9000000000000004,0.12],8969727,0.35],
 [[4,6.300000000000001,5.5],[3.6,3.9000000000000004,0.12],8969727,0.35],
 [[0,5.46,5.5],[14,0.1,0.14],1710634,1],
 [[0,6.930000000000001,5.5],[14,0.1,0.14],1710634,1],
 [[-3.4,6.300000000000001,5.5],[0.12,4.2,0.14],1710634,1],
 [[0.20000000000000018,6.300000000000001,5.5],[0.12,4.2,0.14],1710634,1],
 [[3.4,6.300000000000001,5.5],[0.12,4.2,0.14],1710634,1],
 [[0,8.55,0],[14.5,0.3,11.5],1710634,1],
 [[0,8.9,-5.5],[14.5,0.7,0.3],1710634,1],
 [[0,8.9,5.5],[14.5,0.7,0.3],1710634,1],
 [[-7,8.9,0],[0.3,0.7,11.5],1710634,1],
 [[7,8.9,0],[0.3,0.7,11.5],1710634,1],
 [[-3,8.950000000000001,0],[1.2,0.6,1.2],1710618,1],
 [[3,8.950000000000001,0],[1.2,0.6,1.2],1710618,1],
 [[0,4.2,0],[14,0.2,11],1118481,1],
 [[-7,4.2,-5.5],[0.4,8.700000000000001,0.4],526344,1],
 [[-7,4.2,5.5],[0.4,8.700000000000001,0.4],526344,1],
 [[7,4.2,-5.5],[0.4,8.700000000000001,0.4],526344,1],
 [[7,4.2,5.5],[0.4,8.700000000000001,0.4],526344,1]
  ];
  const officeMats=new Map<string,THREE.Material>();
  for(const [pos,size,color,opacity] of parts){
   const key=color+':'+opacity;let material=officeMats.get(key);
   if(!material){material=new THREE.MeshStandardMaterial({color,roughness:opacity<1?.22:.48,metalness:opacity<1?.15:.12,transparent:opacity<1,opacity,depthWrite:opacity===1,side:THREE.FrontSide});officeMats.set(key,material);}
   box('Original LLC '+(opacity<1?'glazing':'shell'),pos[0],pos[1],pos[2],size[0],size[1],size[2],material);
  }
  // Visible interior floors and recessed lobbies behind the authored glazing.
  const interior=mat('#252833'),warm=light('#ffe3b2');warm.emissiveIntensity=.45;
  for(const y of [2.1,6.3]){box('Office interior core',0,y,-2,8,3.9,5,interior);box('Office recessed ceiling',0,y+1.75,0,10,.08,.18,warm);}
  airportSign(model,'TROOTHHERTZ LLC sign','TROOTHHERTZ LLC','EXECUTIVE OFFICES',0,4.65,5.64,5.5,.7);
  model.scale.setScalar(1.95);
 }else{
  const data=await readAsset('/models/world-assets/stadium-elyseum.glb',signal,500000);check(signal);
  const raw=new Uint8Array(data),dv=new DataView(data),len=dv.getUint32(12,true),meta=JSON.parse(new TextDecoder().decode(raw.subarray(20,20+len)));
  if(meta.extensionsUsed?.length||meta.images?.some((i:{uri?:string})=>i.uri)||meta.buffers?.some((i:{uri?:string})=>i.uri))throw Error('Unexpected stadium asset encoding.');
  const gltf=await loader.parseAsync(data,'');check(signal);
  // Use the very same asset, winding repair, renovations, seat layout, canopy,
  // doors and ticker placement as Green Terrain's StadiumElyseum.
  const source=gltf.scene,venue=cloneStadiumExterior(source);
  const renovation=renovateStadium(venue);
  const signage=stadiumSignagePlacement(venue);
  // The parcel is smaller than the original stadium. Preserve the source shell,
  // but keep public entry architecture at human scale and avoid a glowing solid wall.
  const shell=venue.getObjectByName('Bowl_Wall') as THREE.Mesh|undefined;
  const wall=shell?.material as THREE.MeshStandardMaterial|undefined;
  if(wall?.isMeshStandardMaterial){wall.emissiveIntensity=.04;wall.roughness=.65;wall.metalness=.15;}
  for(let q=0;q<4;q++){const door=venue.getObjectByName('Venue_Exterior_Doors_'+q);if(door)door.scale.y=1.85;}
  venue.traverse(o=>{if(/^Venue_Exterior_Hall_(Wall|Roof)$/.test(o.name)){o.position.y*=1.85;o.scale.y*=1.85;}});
  for(const name of ['Venue_Exterior_Facade_Lights','Venue_Exterior_Violet_Fins']){
   const fins=venue.getObjectByName(name) as THREE.InstancedMesh|undefined;if(!fins?.isInstancedMesh)continue;
   const matrix=new THREE.Matrix4(),pos=new THREE.Vector3(),rot=new THREE.Quaternion(),scale=new THREE.Vector3();
   for(let i=0;i<fins.count;i++){fins.getMatrixAt(i,matrix);matrix.decompose(pos,rot,scale);const r=Math.hypot(pos.x,pos.z);if(r>0){pos.x*=((signage.radius-1.1)/r);pos.z*=((signage.radius-1.1)/r);}matrix.compose(pos,rot,scale);fins.setMatrixAt(i,matrix);}fins.instanceMatrix.needsUpdate=true;fins.computeBoundingSphere();
  }
  // Stadium event lighting must not change the entire city light count; event
  // media and stage admission stay in the existing True Town venue.
  const remove:THREE.Object3D[]=[];
  venue.traverse(o=>{if((o as THREE.Light).isLight||/^SPAWN_|^Retired_SPAWN_|^Venue_Host_Light_Beam/.test(o.name))remove.push(o);});
  for(const o of remove)o.removeFromParent();
  // Retired hidden source geometry is not part of the visible venue envelope.
  // Flatten visible authored meshes into the parcel group, retaining instancing.
  venue.updateMatrixWorld(true);
  venue.traverseVisible(o=>{
   const original=o as THREE.Mesh;if(!original.isMesh)return;
   const mesh=(original as THREE.InstancedMesh).isInstancedMesh?original.clone(false):new THREE.Mesh(original.geometry,original.material);
   mesh.name=o.name;mesh.geometry=original.geometry.clone();mesh.material=Array.isArray(original.material)?original.material.map(m=>m.clone()):original.material.clone();
   mesh.matrix.copy(o.matrixWorld);mesh.matrix.decompose(mesh.position,mesh.quaternion,mesh.scale);model.add(mesh);
  });
  renovation.dispose();resources(venue).dispose();resources(source).dispose();
  const ticker=new THREE.Mesh(new THREE.CylinderGeometry(signage.radius,signage.radius,signage.height,128,1,true),new THREE.MeshBasicMaterial({color:'#10384f',toneMapped:false,side:THREE.FrontSide,depthWrite:true}));ticker.name='Stadium exterior ticker';
  if(typeof document!=='undefined'){
   let tickerText=STADIUM_TICKER_TEXT,letterScale=1;
   try{const response=await fetch('/api/troo-world/green-terrain-layout',{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])});if(response.ok){const data=await response.json(),settings=data.layout?.stadium;if(data.ok&&typeof settings?.tickerText==='string'&&settings.tickerText.trim().length>0&&settings.tickerText.length<=160)tickerText=settings.tickerText;if(typeof settings?.tickerLetterScale==='number'&&Number.isFinite(settings.tickerLetterScale))letterScale=Math.max(.5,Math.min(1.5,settings.tickerLetterScale));}}catch{/* Original authored default if shared display settings are unavailable. */}check(signal);
   const c=document.createElement('canvas');c.width=4096;c.height=64;const ctx=c.getContext('2d');
   if(ctx){ctx.fillStyle='#0a1628';ctx.fillRect(0,0,c.width,c.height);ctx.font='900 '+Math.min(57,44*letterScale)+'px Arial Black, Arial, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    for(let i=0;i<4;i++){const x=512+i*1024;ctx.shadowColor='#a0d8ff';ctx.shadowBlur=8;ctx.fillStyle='rgba(255,255,255,.98)';ctx.fillText(tickerText,x,32,924);ctx.shadowBlur=0;ctx.fillStyle='#fff';ctx.fillText(tickerText,x,32,924);}
    const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;tex.wrapS=THREE.RepeatWrapping;tex.repeat.set(2,1);tex.anisotropy=8;ticker.material.map=tex;ticker.material.color.set('#ffffff');
   }
  }
  ticker.position.y=signage.y;model.add(ticker);
  model.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(model);
  // Fit the complete original renovated venue into the existing collision parcel.
  const radius=Math.max(Math.abs(bounds.min.x),Math.abs(bounds.max.x),Math.abs(bounds.min.z),Math.abs(bounds.max.z));
  model.scale.setScalar(Math.min(20.5/signage.radius,22.5/radius));

 }
 if(id!=='stadium'){
  const batches=new Map<string,THREE.Mesh[]>();for(const o of model.children){if(!(o instanceof THREE.Mesh)||!(o.geometry instanceof THREE.BoxGeometry)||(o.material as THREE.Material).transparent)continue;const p=o.geometry.parameters,key=[o.name,(o.material as THREE.Material).uuid,p.width,p.height,p.depth].join(':');const batch=batches.get(key)??[];batch.push(o);batches.set(key,batch);}
  for(const batch of batches.values()){if(batch.length<2)continue;const first=batch[0],mesh=new THREE.InstancedMesh(first.geometry,first.material,batch.length);mesh.name=first.name+' batch';batch.forEach((o,i)=>{o.updateMatrix();mesh.setMatrixAt(i,o.matrix);o.removeFromParent();if(o!==first)o.geometry.dispose();});mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();model.add(mesh);}
 }
 // Keep the exact parcel center and collision envelope in the same coordinate frame.
 const root=new THREE.Group();root.name=parcel.name;root.userData.verseAssetId=id;root.position.set(parcel.x,0,parcel.z);root.add(model);return root;
}
function addExpansionTerrain(group:THREE.Group,maps:DistrictMaps,layout:VerseLayout){
 type Surface={x:number;z:number;w:number;d:number;y:number};
 const batches=new Map<string,Surface[]>();
 function plane(x:number,z:number,w:number,d:number,y:number,color:string){const entries=batches.get(color)??[];entries.push({x,z,w,d,y});batches.set(color,entries);}
 plane(0,3,416,450,-.13,'#56625a');
 // Lots must never be rendered above the shared road surface.
 for(const lot of PARCELS)plane(lot.x,lot.z,lot.w-2,lot.d-2,-.075,lot.kind==='member'?'#9c865b':lot.kind==='landmark'?'#687a81':'#a4aaa0');
 for(const r of ROAD_SPECS)plane(r.x,r.z,r.w+4,r.d+4,-.035,'paving');
 for(const p of layout.placements.filter(p=>p.enabled)){const path=buildingWalkway(p.id,layout);if(path)plane(path.x,path.z,path.w,path.d,-.018,'paving');}
 // Tessellate the union rather than drawing overlapping layered asphalt surfaces.
 // Every rendered road cell maps exactly to the footprint checked by the driving engine.
 const xs=[...new Set(ROAD_RECTS.flatMap(r=>[r.minX,r.maxX]))].sort((a,b)=>a-b),zs=[...new Set(ROAD_RECTS.flatMap(r=>[r.minZ,r.maxZ]))].sort((a,b)=>a-b);
 for(let i=1;i<xs.length;i++)for(let j=1;j<zs.length;j++){
  const x=(xs[i-1]+xs[i])/2,z=(zs[j-1]+zs[j])/2;
  if(ROAD_RECTS.some(r=>x>r.minX&&x<r.maxX&&z>r.minZ&&z<r.maxZ))plane(x,z,xs[i]-xs[i-1],zs[j]-zs[j-1],.005,'asphalt');
 }
 for(const r of EXPANSION_ROADS){
  const horizontal=r.w>r.d,length=horizontal?r.w:r.d;
  for(let a=-length/2+5;a<length/2-3;a+=6){
   const x=r.x+(horizontal?a:0),z=r.z+(horizontal?0:a);
   if(ROAD_SPECS.some(other=>other!==r&&(other.w>other.d)!==horizontal&&Math.abs(x-other.x)<other.w/2+2&&Math.abs(z-other.z)<other.d/2+2))continue;
   for(const offset of [-.105,.105])plane(x+(horizontal?0:offset),z+(horizontal?offset:0),horizontal?3.1:.09,horizontal?.09:3.1,.019,'#d9b556');
  }
 }
 // Airport pull-outs use the same asphalt union as every road. Paint only the outside
 // curb edge and parking bay end markers; never block the through lane.
 const t=AIRPORT_DROPOFFS.terminal,b=AIRPORT_DROPOFFS.helipad;
 plane(t.x,t.z-t.d/2+.22,t.w-.8,.22,.019,'#f0ddae');
 for(const x of [t.x-t.w/2+.3,t.x+t.w/2-.3])plane(x,t.z-1,.18,t.d-2,.019,'#f0ddae');
 plane(b.x-b.w/2+.22,b.z,.22,b.d-.8,.019,'#f0ddae');
 for(const z of [b.z-b.d/2+.3,b.z+b.d/2-.3])plane(b.x-1,z,b.w-3,.18,.019,'#f0ddae');
 const airport=findPlacement(layout,'airport');
 if(airport.enabled&&airport.x===0&&airport.z===-161&&airport.rotation===0)airportSign(group,'Terminal drop-off sign','TERMINAL DROP-OFF','STOP HERE · WALK TO TERMINAL',18,4.6,-126.8,6,1.1);
 airportSign(group,'Airport helipad identification','TROO HELIPAD','MEMBERS · FLIGHT ACCESS',172,3.2,-172,6,1.15);
 airportSign(group,'Helipad drop-off sign','HELICOPTER HELIPAD','DROP-OFF · WALK TO H',181.1,3.85,-173.2,5.2,1.15,Math.PI/2);
 // Airport apron, physical helipad marking and pedestrian connection to the east avenue.
 const pad=AIRPORT_HELIPAD;
 plane(184.5,pad.z,20,3.6,-.014,'paving');
 plane(pad.x,pad.z,20,20,.005,'#333e45');
 for(const dx of [-8.8,8.8])plane(pad.x+dx,pad.z,.22,17.8,.019,'#efdfbc');
 for(const dz of [-8.8,8.8])plane(pad.x,pad.z+dz,17.8,.22,.019,'#efdfbc');
 for(const dx of [-2.25,2.25])plane(pad.x+dx,pad.z,.65,6,.019,'#ffffff');
 plane(pad.x,pad.z,4.5,.65,.019,'#ffffff');
 // Same texture, tint and physical repeat size as the Meridian materials; world-space UVs
 // maintain consistent paving at the joins and a single draw call per material.
 for(const [key,entries] of batches){
  const asphalt=key==='asphalt',paving=key==='paving',period=asphalt?2.5:1.65;
  const g=new THREE.BufferGeometry(),pos:number[]=[],uv:number[]=[],index:number[]=[];
  for(const r of entries){
   const at=pos.length/3;
   for(const [x,z] of [[r.x-r.w/2,r.z-r.d/2],[r.x+r.w/2,r.z-r.d/2],[r.x+r.w/2,r.z+r.d/2],[r.x-r.w/2,r.z+r.d/2]]){
    pos.push(x,r.y,z);uv.push(x/period,-z/period);
   }
   index.push(at,at+2,at+1,at,at+3,at+2);
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();g.computeBoundingSphere();
  const m=new THREE.MeshStandardMaterial({color:asphalt?'#e9e7e2':paving?'#fff7ec':key,roughness:asphalt?.64:.79,map:asphalt?maps.asphalt:paving?maps.paving:null});
  const mesh=new THREE.Mesh(g,m);mesh.name=asphalt?'Unified Meridian asphalt':paving?'Unified Meridian paving':'City surface';group.add(mesh);
 }
}
/** Eastern waterfront, intentionally outside the current playable road boundary.
 * One animated surface, procedural multi-scale waves/Fresnel, no reflection camera
 * or third-party texture. A reserved causeway remains closed until the next district. */
export function addCoastalFrontage(group:THREE.Group,maps:DistrictMaps){
 const geometry=new THREE.PlaneGeometry(660,1120,100,160);geometry.rotateX(-Math.PI/2);
 const material=new THREE.ShaderMaterial({
  uniforms:{waveTime:{value:0},day:{value:0},skyColor:{value:new THREE.Color('#142749')}},
  vertexShader:`uniform float waveTime; varying vec3 vWorld;
   void main(){vec3 p=position;vec2 q=(modelMatrix*vec4(p,1.)).xz;
    p.y+=.17*sin(q.x*.42+q.y*.13-waveTime*1.2)+.11*sin(q.x*.15-q.y*.53-waveTime*.9)+.055*sin(q.x*.92+q.y*.74-waveTime*1.6);
    vWorld=(modelMatrix*vec4(p,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);}`,
  fragmentShader:`uniform float waveTime,day;uniform vec3 skyColor;varying vec3 vWorld;
   void main(){vec2 q=vWorld.xz;float a=q.x*.42+q.y*.13-waveTime*1.2,b=q.x*.15-q.y*.53-waveTime*.9,c=q.x*.92+q.y*.74-waveTime*1.6;
    vec2 slope=vec2(.0714,.0221)*cos(a)+vec2(.0165,-.0583)*cos(b)+vec2(.0506,.0407)*cos(c);
    slope+=vec2(.021,.013)*cos(q.x*3.1+q.y*2.3-waveTime*2.);
    vec3 n=normalize(vec3(-slope.x,1.,-slope.y)),v=normalize(cameraPosition-vWorld);
    float fresnel=.04+.70*pow(1.-clamp(dot(n,v),0.,1.),3.);
    vec3 body=mix(vec3(.012,.055,.084),vec3(.032,.23,.25),day);
    vec3 reflected=skyColor*(.8+.2*n.y);
    float glint=pow(max(dot(reflect(-normalize(vec3(-.45,.5,.32)),n),v),0.),72.);
    float shore=1.-smoothstep(0.,3.7,abs(q.x-213.+.58*sin(q.y*.31-waveTime*.65)));
    float foam=shore*smoothstep(.28,.74,sin(q.y*1.6-waveTime*.9)*.5+.5);
    vec3 col=mix(body,reflected,fresnel)+glint*mix(vec3(.13,.20,.34),vec3(.85,.74,.51),day)*.6+foam*mix(vec3(.13,.20,.24),vec3(.34,.49,.47),day)*.65;
    gl_FragColor=vec4(col,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 });
 const water=new THREE.Mesh(geometry,material);water.name='TROO Atlantic animated waterfront';water.position.set(538,-.76,3);group.add(water);
 const concrete=new THREE.MeshStandardMaterial({color:'#75828a',roughness:.9,map:maps.paving}),asphalt=new THREE.MeshStandardMaterial({color:'#62676a',roughness:.78,map:maps.asphalt}),metal=new THREE.MeshStandardMaterial({color:'#40525e',roughness:.5,metalness:.4}),paint=new THREE.MeshStandardMaterial({color:'#d9b556'});
 const add=(name:string,w:number,h:number,d:number,x:number,y:number,z:number,m:THREE.Material)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.name=name;o.position.set(x,y,z);group.add(o);return o;};
 add('Waterfront seawall',5,1.1,450,210,-.35,3,concrete);
 add('Waterfront promenade',4,.15,450,208,.08,3,concrete);
 // Future crossing at the existing South Avenue alignment. The barricade is beyond
 // the existing playable road end; the city road graph remains unchanged.
 add('Reserved Atlantic causeway deck',124,.7,12,266,-.34,98,concrete);
 add('Reserved highway asphalt',124,.08,10,266,.045,98,asphalt);
 for(const side of [-1,1]){add('Causeway safety parapet',124,.8,.35,266,.49,98+side*5.5,metal);add('Causeway edge line',124,.018,.09,266,.10,98+side*4.6,paint);}
 for(let x=212;x<326;x+=9)add('Causeway center stripe',4,.016,.12,x,.10,98,paint);
 for(let x=224;x<326;x+=20)add('Causeway structural pier',2.5,4,9,x,-2.4,98,concrete);
 add('Future district construction closure',.42,1.2,12,205.2,.65,98,metal);
 airportSign(group,'Future district road sign','ATLANTIC GATEWAY','FUTURE DISTRICT · ROAD CLOSED',204.7,2.65,98,7,1.45,-Math.PI/2);
 // Opposite shore is only a reserved topographic silhouette, not navigable land.
 add('Future district waterfront land',180,1.4,315,418,-.65,98,concrete);
 return (day:number,sky:THREE.Color,time:number)=>{material.uniforms.waveTime.value=time;material.uniforms.day.value=day;material.uniforms.skyColor.value.copy(sky);};
}
export async function loadMemberModel(asset:MemberAsset,signal:AbortSignal,loader=new GLTFLoader()){
 const data=await readAsset(asset.url,signal,16*1024*1024);check(signal);inspectExpansionGlb(data);
 const gltf=await loader.parseAsync(data,'');const model=gltf.scene;
 try{
  check(signal);if(gltf.animations.length)throw Error('Member model needs a static world export.');
  model.traverse(o=>{if(o instanceof THREE.Light||o instanceof THREE.Camera)throw Error('Unexpected member scene object.');});
  let pixels=0;for(const t of resources(model).textures){const {w,h}=textureDimensions(t.image);if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w>2048||h>2048)throw Error('Member model texture exceeds budget.');pixels+=w*h;}
  if(pixels>8*1024*1024)throw Error('Member model exceeds texture budget.');
  const b=new THREE.Box3().setFromObject(model),size=b.getSize(new THREE.Vector3()),center=b.getCenter(new THREE.Vector3());
  if(b.isEmpty()||![size.x,size.y,size.z,center.x,center.y,center.z].every(Number.isFinite)||Math.min(size.x,size.y,size.z)<=.001)throw Error('Invalid member model bounds.');
  const pivot=new THREE.Group();pivot.add(model);model.position.sub(new THREE.Vector3(center.x,b.min.y,center.z));pivot.scale.setScalar(Math.min(asset.scale,43/size.x,39/size.z,65/size.y));
  return pivot;
 }catch(e){resources(model).dispose();throw e;}
}
export async function checkMemberModel(asset:MemberAsset,signal:AbortSignal){const model=await loadMemberModel(asset,signal);resources(model).dispose();}
/** Load the complete prepared expansion into the same scene BEFORE rendering.
 * Never start a second renderer or silently fall back to an empty district. */
export async function attachPopulatedExpansion(scene:THREE.Scene,signal:AbortSignal,report:(message:string)=>void,maps:DistrictMaps,layout:VerseLayout,extraReserved:readonly ReturnType<typeof placementRect>[]=[]):Promise<PreviewSession>{
 const group=new THREE.Group();group.name='TROO-VERSE original asset expansion';
 const models:{model:THREE.Object3D;bounds:ReturnType<typeof placementRect>}[]=[];
 let disposed=false,bytes=0,triangles=0,draws=0,pixels=0;
 const dispose=()=>{if(disposed)return;disposed=true;group.removeFromParent();resources(group).dispose();group.clear();};
 const loader=new GLTFLoader();
 const enabled=POPULATED_ASSETS.filter(a=>findPlacement(layout,a.id).enabled);
 try{
  for(const [i,asset] of enabled.entries()){
   check(signal);const parcel=PARCELS.find(p=>p.id===asset.id)!;report('Loading '+(i+1)+'/'+enabled.length+' · '+parcel.name);
   const data=await readAsset(asset.url,signal,Math.min(POPULATED_BUDGET.perFileBytes,POPULATED_BUDGET.bytes-bytes));check(signal);
   const info=inspectExpansionGlb(data);bytes+=data.byteLength;triangles+=info.triangles;draws+=info.draws;
   if(bytes>POPULATED_BUDGET.bytes||triangles>POPULATED_BUDGET.triangles||draws>POPULATED_BUDGET.draws)throw Error('Expansion exceeds geometry budget.');
   const gltf=await loader.parseAsync(data,'');const model=gltf.scene;model.userData.verseAssetId=asset.id;group.add(model);check(signal);
   for(const t of resources(model).textures){const {w,h}=textureDimensions(t.image);if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w>512||h>512)throw Error('Expansion texture exceeds dimensions.');pixels+=w*h;}
   if(pixels>POPULATED_BUDGET.imagePixels)throw Error('Expansion exceeds texture budget.');
   if(gltf.animations.length)throw Error('Expansion must use static overview models.');
   model.traverse(o=>{if(o instanceof THREE.Light||o instanceof THREE.Camera)throw Error('Unexpected expansion scene object.');});
   const box=new THREE.Box3().setFromObject(model);
   if(box.isEmpty()||![box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z].every(Number.isFinite)||box.min.x<parcel.x-parcel.w/2-1||box.max.x>parcel.x+parcel.w/2+1||box.min.z<parcel.z-parcel.d/2-1||box.max.z>parcel.z+parcel.d/2+1)throw Error('Original model outside its parcel: '+parcel.name);
   if(asset.id==='airport'){
    airportDetail(model,maps);
    const a=AIRPORT_VIEWING_APRON;
    const apron=new THREE.Mesh(new THREE.PlaneGeometry(a.w,a.d),new THREE.MeshStandardMaterial({color:'#a2a8a9',map:maps.paving,roughness:.94}));
    apron.name='Airliner viewing apron';apron.rotation.x=-Math.PI/2;apron.position.set(a.x,.115,a.z);model.add(apron);
    airportSign(model,'Airliner viewing sign','AIRCRAFT VIEWING','WALK TO THE EAST APRON',125,2.6,-142,10,2.4);
    airportSign(model,'Airport apron directions','AIRCRAFT →','EAST VIEWING APRON',48,2.6,-125.8,8,2.4);

    airportSign(model,'Airport terminal facade sign','TROO AIRPORT','PASSENGER TERMINAL',0,4.65,-127.32,15,2.6);
    airportSign(model,'Control tower direction sign','CONTROL TOWER →','AIRPORT OPERATIONS',32,4.55,-127.31,10,2.5);
    airportSign(model,'Airport control tower identification','CONTROL TOWER','TROO AIRPORT',68.7,15.85,-131.25,7.5,1.8);
   }
   if(asset.id!=='airport'&&asset.id!=='forest')enhanceBuildingLighting(model);
   const placement=findPlacement(layout,asset.id);model.applyMatrix4(placementMatrix(placement));models.push({model,bounds:placementRect(placement)});
  }
  for(const id of LANDMARK_IDS){const placement=findPlacement(layout,id);if(!placement.enabled)continue;report('Loading landmark · '+id);const model=await landmarkExterior(id,signal,loader);group.add(model);model.applyMatrix4(placementMatrix(placement));models.push({model,bounds:placementRect(placement)});}
  for(const id of MEMBER_SLOTS){const p=findPlacement(layout,id),asset=layout.memberAssets?.[id];if(!p.enabled||!asset)continue;
   const parcel=PARCELS.find(p=>p.id===id)!;report('Loading original member model · '+asset.name);
   try{const model=await loadMemberModel(asset,signal,loader);const root=new THREE.Group();root.name=asset.name;root.userData.verseAssetId=id;root.position.set(parcel.x,0,parcel.z);root.add(model);group.add(root);root.applyMatrix4(placementMatrix(p));models.push({model:root,bounds:placementRect(p)});}
   catch(e){check(signal);const notice=new THREE.Group();notice.position.set(parcel.x,0,parcel.z);airportSign(notice,'Unavailable member model',asset.name,'MODEL TEMPORARILY UNAVAILABLE',0,2,0,8,2);group.add(notice);notice.applyMatrix4(placementMatrix(p));}
  }
  check(signal);addExpansionTerrain(group,maps,layout);const updateCoast=addCoastalFrontage(group,maps);const updateStreetLightView=addStreetFurniture(group,layout,extraReserved);helipadSupport(group,maps);scene.add(group);
  const sky=scene.getObjectByName('Atmospheric sky');if(sky)sky.scale.setScalar(4);
  const overviewFog=new THREE.Fog('#dfcbb0',260,700),streetFog=new THREE.Fog('#dfcbb0',118,180);scene.fog=overviewFog;
  report(enabled.length+' original model placements loaded together.');
  return {dispose,updateCoast,updateView(x,z,overview){const transitioning=updateStreetLightView(x,z,overview);const ticker=group.getObjectByName('Stadium exterior ticker') as THREE.Mesh|undefined;const tickerMap=(ticker?.material as THREE.MeshBasicMaterial|undefined)?.map;if(tickerMap)tickerMap.offset.x=(performance.now()/30000)%1;for(const {model} of models)model.visible=true;scene.fog=overview?overviewFog:streetFog;return transitioning;}};
 }catch(e){dispose();throw e;}
}
