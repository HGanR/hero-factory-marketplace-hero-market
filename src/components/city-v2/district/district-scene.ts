import * as THREE from 'three';
import { BLOCKS, BENCH_POINTS, DOOR_HEIGHT, furnishings, LOBBY, PARKED_CARS, SHELTER, TREE_POINTS, type Block } from '../../../lib/troo-world/district-layout';

import {baseAsset,findPlacement,VERSE_SHELTER,type Placement,type VerseLayout} from '../../../lib/troo-world/verse-layout';
export function placementMatrix(p:Placement){
 const a=baseAsset(p.id)!;
 return new THREE.Matrix4().makeTranslation(p.x,0,p.z).multiply(new THREE.Matrix4().makeRotationY(p.rotation*Math.PI/180)).multiply(new THREE.Matrix4().makeScale(p.scale??1,p.scale??1,p.scale??1)).multiply(new THREE.Matrix4().makeTranslation(-a.x,0,-a.z));
}

export const DISTRICT_MATERIALS=['asphalt','limestone','brick','paving','glass-blue','glass-green','bark','bronze'] as const;
export type MaterialName=typeof DISTRICT_MATERIALS[number];
export type DistrictMaps=Record<MaterialName,THREE.Texture>;
export const materialUrl=(name:MaterialName)=>'/troo-verse/meridian/'+name+'.jpg';
/** Only known same-origin, bounded textures. No remote model or image requests. */
export async function loadDistrictMaps():Promise<DistrictMaps>{
 const loader=new THREE.TextureLoader();const maps={} as DistrictMaps;
 const results=await Promise.allSettled(DISTRICT_MATERIALS.map(async name=>{
  const texture=await loader.loadAsync(materialUrl(name));
  if(texture.image.width!==512||texture.image.height!==512){texture.dispose();throw Error('Invalid district texture size');}
  texture.name=name;texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=2;maps[name]=texture;
 }));
 if(results.some(r=>r.status==='rejected')){Object.values(maps).forEach(t=>t.dispose());throw Error('District materials unavailable');}
 return maps;
}
type Batch={p:number[];n:number[];uv:number[];c:number[]};
type Mat=THREE.MeshStandardMaterial;
const V=(x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);
const PI=Math.PI;
/** Local browser clock (DST and timezone are supplied by the device, no geolocation). */
export function localDaylight(date:Date){
 const hour=date.getHours()+date.getMinutes()/60+date.getSeconds()/3600;
 // Smooth sunrise 05:30–07:30 and sunset 17:30–19:30 in each visitor's local time.
 const smooth=(v:number)=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};
 const day=smooth((hour-5.5)/2)*smooth((19.5-hour)/2);
 const twilight=4*day*(1-day);
 return {hour,day,twilight,phase:day>=.9?'Day':day<=.1?'Night':hour<12?'Dawn':'Dusk'};
}
/** Update the actual scene lighting without rebuilding geometry or starting a second renderer. */
export function applyLocalLighting(scene:THREE.Scene,date:Date){
 const {day,twilight,phase}=localDaylight(date);
 const sky=scene.getObjectByName('Atmospheric sky') as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>|undefined;
 const tint=new THREE.Color('#142749').lerp(new THREE.Color('#ffffff'),day).lerp(new THREE.Color('#f6b7a0'),twilight*.24);
 if(sky)sky.material.color.copy(tint);
 const horizon=new THREE.Color('#10203b').lerp(new THREE.Color('#dfcbb0'),day).lerp(new THREE.Color('#a87982'),twilight*.38);
 if(scene.background instanceof THREE.Color)scene.background.copy(horizon);
 if(scene.fog)scene.fog.color.copy(horizon);
 scene.traverse(o=>{
  if(o instanceof THREE.AmbientLight&&o.name==='TROO night bounce')o.intensity=.40*(1-day);
  if(o instanceof THREE.Light&&typeof o.userData.nightIntensity==='number'){const intensity=o.userData.nightIntensity*(1-day);o.intensity=intensity;}
  if(o instanceof THREE.HemisphereLight){o.intensity=.85+day*.43;o.color.set('#b6ccf0').lerp(new THREE.Color('#d7e5f5'),day);o.groundColor.set('#777e91').lerp(new THREE.Color('#a08b70'),day);}
  if(o instanceof THREE.DirectionalLight){if(o.name==='TROO sun'){o.intensity=.13+day*1.92;o.color.set('#96b8ff').lerp(new THREE.Color('#ffe0ac'),day);o.position.set(-35,Math.max(6,27*day),19);}else o.intensity=.32-day*.04;}
  const mesh=o as THREE.Mesh;if(!mesh.isMesh)return;
  if(mesh.name==='TROO street light pools'){(mesh.material as THREE.MeshBasicMaterial).opacity=.68*(1-day);mesh.visible=day<.99;}
  for(const c of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
   const m=c as THREE.MeshStandardMaterial;if(!m.isMeshStandardMaterial)continue;
   if(!m.envMap)m.envMapIntensity=.68+.22*day;
   // Store authored intensity exactly once, keep original hues, signage and maps.
   if(m.emissive.getHex()===0)continue;
   if(m.userData.trooDayIntensity===undefined)m.userData.trooDayIntensity=m.emissiveIntensity;
   if(m.name==='Headlight')m.emissiveIntensity=.8+3.2*(1-day);
   else if(/^(NavRed|NavGreen)$/.test(m.name))m.emissiveIntensity=1.7+2.3*(1-day);
   else if(m.userData.trooArchitecturalGlazing)m.emissiveIntensity=m.userData.trooDayIntensity*(.55+2.8*(1-day));
   else if(/TROO illuminated office glazing|TROO warm recessed floor lights|Warm luminous glass/i.test(m.name))m.emissiveIntensity=m.userData.trooDayIntensity*(.65+1.9*(1-day));
   else if(/TROO (cyan|violet)|neon|ceiling luminaires|warm recessed|lobby amber|lobby violet|electric cyan|royal violet|led(\.|$)/i.test(m.name))m.emissiveIntensity=m.userData.trooDayIntensity*(1+.12*(1-day));
   if(typeof m.userData.trooArchitecturalCap==='number')m.emissiveIntensity=Math.min(m.emissiveIntensity,m.userData.trooArchitecturalCap);
  }
 });
 return {horizon,phase,day};
}

