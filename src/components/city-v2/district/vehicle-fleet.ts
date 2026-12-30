import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {PARKED_CARS} from '../../../lib/troo-world/district-layout';
import {SUV_ROUTE,SUV_PARKED_ROUTE,SUV_PALETTES,DRIVE_START,type VehicleState} from '../../../lib/troo-world/verse-vehicle';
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
 let next=replacements.get(m);if(!next){next=m.clone();if(next instanceof THREE.MeshStandardMaterial){next.color.set(m.name==='Paint'?color:'#202a30');next.roughness=.32;next.metalness=.34;}replacements.set(m,next);}return next;
 };o.material=Array.isArray(o.material)?o.material.map(replace):replace(o.material);}});
}
export type Fleet={enter:()=>Promise<void>;pose:(state:VehicleState,delta:number)=>void;exit:()=>void;door:(open:boolean)=>void;dispose:()=>void};
export async function attachVehicleFleet(scene:THREE.Scene,signal:AbortSignal):Promise<Fleet>{
 const root=new THREE.Group();root.name='Original luxury SUV fleet';let disposed=false,rig:THREE.Object3D|undefined,detailLoading=false,screenUpdate:(speed:number)=>void=()=>{},painted:THREE.Object3D[]=[];
 let wheelAngle=0,doorOpen=false,lastSpeed=0;const brakes=new Set<THREE.MeshStandardMaterial>();
 const parked=await readModel(SUV_PARKED_ROUTE,signal,900000);
 root.add(parked);
 for(const [i,p] of PARKED_CARS.entries()){
  const car=parked.clone(true);recolor(car,SUV_PALETTES[i]);car.position.set(p.x,.02,p.z);car.rotation.y=p.x>0?Math.PI:0;root.add(car);painted.push(car);
 }
 parked.visible=false;scene.add(root);
 function dispose(){if(disposed)return;disposed=true;root.removeFromParent();disposeGroup(root);root.clear();}
 function dashboard(model:THREE.Object3D){
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=192;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Dashboard unavailable.');
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const display=new THREE.Mesh(new THREE.PlaneGeometry(.326,.111),new THREE.MeshBasicMaterial({map:texture,toneMapped:false,side:THREE.FrontSide}));display.position.set(.4,1.18,.738);display.rotation.y=Math.PI;model.add(display);
  const mapCanvas=document.createElement('canvas');mapCanvas.width=512;mapCanvas.height=192;const map=mapCanvas.getContext('2d');if(!map)throw Error('Infotainment unavailable.');
  map.fillStyle='#06141e';map.fillRect(0,0,512,192);map.strokeStyle='#2c8aa0';map.lineWidth=5;map.beginPath();map.moveTo(50,150);map.lineTo(230,150);map.lineTo(230,42);map.lineTo(450,42);map.stroke();map.fillStyle='#b4f5ff';map.font='bold 23px sans-serif';map.fillText('TROO-VERSE',28,30);map.font='18px sans-serif';map.fillText('Meridian • Preview route',26,182);map.fillStyle='#fff';map.fillRect(223,84,14,14);
  const navTexture=new THREE.CanvasTexture(mapCanvas);navTexture.colorSpace=THREE.SRGBColorSpace;
  const nav=new THREE.Mesh(new THREE.PlaneGeometry(.405,.131),new THREE.MeshBasicMaterial({map:navTexture,toneMapped:false}));nav.position.set(-.02,1.17,.738);nav.rotation.y=Math.PI;model.add(nav);
  let previous='';return (speed:number)=>{const mph=Math.round(Math.abs(speed)*2.23694),key=(speed<0?'R':'D')+mph;if(previous===key)return;previous=key;ctx.fillStyle='#071923';ctx.fillRect(0,0,512,192);ctx.strokeStyle='#1eaec9';ctx.lineWidth=5;ctx.strokeRect(7,7,498,178);ctx.fillStyle='#c8f9ff';ctx.font='bold 88px sans-serif';ctx.fillText(String(mph).padStart(2,'0'),34,113);ctx.font='bold 25px sans-serif';ctx.fillText('MPH',42,153);ctx.fillStyle='#7eecaf';ctx.fillText(speed<0?'R':'D',420,45);ctx.fillStyle='#d5f6ff';ctx.font='20px sans-serif';ctx.fillText('READY',348,150);texture.needsUpdate=true;};
 }
 return {async enter(){
  if(disposed||detailLoading)return;detailLoading=true;
  try{if(!rig){const model=await readModel(SUV_ROUTE,signal,1500000);if(disposed){disposeGroup(model);throw Error('SUV review closed.');}
   try{model.position.set(DRIVE_START.x,.02,DRIVE_START.z);model.rotation.y=DRIVE_START.yaw;recolor(model,SUV_PALETTES[0]);screenUpdate=dashboard(model);screenUpdate(0);
    model.traverse(o=>{if(o instanceof THREE.Mesh)for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m instanceof THREE.MeshStandardMaterial){if(m.name==='BrakeLight')brakes.add(m);if(m.name==='Headlight')m.emissiveIntensity=1.5;}});
    root.add(model);rig=model;
   }catch(e){disposeGroup(model);brakes.clear();throw e;}
  }painted[0].visible=false;rig.visible=true;
  }finally{detailLoading=false;}
 },pose(state,delta){
  if(!rig)return;rig.position.set(state.x,.02,state.z);rig.rotation.y=state.yaw;wheelAngle+=state.speed*delta/.48;
  for(const name of ['Wheel_FL','Wheel_FR','Wheel_RL','Wheel_RR']){const o=rig.getObjectByName(name);if(o)o.rotation.x=wheelAngle;}
  for(const name of ['Steer_FL','Steer_FR']){const o=rig.getObjectByName(name);if(o)o.rotation.y=state.steer;}
  const door=rig.getObjectByName('DoorPivot');if(door)door.rotation.y=doorOpen?-.95:0;
  for(const brake of brakes)brake.emissiveIntensity=Math.abs(state.speed)<Math.abs(lastSpeed)-.01?3:1;lastSpeed=state.speed;screenUpdate(state.speed);
 },door(open){doorOpen=open;if(rig){const d=rig.getObjectByName('DoorPivot');if(d)d.rotation.y=open?-.95:0;}},exit(){if(rig){painted[0].position.copy(rig.position);painted[0].rotation.copy(rig.rotation);rig.visible=false;painted[0].visible=true;doorOpen=false;}},dispose};
}
