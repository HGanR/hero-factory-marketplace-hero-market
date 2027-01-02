import type {CamilleDriver} from './verse-chauffeur-driver';
import type {ImperialDoorController} from './troo-imperial-doors';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {SUV_ROUTE,SUV_PARKED_ROUTE,SUV_PALETTES,VERSE_PARKED_CARS,DRIVE_START,type VehicleState} from '../../../lib/troo-world/verse-vehicle';
import type {GPSRoute} from '../../../lib/troo-world/verse-gps';
import {inspectExpansionGlb} from '../../../lib/troo-world/verse-expansion';
function disposeGroup(root:THREE.Object3D){
 const gs=new Set<THREE.BufferGeometry>(),ms=new Set<THREE.Material>(),ts=new Set<THREE.Texture>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){gs.add(o.geometry);for(const m of(Array.isArray(o.material)?o.material:[o.material])){ms.add(m);for(const t of Object.values(m))if(t instanceof THREE.Texture)ts.add(t);}}});
 for(const t of ts)t.dispose();for(const m of ms)m.dispose();for(const g of gs)g.dispose();
}
async function readModel(url:string,signal:AbortSignal,max:number){
 const res=await fetch(url,{signal,redirect:'error'});if(!res.ok||!res.body)throw Error('SUV model unavailable.');
 const reader=res.body.getReader();const chunks:Uint8Array[]=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();throw Error('SUV exceeds download budget.');}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(n);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
 const info=inspectExpansionGlb(bytes.buffer);if(info.triangles>60000||info.draws>230)throw Error('SUV exceeds geometry budget.');
 const model=(await new GLTFLoader().parseAsync(bytes.buffer,'')).scene;
 if(signal.aborted){disposeGroup(model);throw Error('SUV load cancelled.');}
 return model;
}
function recolor(root:THREE.Object3D,color:string){
 const replacements=new Map<THREE.Material,THREE.Material>();
 root.traverse(o=>{if(o instanceof THREE.Mesh){const replace=(m:THREE.Material)=>{
 if(!/^(Paint|Upper)$/.test(m.name))return m;
 let next=replacements.get(m);if(!next){next=m.clone();if(next instanceof THREE.MeshStandardMaterial){next.color.set(m.name==='Paint'?color:'#202a30');next.roughness=.23;next.metalness=.46;}replacements.set(m,next);}return next;
 };o.material=Array.isArray(o.material)?o.material.map(replace):replace(o.material);}});
}
/** Repair the open cabin-to-engine boundary without modifying either source GLB.
 * The exterior hood is already present; its single-sided shell is not a firewall. */
