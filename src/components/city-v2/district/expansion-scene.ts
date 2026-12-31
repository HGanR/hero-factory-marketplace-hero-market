import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {AIRPORT_VIEWING_APRON,AIRPORT_DROPOFFS,AIRPORT_HELIPAD,HELIPAD_SUPPORT_BOUNDS,EXPANSION_ROADS,PARCELS,POPULATED_ASSETS,POPULATED_BUDGET,inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
import {placementMatrix,type DistrictMaps} from './district-scene';
import {findPlacement,placementRect,ROAD_RECTS,ROAD_SPECS,type VerseLayout} from '../../../lib/troo-world/verse-layout';
import {buildingWalkway} from '../../../lib/troo-world/verse-navigation';
export type PreviewSession={dispose:()=>void;updateView:(x:number,z:number,overview:boolean)=>void};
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
function resources(root:THREE.Object3D){
 const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:[o.material])){materials.add(m);for(const v of Object.values(m))if(v instanceof THREE.Texture)textures.add(v);}}});
 return {textures,dispose(){for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of textures){t.dispose();const image=t.image;if(image&&typeof image.close==='function')image.close();}}};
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
   if(m.emissive.getHex()===0)continue;
   const name=m.name.toLowerCase();
   if(/sign|letter|display|emblem|glass|glazing|water/.test(name))continue;
   const recessed=/warm|ceiling luminaires|ivory light|lobby amber|lobby violet/.test(name);
   const piping=/neon|(^|[ _])led(\.|$)|(^|[ _])cyan(\.|$)|(^|[ _])pink(\.|$)|electric cyan|royal violet|cyan spectrum|champagne spectrum|luminous|violet light|pink light|v4 trace|v4 lavender/.test(name);
   if(!recessed&&!piping)continue;
   // Keep each asset's existing gold, cyan, magenta or violet identity.
   // Already-bright original fixtures are never dimmed.
   m.emissiveIntensity=Math.max(m.emissiveIntensity,recessed?1.6:2.7);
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
function airportInstances(root:THREE.Object3D,name:string,geometry:THREE.BufferGeometry,material:THREE.Material,points:readonly number[][]){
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
function airportDetail(model:THREE.Object3D,maps:DistrictMaps){
 // Preserve the original airframe, livery and source normals. Reuse Meridian's
 // physically repeated paving, stone and glass texture maps on airport surfaces.
 model.traverse(o=>{
  if(!(o instanceof THREE.Mesh)||!(o.material instanceof THREE.MeshStandardMaterial))return;
  const m=o.material,name=m.name;
  const map=name==='runway'||name==='taxi'?maps.asphalt:name==='apron'?maps.paving:name==='terminal'||name==='tower'?maps.limestone:name==='glass_dark'?maps['glass-blue']:null;
  if(map){const pos=o.geometry.attributes.position,normal=o.geometry.attributes.normal,uv:number[]=[];
   const period=name==='runway'||name==='taxi'?2.5:1.65;
   for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),nx=Math.abs(normal.getX(i)),ny=Math.abs(normal.getY(i)),nz=Math.abs(normal.getZ(i));uv.push((nx>ny&&nx>nz?z:x)/period,(ny>=nx&&ny>=nz?-z:y)/period);}
   o.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));m.map=map;m.needsUpdate=true;
  }
  if(name==='plane_white'||name==='plane_blue'||name==='plane_gray'){m.roughness=.29;m.metalness=.16;}
  if(name==='glass_dark'){m.emissive.set('#285677');m.emissiveIntensity=.45;}
 });
 const glazing=new THREE.MeshStandardMaterial({color:'#97bdd1',map:maps['glass-blue'],roughness:.24,metalness:.1,emissive:'#28516c',emissiveIntensity:.35});
 const panes:number[][]=[],mullions:number[][]=[],lamps:number[][]=[];
 for(let x=-40;x<=40;x+=4){panes.push([x,3.1,-125.91]);mullions.push([x-2,3.1,-125.85]);lamps.push([x,5.7,-125.83]);}
 airportInstances(model,'Terminal glazed passenger facade',new THREE.BoxGeometry(3.80,3,.065),glazing,panes);
 airportInstances(model,'Terminal aluminium mullions',new THREE.BoxGeometry(.12,3.1,.12),new THREE.MeshStandardMaterial({color:'#52626d',metalness:.55,roughness:.32}),mullions);
 airportInstances(model,'Terminal canopy lights',new THREE.BoxGeometry(2.6,.08,.10),glow('#d8efff'),lamps);
 // Physical fascia channels and narrow diffusers sit below the existing canopy lamps.
 const fascia=lamps.map(([x])=>[x,5.42,-125.84]);
 airportInstances(model,'Terminal recessed light channels',new THREE.BoxGeometry(3.82,.16,.14),new THREE.MeshStandardMaterial({color:'#1d3340',metalness:.45,roughness:.38}),fascia);
 airportInstances(model,'Terminal cyan fascia piping',new THREE.BoxGeometry(3.72,.055,.035),glow('#6bdeff'),fascia.map(([x,y,z])=>[x,y,z+.081]));

 const blue:number[][]=[],white:number[][]=[];
 for(let x=-143;x<=143;x+=5){for(const edge of [-1,1]){blue.push([x,.14,-190.155+edge*5.75]);}if(Math.abs(x)<138)white.push([x,.145,-190.155]);}
 airportInstances(model,'Runway blue edge lights',new THREE.SphereGeometry(.105,8,6),glow('#369aff'),blue);
 airportInstances(model,'Runway white centre lights',new THREE.SphereGeometry(.065,8,6),glow('#e9f7ff'),white);
 // Each pane has an individual metallic surround and tinted glass; the original
 // blue stripe and cockpit/body geometry are left in their original materials.
 const frames:number[][]=[],windows:number[][]=[],red:number[][]=[],green:number[][]=[],landing:number[][]=[];
 for(const jet of [{x:0,z:-160.755,k:.49,y:2.108},{x:105,z:-160,k:.62,y:2.734}]){
  for(let i=-9;i<=8;i++)for(const side of [-1,1]){
   const x=jet.x+i*1.05*jet.k,y=jet.y+.65*jet.k,z=jet.z+side*2.56*jet.k;
   frames.push([x,y,z]);windows.push([x,y,z+side*.035]);
  }
  red.push([jet.x+3*jet.k,jet.y-.25*jet.k,jet.z+17*jet.k]);green.push([jet.x+3*jet.k,jet.y-.25*jet.k,jet.z-17*jet.k]);
  landing.push([jet.x-11*jet.k,jet.y-1.35*jet.k,jet.z-.55*jet.k],[jet.x-11*jet.k,jet.y-1.35*jet.k,jet.z+.55*jet.k]);
 }
 airportInstances(model,'Airliner window surrounds',roundedPane(.43,.40,.075),new THREE.MeshStandardMaterial({color:'#bdc6ca',roughness:.32,metalness:.55}),frames);
 airportInstances(model,'Airliner individual cabin windows',roundedPane(.32,.29,.09),new THREE.MeshStandardMaterial({color:'#152d40',roughness:.18,metalness:.18,emissive:'#455b6b',emissiveIntensity:.25}),windows);
 for(const [name,color,points] of [['Aircraft port nav lights','#ff283b',red],['Aircraft starboard nav lights','#59ff8a',green],['Aircraft landing lights','#fff6c4',landing]] as const)airportInstances(model,name,new THREE.SphereGeometry(.13,10,8),glow(color),points);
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
 const channel=new THREE.MeshStandardMaterial({color:'#253440',metalness:.4,roughness:.36}),violet=glow('#a886ff');
 for(const side of [-1,1]){
  box('Operations pavilion roof-edge channel',.15,.15,8.0,3.79,x+side*6.04,z,channel);
  box('Operations pavilion violet roof-edge piping',.04,.052,7.9,3.79,x+side*6.13,z,violet);
 }

 airportSign(group,'Helipad operations sign','TROO FLIGHT OPERATIONS','MEMBER HELICOPTER ACCESS',x,3.12,b.minZ-.16,8,.85,Math.PI);
 const markers:number[][]=[];for(let i=0;i<8;i++){const a=i*Math.PI/4;markers.push([AIRPORT_HELIPAD.x+9.25*Math.cos(a),.13,AIRPORT_HELIPAD.z+9.25*Math.sin(a)]);}
 airportInstances(group,'Helipad perimeter lamps',new THREE.SphereGeometry(.12,8,6),glow('#7affbf'),markers);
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
 if(airport.enabled&&airport.x===0&&airport.z===-161&&airport.rotation===0)airportSign(group,'Terminal drop-off sign','TERMINAL DROP-OFF','STOP HERE · WALK TO TERMINAL',18,2.65,-125.05,9,2);
 airportSign(group,'Airport helipad identification','TROO HELIPAD','MEMBERS · FLIGHT ACCESS',172,2.4,-172,9,2);
 airportSign(group,'Helipad drop-off sign','HELICOPTER HELIPAD','DROP-OFF · WALK TO H',184.8,2.65,-160,9,2,Math.PI/2);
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
  const m=new THREE.MeshStandardMaterial({color:asphalt?'#e9e7e2':paving?'#fff7ec':key,roughness:asphalt?.94:.92,map:asphalt?maps.asphalt:paving?maps.paving:null});
  const mesh=new THREE.Mesh(g,m);mesh.name=asphalt?'Unified Meridian asphalt':paving?'Unified Meridian paving':'City surface';group.add(mesh);
 }
}
/** Load the complete prepared expansion into the same scene BEFORE rendering.
 * Never start a second renderer or silently fall back to an empty district. */