/** Original street geometry. All positions in meters; no terrain/catalog writes. */
export function buildDistrict(scene:THREE.Scene,maps:DistrictMaps,names:Readonly<Record<string,string>>={},includeBackdrop=true,includeLegacyCars=true,layout?:VerseLayout){
 const materials=new Set<THREE.Material>(), geometries=new Set<THREE.BufferGeometry>(), textures=new Set<THREE.Texture>(Object.values(maps));
 const batches=new Map<Mat,Batch>(), materialPeriods=new Map<Mat,[number,number]>();
 const unitBox=new THREE.BoxGeometry(1,1,1).toNonIndexed();
 const cylinder=new THREE.CylinderGeometry(1,1,1,12,1).toNonIndexed();
 const cone=new THREE.CylinderGeometry(.55,1,1,9,1).toNonIndexed();
 const tire=new THREE.TorusGeometry(.27,.10,8,24).toNonIndexed();
 const matrix=new THREE.Matrix4(), normal=new THREE.Matrix3(), dummy=new THREE.Object3D(), pos=new THREE.Vector3(), norm=new THREE.Vector3();
 let seed=7499;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 const material=(name:string,color:THREE.ColorRepresentation,roughness=.75,metalness=0,map?:MaterialName,period:[number,number]=[1,1])=>{
  const m=new THREE.MeshStandardMaterial({name,color,roughness,metalness,map:map?maps[map]:null,vertexColors:true,side:THREE.DoubleSide});
  materials.add(m);if(map&&!map.startsWith('glass'))materialPeriods.set(m,period);return m;
 };
 const asphalt=material('Fine asphalt','#e9e7e2',.67,0,'asphalt',[2.5,2.5]),paving=material('Sidewalk stone','#fff7ec',.92,0,'paving',[1.65,1.65]),
 stone=material('Limestone','#fff7e9',.83,0,'limestone',[3.5,1.8]),brick=material('Masonry','#fff0e9',.89,0,'brick',[1.25,.91]),
 curb=material('Granite curb','#a7a59d',.89),ground=material('Ground','#67695e'),white=material('Road paint','#e9e5ce',.91),gold=material('Yellow lane paint','#d9b556',.9),
 dark=material('Charcoal painted steel','#242b30',.54,.2),black=material('Black hardware and tires','#14171a',.83),metal=material('Brushed aluminum','#a09f97',.4,.3),
 bronze=material('Dark bronze','#b9a58a',.45,.24,'bronze',[1.8,1.8]),cream=material('Warm trim','#d1c5ad',.8),
 glass=material('Blue sky glazing','#d8dce0',.21,.15,'glass-blue',[1,1]),glass2=material('Green grey glazing','#c8d1cc',.24,.12,'glass-green',[1,1]),
 darkGlass=material('Vehicle glazing','#b2c0c9',.22,.08,'glass-blue',[1,1]),charcoal=material('Dark facade','#485153',.77),
 roof=material('Roof membrane','#72726b',.92),wood=material('Warm walnut','#6e4b36',.72),bark=material('Natural trunk','#e1d7c5',.9,0,'bark',[.6,1.6]),
 leaf=material('Individual foliage surfaces','#ffffff',.93),leather=material('Leather','#80745e',.71),teal=material('Exchange upholstery','#47716f',.8),
 red=material('Rear vehicle lens','#9c251f',.36,.08);
 const light=material('Warm luminous glass','#f6e7c8',.53);light.emissive.set('#ffa55c');light.emissiveIntensity=.42;
 // Physical recessed channels, luminous diffusers and warm internal floor reveals.
 // These four shared batches keep the effect independent of dynamic lights/bloom.
 const neonChannel=material('TROO recessed graphite light channels','#182732',.38,.52);
 const neonCyan=material('TROO cyan edge piping','#65e7ff',.27,.12);neonCyan.emissive.set('#13cbff');neonCyan.emissiveIntensity=1.15;
 const neonViolet=material('TROO violet floor piping','#c0a0ff',.29,.1);neonViolet.emissive.set('#9353ff');neonViolet.emissiveIntensity=1.08;
 const floorGlow=material('TROO warm recessed floor lights','#fff1d6',.42);floorGlow.emissive.set('#ffd2a2');floorGlow.emissiveIntensity=1.25;
 const litGlass=material('TROO illuminated office glazing','#b8a992',.35,.07,'glass-blue',[1,1]);litGlass.emissive.set('#e8b273');litGlass.emissiveMap=maps['glass-blue'];litGlass.emissiveIntensity=.68;
 const windowGlass=material('Clear shop glazing','#b5cad1',.18,.02);windowGlass.transparent=true;windowGlass.opacity=.10;windowGlass.depthWrite=false;
 const trafficRed=material('Traffic red','#d44d37');trafficRed.emissive.set('#fa5c36');trafficRed.emissiveIntensity=.8;
 const trafficAmber=material('Traffic amber','#c9a74c'),trafficGreen=material('Traffic green','#3c8d71');
 const carPaint=[material('Pearl blue automobile','#294a5b',.29,.12),material('Ivory silver automobile','#c7c9c6',.28,.19),material('Burgundy automobile','#724542',.31,.12),material('Graphite automobile','#3a4148',.3,.2)];
 function add(g:THREE.BufferGeometry,m:Mat,x:number,y:number,z:number,sx=1,sy=1,sz=1,ry=0,base?:THREE.Matrix4,tint:THREE.ColorRepresentation='#ffffff',rx=0,rz=0,boxUV=false){
  dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,rz);dummy.scale.set(sx,sy,sz);dummy.updateMatrix();
  matrix.copy(dummy.matrix);if(base)matrix.premultiply(base);normal.getNormalMatrix(matrix);
  const p=g.getAttribute('position'),n=g.getAttribute('normal'),uv=g.getAttribute('uv'),c=g.getAttribute('color'),idx=g.index;
  const b=batches.get(m)??{p:[],n:[],uv:[],c:[]};if(!batches.has(m))batches.set(m,b);
  const tc=new THREE.Color(tint),period=materialPeriods.get(m);
  for(let i=0;i<(idx?.count??p.count);i++){
   const k=idx?idx.getX(i):i;
   pos.fromBufferAttribute(p,k).applyMatrix4(matrix);norm.fromBufferAttribute(n,k).applyMatrix3(normal).normalize();
   b.p.push(pos.x,pos.y,pos.z);b.n.push(norm.x,norm.y,norm.z);
   let u=uv?.getX(k)??0,v=uv?.getY(k)??0;
   if(period&&boxUV){const nx=Math.abs(n.getX(k)),ny=Math.abs(n.getY(k));u*= (nx>.5?sz:sx)/period[0];v*= (ny>.5?sz:sy)/period[1];}
   b.uv.push(u,v);b.c.push(tc.r*(c?.getX(k)??1),tc.g*(c?.getY(k)??1),tc.b*(c?.getZ(k)??1));
  }
 }
 function box(m:Mat,x:number,y:number,z:number,sx:number,sy:number,sz:number,ry=0,base?:THREE.Matrix4,tint:THREE.ColorRepresentation='#ffffff',rx=0,rz=0){add(unitBox,m,x,y,z,sx,sy,sz,ry,base,tint,rx,rz,true);}
 function rod(m:Mat,a:THREE.Vector3,b:THREE.Vector3,r:number,base?:THREE.Matrix4,taper=false,tint:THREE.ColorRepresentation='#ffffff'){
  const d=b.clone().sub(a),center=a.clone().add(b).multiplyScalar(.5),q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),d.clone().normalize());
  const local=new THREE.Matrix4().compose(center,q,V(r,d.length(),r));if(base)local.premultiply(base);
  add(taper?cone:cylinder,m,0,0,0,1,1,1,0,local,tint);
 }
 function custom(m:Mat,p:number[],indices:number[],uv?:number[],colors?:number[],base?:THREE.Matrix4,x=0,y=0,z=0){
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setIndex(indices);g.computeVertexNormals();
  if(uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));if(colors)g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  add(g,m,x,y,z,1,1,1,0,base);g.dispose();
 }
 function canvasTexture(name:string,w:number,h:number,draw:(c:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const c=canvas.getContext('2d');if(!c)throw Error('Canvas unavailable');draw(c);
  const t=new THREE.CanvasTexture(canvas);t.name=name;t.colorSpace=THREE.SRGBColorSpace;textures.add(t);return t;
 }
 function sign(text:string,w:number,h:number,x:number,y:number,z:number,base:THREE.Matrix4,sub?:string){
  const t=canvasTexture('Sign: '+text,512,128,c=>{c.fillStyle='#202a2e';c.fillRect(0,0,512,128);c.strokeStyle='#8e8770';c.lineWidth=2;c.strokeRect(3,3,506,122);
   c.fillStyle='#f6ecd4';c.font='600 45px Georgia, serif';c.textAlign='center';c.textBaseline='middle';c.fillText(text,256,sub?49:64,480);
   if(sub){c.font='18px Arial';c.fillStyle='#c8c1ab';c.fillText(sub,256,91,460);}
  });
  const m=new THREE.MeshBasicMaterial({map:t,side:THREE.FrontSide,color:0xffffff});materials.add(m);
  const g=new THREE.PlaneGeometry(w,h);geometries.add(g);const mesh=new THREE.Mesh(g,m);mesh.position.set(x,y,z);mesh.rotation.y=PI;mesh.updateMatrix();mesh.applyMatrix4(base);scene.add(mesh);
 }
 // Asphalt, curbs, sidewalks and markings use authentic-looking surface maps at a consistent world scale.
 box(ground,0,-.3,0,84,.4,152);if(!layout){box(asphalt,0,-.065,0,12.8,.13,146);box(asphalt,0,-.059,-35,72,.118,12.4);}
 for(const s of [-1,1])for(const [z,len] of (layout?[[-57,31.6],[.6,58.8],[52,32]]:[[-57,31.6],[19.6,96.8]])){
  box(paving,s*20.9,.07,z,28.4,.18,len);box(curb,s*6.55,.08,z,.3,.16,len);box(white,s*6.25,.009,z,.095,.012,len);
  for(let p=z-len/2+.45;p<z+len/2;p+=1.35)box(charcoal,s*6.55,.157,p,.29,.009,.015);
 }
 for(let z=-69;z<=70;z+=6){if(Math.abs(z+35)<8||(layout&&Math.abs(z-33)<5))continue;box(gold,-.105,.01,z,.09,.014,3.1);box(gold,.105,.01,z,.09,.014,3.1);}
 for(const z of [-42.5,-27.5]){for(let x=-5.5;x<=5.5;x+=1.15)box(white,x,.019,z,.67,.012,3.4);box(white,0,.018,z+(z<-35?-2.2:2.2),12,.01,.13);}
 for(const x of [-7.7,7.7])for(let z=-40.5;z<-29;z+=1.14)box(white,x,.02,z,2.5,.012,.63);
 // Gutter grates, utility covers, curb cuts, and tactile crossing pads.
 for(const s of [-1,1])for(const z of [-64,-45,-24,-2,20,43,65]){
  box(black,s*6.11,.006,z,.34,.012,.55);for(let i=-2;i<=2;i++)box(metal,s*6.11,.015,z+i*.09,.30,.009,.029);
 }
 for(const z of [-22,15,42]){add(cylinder,metal,-.9,.012,z,.34,.018,.34);add(cylinder,dark,-.9,.025,z,.30,.012,.30);for(let n=-2;n<=2;n++)box(metal,-.9,.032,z+n*.09,.47,.006,.013);}
 for(const s of [-1,1])for(const z of [-42.2,-27.8]){
  box(gold,s*7.15,.166,z,1.1,.022,.9);
  for(let i=-3;i<=3;i++)for(let j=-2;j<=2;j++)add(cylinder,cream,s*7.15+i*.14,.187,z+j*.14,.023,.013,.023);
 }
 // Full trees: tapered trunks and woody branch forks, then thousands of individually shaped leaves.
 // There are no flat canopy cards or sphere canopies. Leaf surfaces are small, distributed in 3D.
 function tree(x:number,z:number,height:number,variant:number){
  const base=new THREE.Matrix4().makeTranslation(x,.16,z);const T=(x:number,y:number,z:number)=>V(x,y,z);
  box(dark,x,.168,z,1.10,.018,1.10);for(const s of [-1,1])for(let i=-4;i<=4;i++){box(metal,x+s*.37,.186,z+i*.107,.25,.014,.025);box(metal,x+i*.107,.187,z+s*.37,.025,.014,.25);}
  const trunkTop=T(.12*Math.sin(variant),height*.63,.13*Math.cos(variant));rod(bark,T(0,0,0),T(.05,height*.39,0),.155,base,true);rod(bark,T(.05,height*.39,0),trunkTop,.103,base,true);
  rod(bark,trunkTop,T(.16,height*.92,.10),.067,base,true);
  const points:THREE.Vector3[]=[];for(let b=0;b<8;b++){
   const angle=b*2.399+variant*.3,reach=height*(.18+rand()*.13),tier=.43+rand()*.20;
   const start=T(.03,height*tier,0),mid=T(Math.cos(angle)*reach*.53,height*(tier+.13),Math.sin(angle)*reach*.56),tip=T(Math.cos(angle)*reach,height*(tier+.24),Math.sin(angle)*reach);
   rod(bark,start,mid,.057,base,true);rod(bark,mid,tip,.034,base,true);
   points.push(tip);const fork=T(tip.x*.64+Math.cos(angle+1.3)*.37,tip.y+.45,tip.z*.64+Math.sin(angle+1.3)*.37);rod(bark,mid,fork,.024,base,true);points.push(fork);
  }
  points.push(T(.16,height*.90,.13),T(-.25,height*.78,-.24));
  const p:number[]=[],ind:number[]=[],colors:number[]=[];
  const leafColors=['#41532c','#526838','#667b3e','#718342','#87974d','#4b6034','#5f7836'].map(c=>new THREE.Color(c));
  const leaves=variant%3===0?120:104;
  for(const t of points)for(let i=0;i<leaves;i++){
   const r=Math.cbrt(rand()),a=rand()*2*PI,q=rand()*2-1,f=Math.sqrt(1-q*q);
   const center=t.clone().add(T(r*f*Math.cos(a)*.85,r*q*.73,r*f*Math.sin(a)*.89));
   const axis=T(rand()-.5,rand()-.5,rand()-.5).normalize();const perpendicular=axis.clone().cross(T(0,1,.1)).normalize();
   const length=.15+rand()*.15,width=length*(.24+rand()*.16),bend=axis.clone().cross(perpendicular).multiplyScalar(length*.10);
   const offset=p.length/3,vertices=[center.clone().addScaledVector(axis,-length*.5),center.clone().addScaledVector(perpendicular,width).add(bend),center.clone().addScaledVector(axis,length*.5),center.clone().addScaledVector(perpendicular,-width).add(bend)];
   const c=leafColors[Math.floor(rand()*leafColors.length)];vertices.forEach((v,j)=>{p.push(v.x,v.y,v.z);const k=j===1||j===3?1.08:.92;colors.push(c.r*k,c.g*k,c.b*k);});ind.push(offset,offset+1,offset+2,offset,offset+2,offset+3);
  }
  custom(leaf,p,ind,undefined,colors,base);
 }
 TREE_POINTS.forEach((p,i)=>tree(p.x,p.z,5.05+rand()*1.28,i));
 // Cylindrical lamp posts, cantilevered light fixtures, traffic equipment and slatted public seating.
 for(const s of [-1,1])for(const z of [-65,-45,-24,-1,20,43,65]){
  const x=s*6.85;rod(dark,V(x,.16,z),V(x,5.6,z),.071,undefined,true);add(cylinder,metal,x,.27,z,.13,.21,.13);
  rod(dark,V(x,5.53,z),V(x-s*.86,5.72,z),.055);box(dark,x-s*1.0,5.72,z,.64,.13,.25,0);box(light,x-s*1.0,5.64,z,.52,.032,.18);
 }
 for(const p of BENCH_POINTS){
  for(const dz of [-.82,.82]){rod(dark,V(p.x-.25,.18,p.z+dz),V(p.x-.25,.61,p.z+dz),.045);rod(dark,V(p.x+.25,.18,p.z+dz),V(p.x+.25,.92,p.z+dz),.045);}
  for(let i=0;i<5;i++)box(wood,p.x-.29+i*.145,.62,p.z,.122,.076,2);
  for(let i=0;i<4;i++)box(wood,p.x+Math.sign(p.x)*.29,.75+i*.125,p.z,.075,.098,2,0,undefined,'#ffffff',0,Math.sign(p.x)*.09);
 }
 for(const s of [-1,1])for(const z of [-43,-27]){
  const x=s*8.8;rod(dark,V(x,.16,z),V(x,4.5,z),.093,undefined,true);box(black,x,3.65,z,.43,1.07,.31);
  for(const [i,m] of [trafficRed,trafficAmber,trafficGreen].entries()){add(cylinder,m,x,4.0-i*.34,z+.167,.108,.025,.108,0,undefined,'#ffffff',PI/2);box(black,x,4.12-i*.34,z+.21,.31,.06,.22);}
 }
 // A curved automotive loft rather than stacked boxes. Wheel arches cut into the flank profiles.
 function car(x:number,z:number,heading:number,palette:number){
  const base=new THREE.Matrix4().makeRotationY(heading);base.setPosition(x,0,z);
  const paint=carPaint[palette%carPaint.length],B=(m:Mat,x:number,y:number,z:number,sx:number,sy:number,sz:number,ry=0,rx=0,rz=0)=>box(m,x,y,z,sx,sy,sz,ry,base,'#ffffff',rx,rz);
  const p:number[]=[],ind:number[]=[],uv:number[]=[];
  const profile=[[-2.27,.66,.66],[-2.16,.86,.76],[-1.95,.91,.83],[-1.64,.93,.84],[-1.38,.94,.86],[-1.08,.94,.88],[-.83,.94,.93],[-.38,.94,.99],[.35,.94,.99],[.88,.94,.95],[1.15,.94,.91],[1.44,.94,.9],[1.73,.92,.89],[2.03,.9,.84],[2.21,.81,.75],[2.27,.66,.65]];
  for(const [zz,w,h] of profile){
   const wd=Math.min(Math.abs(zz+1.38),Math.abs(zz-1.42)),arch=wd<.47?.33+Math.sqrt(.47*.47-wd*wd):.32;
   const edge=Math.min(arch,h-.10);
   const ring=[[-w*.91,edge],[-w,.65],[-w*.97,h-.12],[-w*.83,h-.026],[-w*.43,h],[0,h+.014],[w*.43,h],[w*.83,h-.026],[w*.97,h-.12],[w,.65],[w*.91,edge]];
   for(const [xx,yy] of ring){p.push(xx,Math.max(yy,edge),zz);uv.push(xx*.5+.5,(zz+2.3)/4.6);}
  }
  const n=11;for(let i=0;i<profile.length-1;i++)for(let j=0;j<n-1;j++){const a=i*n+j;ind.push(a,a+n,a+1,a+1,a+n,a+n+1);}
  for(const i of [0,profile.length-1])for(let j=1;j<n-1;j++)ind.push(i*n,i*n+j,i*n+j+1);
  custom(paint,p,ind,uv,undefined,base);
  // Cabin, swept roof, angled glass and narrow painted structural pillars.
  const cab=[[-.93,.80,.96],[-.45,.66,1.38],[-.13,.65,1.46],[.54,.64,1.45],[1.10,.76,1.12],[1.30,.78,.89]];
  function cabSide(s:number){const p:number[]=[],idx:number[]=[],uv:number[]=[];for(const [zz,w,h] of cab){p.push(s*.83,.94,zz,s*w,h,zz);uv.push((zz+.93)/2.23,0,(zz+.93)/2.23,1);}for(let i=0;i<cab.length-1;i++){const a=i*2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}custom(darkGlass,p,idx,uv,undefined,base);}
  cabSide(-1);cabSide(1);
  for(let i=0;i<cab.length-1;i++){
   const [z1,w1,h1]=cab[i],[z2,w2,h2]=cab[i+1],m=i===0||i===4?darkGlass:paint;
   custom(m,[-w1,h1,z1,w1,h1,z1,-w2,h2,z2,w2,h2,z2],[0,2,1,1,2,3],[0,0,1,0,0,1,1,1],undefined,base);
  }
  for(const s of [-1,1]){
   rod(black,V(s*.13,.982,-.91),V(s*.60,1.075,-.79),.012,base);
   for(const i of [0,2,4]){const [zz,w,h]=cab[i];rod(paint,V(s*.84,.94,zz),V(s*w,h,zz),.038,base);}
   rod(paint,V(s*.8,.99,-.93),V(s*.66,1.38,-.45),.027,base);rod(paint,V(s*.64,1.45,.54),V(s*.78,.94,1.30),.028,base);
   for(const zz of [-1.38,1.42]){
    add(tire,black,s*.92,.365,zz,1,1,1,PI/2,base);add(cylinder,black,s*.90,.365,zz,.282,.19,.282,0,base,'#ffffff',0,PI/2);
    add(cylinder,metal,s*1.015,.365,zz,.225,.045,.225,0,base,'#ffffff',0,PI/2);add(cylinder,dark,s*1.039,.365,zz,.184,.012,.184,0,base,'#ffffff',0,PI/2);
    for(let i=0;i<5;i++){const a=i*PI/2.5;rod(metal,V(s*1.046,.365,zz),V(s*1.046,.365+Math.cos(a)*.185,zz+Math.sin(a)*.185),.017,base);}
    add(cylinder,metal,s*1.05,.365,zz,.053,.024,.053,0,base,'#ffffff',0,PI/2);
   }
   B(metal,s*.95,.96,-.15,.03,.041,.18);B(metal,s*.95,.96,.75,.03,.041,.18);
   rod(black,V(s*.82,1.05,-.69),V(s*.98,1.07,-.65),.035,base);B(paint,s*1.01,1.09,-.64,.21,.115,.25);
   // Flush, tapered lens housings follow the contour of the front and rear body panels.
   custom(black,[s*.26,.675,-2.271,s*.76,.69,-2.20,s*.855,.795,-2.12,s*.39,.775,-2.24],[0,1,2,0,2,3],undefined,undefined,base);
   custom(light,[s*.31,.698,-2.278,s*.735,.713,-2.209,s*.813,.77,-2.144,s*.40,.751,-2.252],[0,1,2,0,2,3],undefined,undefined,base);
   custom(red,[s*.35,.69,2.263,s*.78,.69,2.21,s*.83,.767,2.17,s*.36,.78,2.24],[0,2,1,0,3,2],undefined,undefined,base);
   B(black,s*.90,.49,-2.1,.09,.18,.21);
  }
  B(black,0,.52,-2.28,.97,.22,.018);for(let i=-2;i<=2;i++)B(metal,0,.52+i*.039,-2.294,.87,.012,.017);
  B(paint,0,.38,-2.23,1.40,.075,.065);B(black,0,.41,2.23,1.48,.11,.10);B(cream,0,.54,2.279,.45,.14,.014);B(dark,0,.545,2.29,.32,.035,.01);
 }
 if(includeLegacyCars)PARKED_CARS.forEach((p,i)=>car(p.x,p.z,p.x>0?PI:0,i));
 // Different massings and facade systems, not eight copies of the same glass wall.
 function building(b:Block){
  const base=new THREE.Matrix4().makeRotationY(b.side*PI/2);base.setPosition(b.side*11,.16,b.z);if(layout)base.premultiply(placementMatrix(findPlacement(layout,b.id)));
  const w=b.width,d=b.depth,groundH=4.5,floorH=b.style==='brick'?3.2:3.45,h=groundH+b.floors*floorH;
  const wall=b.style==='brick'?brick:b.style==='stone'?stone:charcoal,trim=b.style==='glass'?bronze:b.style==='brick'?cream:stone;
  const B=(m:Mat,x:number,y:number,z:number,sx:number,sy:number,sz:number,ry=0,tint:THREE.ColorRepresentation='#ffffff',rx=0,rz=0)=>box(m,x,y,z,sx,sy,sz,ry,base,tint,rx,rz);
  const column=(x:number,h:number,z:number,r:number)=>{rod(trim,V(x,0,z),V(x,h,z),r,base);B(stone,x,.19,z,r*2.8,.38,r*2.8);B(trim,x,h-.1,z,r*2.65,.2,r*2.65);};
  // Core sits behind the actual recessed facade. Top level setback on masonry/stone structures.
  const setback=b.style==='stone'?1.35:b.style==='brick'?.75:.30,topY=h-floorH;
  B(wall,0,(groundH+topY)/2,d/2,w-.65,topY-groundH,d-.65);
  B(wall,0,topY+floorH/2,d/2,w-2*setback-.18,floorH,d-2*setback-.1);
  B(roof,0,topY+.09,d/2,w+.12,.18,d+.12);B(trim,0,h+.12,d/2,w-2*setback+.34,.27,d-2*setback+.30);
  B(roof,0,h+.33,d/2,w-2*setback-.15,.15,d-2*setback-.15);
  B(charcoal,0,h+.9,d*.57,w*.35,1.0,d*.36);B(metal,0,h+1.44,d*.57,w*.37,.11,d*.39);
  // Genuine inset panes, piers, sill bands and mullions on different architectural grids.
  function upperFace(f:number,span:number,z:number,angle:number,cx:number,cz:number){
   const y=groundH+f*floorH,fw=span,step=b.style==='glass'?2.0:b.style==='brick'?2.35:2.7,n=Math.max(3,Math.round((fw-.6)/step)),bay=(fw-.45)/n;
   const faceBase=new THREE.Matrix4().makeRotationY(angle);faceBase.setPosition(cx,0,cz);faceBase.premultiply(base);
   const F=(m:Mat,x:number,Y:number,Z:number,sx:number,sy:number,sz:number,tint:THREE.ColorRepresentation='#ffffff')=>box(m,x,Y,Z,sx,sy,sz,0,faceBase,tint);
   const mull=b.style==='glass'?.11:.18,opening=bay-(b.style==='glass'?.19:b.style==='brick'?.50:.55),height=b.style==='glass'?floorH-.50:floorH-.92;
   F(wall,0,y+.23,z,fw,.46,.44);F(trim,0,y+floorH-.125,z-.09,fw,.20,.58);
   // Follow the existing slab/mullion planes, including the stepped-back top floor.
   // The narrower luminous face sits inside a larger graphite extrusion.
   const accent=b.style==='glass'?neonCyan:neonViolet;
   F(neonChannel,0,y+.23,z-.24,fw-.22,.16,.09);
   F(accent,0,y+.23,z-.294,fw-.31,.055,.034);
   // One vertical return per face joins the next facade's horizontal profile.
   // Keep the profile short of the floor slabs and clear of the window openings.
   const edge=-fw/2+.16,edgeH=floorH-.62;
   F(neonChannel,edge,y+floorH/2,z-.27,.15,edgeH,.10);
   F(b.style==='glass'?neonViolet:neonCyan,edge,y+floorH/2,z-.33,.048,edgeH-.08,.035);

   for(let j=0;j<=n;j++){const x=-n*bay/2+j*bay;F(wall,x,y+floorH*.5,z,.36,floorH,.49);if(b.style==='glass')F(bronze,x,y+floorH*.5,z-.28,.10,floorH,.13);}
   for(let j=0;j<n;j++){
    const x=-n*bay/2+(j+.5)*bay,center=y+.43+height/2;
    F(dark,x,center,z+.025,opening+.1,height+.15,.31);
    const occupied=(j+f+(b.side===1?1:0))%4===0;const m=occupied?litGlass:(j+f+(b.side===1?1:0))%3===0?glass2:glass;
    const tint=rand()>.82?'#a6aaa1':'#ffffff';F(m,x,center,z-.15,opening,height,.065,tint);
    for(const s of [-1,1])F(trim,x+s*(opening/2+.025),center,z-.23,mull,height+.17,.16);
    F(trim,x,center-height/2-.03,z-.24,opening+.2,.13,.23);F(trim,x,center+height/2+.03,z-.24,opening+.16,.11,.15);
    // A warm reveal set behind the outer window frame; varied occupancy gives
    // the upper floors depth without turning the entire window into a light panel.
    if((j+f+(b.side===1?1:0))%4===0)F(floorGlow,x,center+height/2-.11,z-.20,opening*.82,.075,.045);

    if(b.style==='glass'){F(bronze,x,center,z-.235,.045,height,.09);F(bronze,x,center+.30,z-.24,opening,.052,.075);}
    if(b.style==='brick'&&j%3===1&&f%2===0){F(stone,x,center+height/2+.15,z-.265,opening+.35,.18,.32);}
    if(b.style==='stone'&&f===0){F(stone,x,center-height/2-.12,z-.38,opening+.34,.18,.43);}
   }
   if(b.style==='brick'&&f===0)F(stone,0,y+.08,z-.28,fw+.18,.23,.65);
  }
  for(let f=0;f<b.floors;f++){
   const set=f===b.floors-1?setback:0;
   upperFace(f,w-2*set, .015,0,0,set);
   upperFace(f,d-2*set, .015,PI/2,-w/2+set,d/2);
   upperFace(f,d-2*set, .015,-PI/2,w/2-set,d/2);
   upperFace(f,w-2*set, .015,PI,0,d-set);
  }
  if(b.style!=='glass'){
   for(let f=1;f<b.floors-1;f++)for(const s of [-1,1]){
    const yy=groundH+f*floorH+.09,xx=s*w*.28;
    if((f+(s>0?1:0))%2!==0)continue;
    B(stone,xx,yy,-.63,3.55,.18,1.26);
    B(black,xx,yy+1.01,-1.20,3.55,.065,.065);
    for(let j=-3;j<=3;j++)B(dark,xx+j*.56,yy+.53,-1.20,.045,.96,.05);
    for(const sx of [-1,1]){B(dark,xx+sx*1.75,yy+1.01,-.63,.065,.065,1.2);B(dark,xx+sx*1.75,yy+.53,-.1,.05,.96,.05);}
   }
  }
  // Ground floor: physical wall and ceiling, recessed retail glazing, door frames and functional interiors.
  B(paving,0,.039,d/2,w-.32,.075,d-.32);B(cream,0,groundH-.12,d/2,w-.32,.25,d-.3);
  B(wall,-w/2+.16,groundH/2,d/2,.32,groundH,d);B(wall,w/2-.16,groundH/2,d/2,.32,groundH,d);
  B(wall,0,groundH/2,d-.16,w,groundH,.32);
  const door=LOBBY.doorHalf,openingW=w/2-door-.5,windowCount=Math.max(2,Math.floor(openingW/2.1)),bay=openingW/windowCount;
  for(const s of [-1,1]){
   column(s*(w/2-.45),groundH,-.11,b.style==='stone'?.19:.14);
   for(let j=0;j<windowCount;j++){
    const x=s*(door+.22+(j+.5)*bay),ww=bay-.11;
    B(dark,x,3.52,-.025,ww+.08,.15,.18);
    // Actual interior depth is visible through tinted glass. Back panel 3 m inside, with display shelves/lamps.
    if(!b.interior){
     B(charcoal,x,1.72,3.25,ww,3.5,.14);B(wood,x,1.0,2.52,ww*.83,.11,.58);
     B(light,x,3.38,1.70,ww*.7,.075,.36);B(leather,x+(j%2?.36:-.35),.73,2.09,.5,1.35,.46);
    }
    B(windowGlass,x,1.82,-.13,ww,3.23,.027);B(bronze,x-s*(ww/2+.045),1.82,-.16,.075,3.45,.16);
    B(trim,x,.18,-.10,ww+.1,.32,.33);B(bronze,x,3.49,-.14,ww+.1,.11,.18);
   }
   B(bronze,s*door,DOOR_HEIGHT/2,-.20,.16,DOOR_HEIGHT,.30);
  }
  B(trim,0,DOOR_HEIGHT+.065,-.15,door*2+.25,.13,.31);B(glass2,0,3.40,-.13,door*2-.2,.46,.07);
  if(!b.interior){for(const s of [-1,1]){B(glass2,s*.87,1.48,-.16,1.62,2.88,.11);B(bronze,s*1.28,1.02,-.27,.065,.49,.12);}B(bronze,0,1.5,-.22,.055,3,.09);}
  // Distinct retail awnings, signage and masonry cornices.
  B(trim,0,groundH-.13,-.20,w+.36,.25,.64);
  // Segmented entry plinths frame the storefront without spanning the doorway.
  for(const side of [-1,1]){
   const length=w/2-door-.65,x=side*(door+.32+length/2);
   B(neonChannel,x,.18,-.30,length,.13,.10);B(neonCyan,x,.18,-.358,length-.09,.045,.035);
  }
  if(b.style==='brick'){
   B(dark,0,3.74,-.94,w-.8,.18,1.58,0,'#ffffff',-.10);for(let x=-w/2+.6;x<w/2-.4;x+=3.0)rod(black,V(x,3.88,-.22),V(x,3.58,-1.62),.034,base);
   B(bronze,0,3.60,-1.68,w-.8,.088,.13);sign(names[b.id]??b.name,Math.min(8.8,w-3),.68,0,4.05,-.39,base,b.interior==='cafe'?'COFFEE  ·  LOUNGE':undefined);
  }else if(b.style==='stone'){
   B(stone,0,4.10,-.33,w+.35,.29,.72);B(stone,0,4.27,-.39,w+.54,.13,.91);
   for(const s of [-1,1])column(s*(door+.47),3.65,-.26,.17);
   sign(names[b.id]??b.name,Math.min(9,w-2),.66,0,3.76,-.36,base);
  }else{
   B(bronze,0,3.93,-.88,w-.7,.16,1.55);B(dark,0,3.82,-.88,w-.77,.06,1.48);
   for(let x=-w/2+1.2;x<w/2-1;x+=2.3)B(light,x,3.77,-.86,.35,.034,.42);
   sign(names[b.id]??b.name,Math.min(11,w-2),.68,0,4.22,-.38,base,b.interior==='exchange'?'WELCOME':undefined);
  }
  if(b.interior){
   // Rooms have correct floor height and a clear 3.6 m entry / central aisle.
   for(let z=2.4;z<d-1;z+=3.7)for(const x of [-w*.30,0,w*.30]){B(dark,x,4.30,z,1.3,.10,.52);B(light,x,4.235,z,1.2,.04,.44);}
   B(stone,0,2.2,d-.36,w-.6,4.3,.12);for(const s of [-1,1])for(let z=1.3;z<d-1;z+=1.38){B(wood,s*(w/2-.19),1.9,z,.065,3.8,1.28);B(light,s*(w/2-.23),3.71,z,.04,.055,1.18);}sign(names[b.id]??b.name,Math.min(10,w-3),.9,0,3.18,d-.45,base,b.interior==='cafe'?'COFFEE BAR':'RECEPTION');
   const fs=furnishings(b);
   for(const f of fs){
    if(f.kind==='desk'||f.kind==='counter'){
     B(wood,f.x,.55,f.z,f.w,1.10,f.d);B(stone,f.x,1.15,f.z,f.w+.08,.095,f.d+.08);
     if(f.kind==='desk')for(const x of [-1.35,1.35]){B(metal,x,1.30,f.z+.23,.44,.25,.35);B(dark,x,1.59,f.z+.23,.79,.47,.075);B(glass,x,1.59,f.z+.18,.72,.40,.022);}
     else for(const x of [-1.6,0,1.6]){B(black,x,1.34,f.z+.15,.53,.35,.46);B(metal,x,1.56,f.z+.15,.55,.09,.48);}
    }else if(f.kind==='sofa'){
     B(wood,f.x,.20,f.z,f.w,.3,f.d);B(teal,f.x,.48,f.z,f.w-.08,.26,f.d-.13);
     B(teal,f.x+Math.sign(f.x)*.6,.85,f.z,.27,.74,f.d);for(const s of [-1,1])B(teal,f.x,.73,f.z+s*(f.d*.45),f.w,.43,.21);
    }else if(f.kind==='table'){
     rod(dark,V(f.x,.04,f.z),V(f.x,.69,f.z),.065,base);B(wood,f.x,.73,f.z,1.32,.075,1.15);
     for(const s of [-1,1]){B(leather,f.x+s*.95,.47,f.z,.53,.11,.51);B(wood,f.x+s*1.13,.78,f.z,.09,.64,.51);for(const dz of [-.2,.2])for(const dx of [-.19,.19])rod(dark,V(f.x+s*.95+dx,.04,f.z+dz),V(f.x+s*.95+dx,.46,f.z+dz),.027,base);}
    }else{
     B(stone,f.x,.39,f.z,1.0,.76,1.0);for(let i=0;i<8;i++){const a=i*2.4;rod(bark,V(f.x,.73,f.z),V(f.x+Math.cos(a)*.38,1.43+rand()*.35,f.z+Math.sin(a)*.38),.026,base,true);}
    }
   }
  }
 }
 BLOCKS.filter(b=>!layout||findPlacement(layout,b.id).enabled).forEach(building);
 // Boulevard bus shelter with glass panels, roof overhang and integrated bench.
 const shelter=layout?VERSE_SHELTER:SHELTER;
 const shelterX=(shelter.minX+shelter.maxX)/2,shelterZ=(shelter.minZ+shelter.maxZ)/2;
 box(stone,shelterX,.21,shelterZ,1.75,.1,4.2);
 for(const sx of [-1,1])for(const sz of [-1,1])rod(dark,V(shelterX+sx*.79,.25,shelterZ+sz*1.92),V(shelterX+sx*.79,2.80,shelterZ+sz*1.92),.052);
 box(dark,shelterX,2.86,shelterZ,1.97,.19,4.45);box(light,shelterX,2.735,shelterZ,.52,.047,2.88);
 box(windowGlass,shelterX-.79,1.56,shelterZ,.035,2.38,3.82);
 for(const s of [-1,1])box(windowGlass,shelterX,1.56,shelterZ+s*1.91,1.52,2.38,.033);
 box(wood,shelterX-.40,.61,shelterZ,.64,.10,2.85);for(const z of [-1,1])box(dark,shelterX-.40,.38,shelterZ+z,.58,.39,.12);
 const bannerMap=canvasTexture('Meridian transit branding',256,512,c=>{c.fillStyle='#253952';c.fillRect(0,0,256,512);c.fillStyle='#d1b77c';for(let i=0;i<3;i++)c.fillRect(75+i*39,112-i*24,23,85+i*24);c.textAlign='center';c.fillStyle='#f1ebdc';c.font='bold 41px Arial';c.fillText('TROO',128,279);c.font='24px Arial';c.fillText('MERIDIAN',128,319);c.font='18px Arial';c.fillText('BOULEVARD',128,350);});
 const bannerMat=new THREE.MeshBasicMaterial({map:bannerMap,side:THREE.DoubleSide});materials.add(bannerMat);
 const bannerG=new THREE.PlaneGeometry(.80,1.60);geometries.add(bannerG);
 for(const z of [43,20,-24,-45]){
  const banner=new THREE.Mesh(bannerG,bannerMat);banner.position.set(7.39,3.65,z);banner.rotation.y=PI/2;scene.add(banner);rod(dark,V(6.85,4.48,z),V(7.85,4.48,z),.030);rod(dark,V(6.85,2.82,z),V(7.85,2.82,z),.030);
 }
 if(includeBackdrop){
 // Recognizable skyline landmark beyond the walkable block: curved curtain-wall tower and raised podium.
 const towerX=-3,towerZ=-99,towerH=49,towerR=8.2,sections=24;
 const towerBase=new THREE.Matrix4().makeTranslation(towerX,0,towerZ);
 box(stone,towerX,3.1,towerZ,24,6.2,20);box(roof,towerX,6.3,towerZ,24.3,.3,20.3);
 for(let f=0;f<13;f++){
  const yy=6.45+f*3.15,r=towerR-f*.055;
  for(let j=0;j<sections;j++){
   const a=j*2*PI/sections,b=(j+1)*2*PI/sections;
   const pa=V(Math.cos(a)*r,yy,Math.sin(a)*r*.91),pb=V(Math.cos(b)*r,yy,Math.sin(b)*r*.91);
   const u=pa.clone().add(V(0,2.94,0)),v=pb.clone().add(V(0,2.94,0));
   custom(j%4===0?glass2:glass,[...pa.toArray(),...pb.toArray(),...u.toArray(),...v.toArray()],[0,2,1,1,2,3],[0,0,1,0,0,1,1,1],undefined,towerBase);
   box(bronze,pa.x,yy+1.47,pa.z,.072,2.94,.072,0,towerBase);box(metal,(u.x+v.x)/2,u.y,(u.z+v.z)/2,u.distanceTo(v),.095,.12,-Math.atan2(v.z-u.z,v.x-u.x),towerBase);
  }
 }
 add(cylinder,roof,towerX,towerH-.8,towerZ,towerR-.5,.25,(towerR-.5)*.91,0);
 rod(metal,V(towerX,towerH-.5,towerZ),V(towerX,towerH+3.8,towerZ),.09);
 const towerLight=material('Landmark accent','#80a5ce',.41);towerLight.emissive.set('#3769d9');towerLight.emissiveIntensity=.65;
 for(const a of [.34,1.10])rod(towerLight,V(towerX+Math.cos(a)*(towerR+.03),6.5,towerZ+Math.sin(a)*(towerR+.03)*.91),V(towerX+Math.cos(a)*(towerR-.65),towerH-1.2,towerZ+Math.sin(a)*(towerR-.65)*.91),.087);
 // Distant district silhouettes are only backdrop, with roof setbacks; near street is navigable geometry.
 for(const s of [-1,1])for(const z of [-89,-60,-32,0,32,64,92]){
  const h=17+rand()*30,x=s*(45+rand()*9),w=13+rand()*9;box(charcoal,x,h/2,z,w,h,18);box(roof,x,h+.2,z,w*.92,.4,16);
  for(let f=3;f<h-2;f+=3.5)box(glass,x-s*(w/2+.025),f,z,.05,1.8,16,0,undefined,'#9fafd0');
 }
 }
 // One batch per material, with actual UVs and normals. No per-leaf or per-window draw calls.
 for(const [m,b] of batches){
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(b.p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(b.n,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(b.uv,2));g.setAttribute('color',new THREE.Float32BufferAttribute(b.c,3));g.computeBoundingSphere();geometries.add(g);
  const mesh=new THREE.Mesh(g,m);mesh.name=m.name;mesh.castShadow=!m.transparent;mesh.receiveShadow=true;scene.add(mesh);
 }
 unitBox.dispose();cylinder.dispose();cone.dispose();tire.dispose();
 // Baked, single textured road-shadow pass. No dynamic GPU shadow maps required.
 const sunX=-35,sunY=27,sunZ=19;
 const shadow=canvasTexture('Street contact shadows',512,1024,c=>{
  c.clearRect(0,0,512,1024);const sx=(x:number)=>(x+11)/22*512,sz=(z:number)=>(z+73)/146*1024;
  c.fillStyle='rgba(32,42,49,.23)';c.filter='blur(4px)';
  for(const b of BLOCKS){if(layout){const p=findPlacement(layout,b.id),a=baseAsset(b.id)!;if(!p.enabled||p.x!==a.x||p.z!==a.z||p.rotation!==0)continue;}const ht=4.5+b.floors*3.4,front=b.side*11,proj=-sunX/sunY*ht,projZ=-sunZ/sunY*ht;
   c.beginPath();c.moveTo(sx(front),sz(b.z-b.width/2));c.lineTo(sx(front),sz(b.z+b.width/2));c.lineTo(sx(front+proj),sz(b.z+b.width/2+projZ));c.lineTo(sx(front+proj),sz(b.z-b.width/2+projZ));c.fill();
  }
  c.filter='blur(7px)';c.fillStyle='rgba(35,40,39,.31)';
  for(const p of TREE_POINTS){c.beginPath();c.ellipse(sx(p.x+2.8),sz(p.z-1.5),59,15,-.22,0,PI*2);c.fill();}
  c.filter='blur(3px)';c.fillStyle='rgba(18,22,25,.39)';
  for(const p of PARKED_CARS){c.beginPath();c.ellipse(sx(p.x+.22),sz(p.z),27,17,0,0,PI*2);c.fill();}
 });
 // Canvas rows follow +Z after rotating the plane flat; correct the vertical texture orientation.
 shadow.flipY=true;
 const shadowMat=new THREE.MeshBasicMaterial({map:shadow,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});materials.add(shadowMat);
 const sg=new THREE.PlaneGeometry(22,146);geometries.add(sg);const sm=new THREE.Mesh(sg,shadowMat);sm.rotation.x=-PI/2;sm.position.y=.181;sm.renderOrder=2;scene.add(sm);
 // Atmospheric sky dome modeled as a smooth gradient into the horizon, with subtle cloud fields.
 const skyG=new THREE.SphereGeometry(190,48,28);const skyp=skyG.attributes.position,skyColors:number[]=[];
 const horizon=new THREE.Color('#dfcbb0'),zenith=new THREE.Color('#769bc0'),cloud=new THREE.Color('#e7d6bd');
 for(let i=0;i<skyp.count;i++){
  const x=skyp.getX(i)/190,y=skyp.getY(i)/190,z=skyp.getZ(i)/190;
  const t=Math.pow(Math.max(0,y),.62),col=horizon.clone().lerp(zenith,t);
  const n=Math.sin(x*14+z*7)*.50+Math.sin(x*28-z*21)*.24+Math.sin(z*53+x*37)*.12;
  col.lerp(cloud,Math.max(0,n-.31)*Math.max(0,Math.sin(y*PI))*1.15);skyColors.push(col.r,col.g,col.b);
 }
 skyG.setAttribute('color',new THREE.Float32BufferAttribute(skyColors,3));geometries.add(skyG);
 const skyMat=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.BackSide,fog:false,depthWrite:false,toneMapped:false});materials.add(skyMat);const sky=new THREE.Mesh(skyG,skyMat);sky.name='Atmospheric sky';sky.renderOrder=-100;scene.add(sky);
 scene.background=new THREE.Color('#dfcbb0');scene.fog=new THREE.Fog('#dfcbb0',82,175);
 scene.add(new THREE.HemisphereLight('#d7e5f5','#a08b70',1.28));const sun=new THREE.DirectionalLight('#ffe0ac',2.05);sun.name='TROO sun';sun.position.set(sunX,sunY,sunZ);scene.add(sun);
 const bounce=new THREE.AmbientLight('#c3d4f3',0);bounce.name='TROO night bounce';scene.add(bounce);
 const fill=new THREE.DirectionalLight('#c5d9ed',.28);fill.position.set(12,16,-20);scene.add(fill);
 const env=createDistrictEnvironment();textures.add(env);scene.environment=env;
 return {dispose(){scene.environment=null;for(const m of materials)m.dispose();for(const g of geometries)g.dispose();for(const t of textures)t.dispose();scene.clear();}};
}

/** Small authored lighting probe: blue sky, diffuse building bounce and broad warm/cool
 * highlights. Reflections are approximate image-based lighting, not ray traced scenery. */
export function createDistrictEnvironment(){
 const w=128,h=64,data=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=x/w,v=y/h,sky=Math.max(0,1-v*2),horizon=Math.exp(-((v-.48)**2)/.013);
  const panel=(center:number)=>Math.exp(-(Math.min(Math.abs(u-center),1-Math.abs(u-center))**2)/.003);
  const warm=panel(.16)*horizon,cool=(panel(.49)+panel(.84))*horizon;
  const i=(y*w+x)*4;data[i]=Math.min(255,38+sky*58+horizon*38+warm*122+cool*40);
  data[i+1]=Math.min(255,46+sky*73+horizon*40+warm*87+cool*99);
  data[i+2]=Math.min(255,59+sky*102+horizon*44+warm*42+cool*137);data[i+3]=255;
 }
 const t=new THREE.DataTexture(data,w,h);t.name='TROO city reflection probe';t.mapping=THREE.EquirectangularReflectionMapping;t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;return t;
}