export function prepareCockpit(model:THREE.Object3D){
 const trim=new THREE.MeshStandardMaterial({color:'#343b40',roughness:.86,metalness:.03,emissive:'#30363a',emissiveIntensity:.20,side:THREE.DoubleSide});
 // Painted door shells have outward-facing triangles only. Add inner trim
 // within the measured GLB openings; driver-side lining follows its hinge.
 const doorMaterials=new Map<THREE.Material,THREE.Material>();
 const doorNames=/^(DoorPanel|RearDoorPanel|DoorR1|DoorR2)(?:_\d+)?$/;
 model.traverse(o=>{
  if(!(o instanceof THREE.Mesh)||!doorNames.test(o.name)&&!doorNames.test(o.parent?.name??''))return;
  const twoSided=(m:THREE.Material)=>{let liner=doorMaterials.get(m);if(!liner){liner=m.clone();liner.side=THREE.DoubleSide;doorMaterials.set(m,liner);}return liner;};
  const mesh=o as THREE.Mesh;
  mesh.material=Array.isArray(mesh.material)?mesh.material.map(twoSided):twoSided(mesh.material);
 });
 const leather=new THREE.MeshStandardMaterial({color:'#35383d',roughness:.93,metalness:.02});
 const inset=new THREE.MeshStandardMaterial({color:'#20252c',roughness:.77});
 const metal=new THREE.MeshStandardMaterial({color:'#949fa6',roughness:.35,metalness:.65});
 function doorTrim(parent:THREE.Object3D,side:number,centerZ:number,localX:number){
  function panel(name:string,w:number,h:number,l:number,x:number,y:number,z:number,material:THREE.Material){
   const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,l),material);mesh.name=name;mesh.position.set(x,y,z);parent.add(mesh);
  }
  panel('SUV opaque inner door liner',.075,.78,1.00,localX,.91,centerZ,leather);
  panel('SUV padded window sill',.11,.09,1.00,localX-side*.035,1.285,centerZ,inset);
  panel('SUV door armrest',.13,.09,.58,localX-side*.07,.99,centerZ-.08,inset);
  panel('SUV interior door handle',.035,.035,.15,localX-side*.09,1.16,centerZ+.22,metal);
  panel('SUV lower door pocket',.10,.19,.52,localX-side*.045,.65,centerZ-.12,inset);
 }
 const frontHinge=model.getObjectByName('DoorPivot'),rearHinge=model.getObjectByName('DoorPivot_RearL');
 if(frontHinge)doorTrim(frontHinge,1,-.53,-.045);
 if(rearHinge)doorTrim(rearHinge,1,-.52,-.045);
 doorTrim(model,-1,.42,-.885);doorTrim(model,-1,-.65,-.885);
 const cowlGeometry=new THREE.BufferGeometry(),vertices:number[]=[],indices:number[]=[];
 for(let i=0;i<=16;i++){
  const t=i/8-1,x=t*.96,top=1.325+.042*(1-Math.abs(t)**4);
  vertices.push(x,.55,.98,x,top,.98);
  if(i<16){const j=i*2;indices.push(j,j+1,j+2,j+1,j+3,j+2);}
 }
 cowlGeometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));cowlGeometry.setIndex(indices);cowlGeometry.computeVertexNormals();
 const cowl=new THREE.Mesh(cowlGeometry,trim);cowl.name='SUV cabin firewall';model.add(cowl);
 // A real wheel pivot preserves the existing rim, spokes, hub and badge.
 const wheel=new THREE.Group();wheel.name='SUV cockpit steering pivot';wheel.position.set(.4,1.12,.66);model.add(wheel);
 model.updateMatrixWorld(true);
 const parts:THREE.Object3D[]=[];
 model.traverse(o=>{
  if(/^(SteeringWheel|WheelSpoke|WheelHub|WheelT)(?:_\d+)?$/.test(o.name))parts.push(o);
  if(o instanceof THREE.Mesh&&/^(Dash|Console|Column|SteeringWheel|WheelHub)$/.test(o.name))o.material=trim;
 });
 for(const part of parts)wheel.attach(part);
 wheel.position.y-=.13;wheel.scale.setScalar(.90);
 const column=model.getObjectByName('Column');if(column)column.position.y-=.08;
 // Raise both physical bezels along with their live screens.
 const cluster=model.getObjectByName('ClusterScreen');if(cluster){cluster.position.y+=.025;cluster.scale.y*=1.10;}
 const center=model.getObjectByName('CenterScreen');if(center){center.position.y+=.025;center.scale.x*=1.08;center.scale.y*=1.18;}
 return wheel;
}
type GPSDestination={id:string;name:string};
export type Fleet={enter:()=>Promise<void>;pose:(state:VehicleState,delta:number)=>void;exit:()=>void;door:(open:boolean)=>void;navigation:(route:GPSRoute|null)=>void;destinations:(items:GPSDestination[])=>void;gpsHit:(u:number,v:number)=>string|null;cockpit?:(enabled:boolean)=>void;chauffeurReady?:()=>boolean;imperialDoors?:ImperialDoorController;chauffeur?:CamilleDriver;gpsScreen:()=>THREE.Object3D|undefined;dispose:()=>void};
export async function attachVehicleFleet(scene:THREE.Scene,signal:AbortSignal):Promise<Fleet>{
 const root=new THREE.Group();root.name='Original luxury SUV fleet';let disposed=false,rig:THREE.Object3D|undefined,detailLoading=false,screenUpdate:(speed:number)=>void=()=>{},navUpdate:(route:GPSRoute|null)=>void=()=>{},painted:THREE.Object3D[]=[];
 let cockpitWheel:THREE.Group|undefined;let wheelAngle=0,doorOpen=false,lastSpeed=0,navItems:GPSDestination[]=[],navPage=0,menuOpen=true,lastRoute:GPSRoute|null=null,redrawNav=()=>{};const brakes=new Set<THREE.MeshStandardMaterial>();
 const parked=await readModel(SUV_PARKED_ROUTE,signal,900000);
 root.add(parked);
 for(const [i,p] of VERSE_PARKED_CARS.entries()){
  const car=parked.clone(true);recolor(car,SUV_PALETTES[i]);car.position.set(p.x,.02,p.z);car.rotation.y=p.x>0?Math.PI:0;root.add(car);painted.push(car);
 }
 parked.visible=false;scene.add(root);
 // Two actual low beams track the drivable SUV, including when parked.
 const headRig=new THREE.Group();headRig.name='SUV road lighting rig';root.add(headRig);
 for(const side of [-1,1]){
  const lamp=new THREE.SpotLight('#fff3dc',0,42,.34,.52,2);lamp.name='SUV low beam '+side;
  lamp.userData.nightIntensity=950;lamp.position.set(side*.64,1.04,2.68);lamp.target.position.set(side*.95,.12,18);
  headRig.add(lamp,lamp.target);
 }
 function syncLamps(p:{x:number;z:number;yaw:number}){headRig.position.set(p.x,.02,p.z);headRig.rotation.y=p.yaw;}
 syncLamps(DRIVE_START);
 function dispose(){if(disposed)return;disposed=true;root.removeFromParent();disposeGroup(root);root.clear();}
 function dashboard(model:THREE.Object3D){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=384;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Dashboard unavailable.');ctx.scale(2,2);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  const display=new THREE.Mesh(new THREE.PlaneGeometry(.326,.122),new THREE.MeshBasicMaterial({map:texture,toneMapped:false,side:THREE.FrontSide}));display.name='SUV speedometer display';display.position.set(.4,1.205,.738);display.rotation.y=Math.PI;model.add(display);
  const mapCanvas=document.createElement('canvas');mapCanvas.width=1024;mapCanvas.height=384;const mapContext=mapCanvas.getContext('2d');if(!mapContext)throw Error('Infotainment unavailable.');const map:CanvasRenderingContext2D=mapContext;map.scale(2,2);
  const navTexture=new THREE.CanvasTexture(mapCanvas);navTexture.colorSpace=THREE.SRGBColorSpace;navTexture.anisotropy=4;
  const nav=new THREE.Mesh(new THREE.PlaneGeometry(.437,.155),new THREE.MeshBasicMaterial({map:navTexture,toneMapped:false}));nav.name='TROO GPS display';nav.position.set(-.02,1.195,.738);nav.rotation.y=Math.PI;model.add(nav);
  let lastNav='';
  function drawNav(){const route=lastRoute,showMenu=menuOpen||!route;const signature=showMenu?'menu:'+navPage+':'+navItems.map(d=>d.name).join('|'):route.id+route.instruction+Math.round(route.distance);if(signature===lastNav)return;lastNav=signature;
   map.fillStyle='#06141e';map.fillRect(0,0,512,192);map.strokeStyle='#247d90';map.lineWidth=3;map.strokeRect(4,4,504,184);
   map.fillStyle='#a8f7ff';map.font='bold 23px sans-serif';map.fillText('TROO GPS',18,29);
   if(showMenu){map.fillStyle='#7df5c6';map.font='bold 23px sans-serif';map.fillText('‹',378,28);map.fillText('›',478,28);map.font='18px sans-serif';map.fillText(String(navPage+1)+'/'+Math.max(1,Math.ceil(navItems.length/4)),410,27);
    navItems.slice(navPage*4,navPage*4+4).forEach((item,i)=>{const y=39+i*36;map.fillStyle=i%2?'#102b34':'#153943';map.fillRect(12,y,488,32);map.fillStyle='#d7f7f8';map.font='bold 24px sans-serif';map.fillText(item.name,24,y+24,460);});
    if(!navItems.length){map.fillStyle='#c1dce4';map.font='bold 23px sans-serif';map.fillText('No destinations available',18,90);}
   }
   else{map.fillStyle='#e7faff';map.font='bold 25px sans-serif';map.fillText(route.name,18,65,300);map.fillStyle='#7df5c6';map.font='bold 24px sans-serif';map.fillText(Math.round(route.distance)+' m',18,99);map.font='bold 22px sans-serif';map.fillText(route.instruction,18,140,300);
    const ps=route.points,minX=Math.min(...ps.map(p=>p.x)),maxX=Math.max(...ps.map(p=>p.x)),minZ=Math.min(...ps.map(p=>p.z)),maxZ=Math.max(...ps.map(p=>p.z)),scale=140/Math.max(20,maxX-minX,maxZ-minZ),x=(v:number)=>340+(v-minX)*scale,z=(v:number)=>30+(v-minZ)*scale;
    map.lineWidth=6;map.lineJoin='round';map.strokeStyle='#50e6cd';map.beginPath();ps.forEach((p,i)=>i?map.lineTo(x(p.x),z(p.z)):map.moveTo(x(p.x),z(p.z)));map.stroke();const dest=ps.at(-1);if(dest){map.fillStyle='#ffcf7a';map.beginPath();map.arc(x(dest.x),z(dest.z),7,0,Math.PI*2);map.fill();}
   }navTexture.needsUpdate=true;
  }
  redrawNav=drawNav;navUpdate=(route)=>{if(route&&route.id!==lastRoute?.id)menuOpen=false;lastRoute=route;if(!route)menuOpen=true;drawNav();};navUpdate(null);
  let previous='';return (speed:number)=>{const mph=Math.round(Math.abs(speed)*2.23694),key=(speed<0?'R':'D')+mph;if(previous===key)return;previous=key;ctx.fillStyle='#071923';ctx.fillRect(0,0,512,192);ctx.strokeStyle='#1eaec9';ctx.lineWidth=5;ctx.strokeRect(7,7,498,178);ctx.fillStyle='#c8f9ff';ctx.font='bold 88px sans-serif';ctx.fillText(String(mph).padStart(2,'0'),34,113);ctx.font='bold 25px sans-serif';ctx.fillText('MPH',42,153);ctx.fillStyle='#7eecaf';ctx.fillText(speed<0?'R':'D',420,45);ctx.fillStyle='#d5f6ff';ctx.font='20px sans-serif';ctx.fillText('READY',348,150);texture.needsUpdate=true;};
 }
 return {
 gpsScreen(){return rig?.getObjectByName('TROO GPS display');},
 async enter(){
  if(disposed||detailLoading)return;detailLoading=true;
  try{if(!rig){const model=await readModel(SUV_ROUTE,signal,1500000);if(disposed){disposeGroup(model);throw Error('SUV review closed.');}
   try{model.position.set(DRIVE_START.x,.02,DRIVE_START.z);model.rotation.y=DRIVE_START.yaw;recolor(model,SUV_PALETTES[0]);cockpitWheel=prepareCockpit(model);screenUpdate=dashboard(model);screenUpdate(0);
    model.traverse(o=>{if(o instanceof THREE.Mesh)for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m instanceof THREE.MeshStandardMaterial){if(m.name==='BrakeLight')brakes.add(m);if(m.name==='Headlight')m.emissiveIntensity=1.5;}});
    root.add(model);rig=model;
   }catch(e){disposeGroup(model);brakes.clear();throw e;}
  }painted[0].visible=false;rig.visible=true;
  }finally{detailLoading=false;}
 },pose(state,delta){
  syncLamps(state);if(!rig)return;rig.position.set(state.x,.02,state.z);rig.rotation.y=state.yaw;wheelAngle+=state.speed*delta/.48;if(cockpitWheel)cockpitWheel.rotation.z=state.steer*1.6;
  for(const name of ['Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR']){const o=rig.getObjectByName(name);if(o)o.rotation.x=wheelAngle;}
  for(const name of ['Steer_FL','Steer_FR']){const o=rig.getObjectByName(name);if(o)o.rotation.y=state.steer;}
  const door=rig.getObjectByName('DoorPivot');if(door)door.rotation.y=doorOpen?-.95:0;
  for(const brake of brakes)brake.emissiveIntensity=Math.abs(state.speed)<Math.abs(lastSpeed)-.01?3:1;lastSpeed=state.speed;screenUpdate(state.speed);
 },navigation(route){navUpdate(route);},destinations(items){navItems=items;navPage=0;menuOpen=true;redrawNav();},gpsHit(u,v){
  if(!Number.isFinite(u)||!Number.isFinite(v)||u<0||u>1||v<0||v>1)return null;
  if(!menuOpen&&lastRoute){menuOpen=true;redrawNav();return null;}
  const x=u*512,y=(1-v)*192;if(y<37){if(x>=465)navPage=Math.min(Math.max(0,Math.ceil(navItems.length/4)-1),navPage+1);else if(x>=350&&x<410)navPage=Math.max(0,navPage-1);redrawNav();return null;}
  const row=Math.floor((y-39)/36),item=row>=0&&row<4?navItems[navPage*4+row]:undefined;
  if(!item)return null;menuOpen=false;return item.id;
 },door(open){doorOpen=open;if(rig){const d=rig.getObjectByName('DoorPivot');if(d)d.rotation.y=open?-.95:0;}},exit(){if(rig){painted[0].position.copy(rig.position);painted[0].rotation.copy(rig.rotation);rig.visible=false;painted[0].visible=true;doorOpen=false;}},dispose};
}