export async function attachPopulatedExpansion(scene:THREE.Scene,signal:AbortSignal,report:(message:string)=>void,maps:DistrictMaps,layout:VerseLayout):Promise<PreviewSession>{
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
   for(const t of resources(model).textures){const img=t.image,w=img?.width,h=img?.height;if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w>512||h>512)throw Error('Expansion texture exceeds dimensions.');pixels+=w*h;}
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

    airportSign(model,'Airport terminal facade sign','TROO AIRPORT','PASSENGER TERMINAL',0,4.55,-127.32,15,3);
    airportSign(model,'Control tower direction sign','CONTROL TOWER →','AIRPORT OPERATIONS',32,4.55,-127.31,10,2.5);
    airportSign(model,'Airport control tower identification','CONTROL TOWER','TROO AIRPORT',68.7,15.85,-131.25,7.5,1.8);
   }
   if(asset.id!=='airport'&&asset.id!=='forest')enhanceBuildingLighting(model);
   const placement=findPlacement(layout,asset.id);model.applyMatrix4(placementMatrix(placement));models.push({model,bounds:placementRect(placement)});
  }
  check(signal);addExpansionTerrain(group,maps,layout);helipadSupport(group,maps);scene.add(group);
  const sky=scene.getObjectByName('Atmospheric sky');if(sky)sky.scale.setScalar(4);
  const overviewFog=new THREE.Fog('#dfcbb0',260,700),streetFog=new THREE.Fog('#dfcbb0',118,180);scene.fog=overviewFog;
  report(enabled.length+' original model placements loaded together.');
  return {dispose,updateView(x,z,overview){for(const {model,bounds} of models){const dx=Math.max(0,bounds.minX-x,x-bounds.maxX),dz=Math.max(0,bounds.minZ-z,z-bounds.maxZ);model.visible=overview||Math.hypot(dx,dz)<180;}scene.fog=overview?overviewFog:streetFog;}};
 }catch(e){dispose();throw e;}
}
