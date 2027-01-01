import * as THREE from 'three';
import type {GPSRoute} from '../../../lib/troo-world/verse-gps';

export type GPSDestination={id:string;name:string};

export type CockpitDisplayProfile={
 clusterSize:[number,number];
 clusterPosition:[number,number,number];
 navigationSize:[number,number];
 navigationPosition:[number,number,number];
};

export const SUV_DISPLAY_PROFILE:CockpitDisplayProfile={
 clusterSize:[.326,.122],
 clusterPosition:[.4,1.205,.738],
 navigationSize:[.437,.155],
 navigationPosition:[-.02,1.195,.738]
};

export function createCockpitDisplays(
 model:THREE.Object3D,
 profile:CockpitDisplayProfile
){
 let navItems:GPSDestination[]=[];
 let navPage=0,menuOpen=true;
 let lastRoute:GPSRoute|null=null;
 let redrawNav=()=>{};
 let navUpdate:(route:GPSRoute|null)=>void=()=>{};
 function dashboard(model:THREE.Object3D,profile: CockpitDisplayProfile){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=384;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Dashboard unavailable.');ctx.scale(2,2);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  const display=new THREE.Mesh(new THREE.PlaneGeometry(...profile.clusterSize),new THREE.MeshBasicMaterial({map:texture,toneMapped:false,side:THREE.FrontSide}));display.name='SUV speedometer display';display.position.set(...profile.clusterPosition);display.rotation.y=Math.PI;model.add(display);
  const mapCanvas=document.createElement('canvas');mapCanvas.width=1024;mapCanvas.height=384;const mapContext=mapCanvas.getContext('2d');if(!mapContext)throw Error('Infotainment unavailable.');const map:CanvasRenderingContext2D=mapContext;map.scale(2,2);
  const navTexture=new THREE.CanvasTexture(mapCanvas);navTexture.colorSpace=THREE.SRGBColorSpace;navTexture.anisotropy=4;
  const nav=new THREE.Mesh(new THREE.PlaneGeometry(...profile.navigationSize),new THREE.MeshBasicMaterial({map:navTexture,toneMapped:false}));nav.name='TROO GPS display';nav.position.set(...profile.navigationPosition);nav.rotation.y=Math.PI;model.add(nav);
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
 const updateSpeed=dashboard(model,profile);
 updateSpeed(0);

 return {
  speed:updateSpeed,
  navigation(route:GPSRoute|null){navUpdate(route);},
  destinations(items:GPSDestination[]){
   navItems=items;
   navPage=0;
   menuOpen=true;
   redrawNav();
  },
  gpsHit(u:number,v:number){
   if(!Number.isFinite(u)||!Number.isFinite(v)||
      u<0||u>1||v<0||v>1)return null;
   if(!menuOpen&&lastRoute){
    menuOpen=true;
    redrawNav();
    return null;
   }
   const x=u*512,y=(1-v)*192;
   if(y<37){
    if(x>=465)
     navPage=Math.min(
      Math.max(0,Math.ceil(navItems.length/4)-1),
      navPage+1
     );
    else if(x>=350&&x<410)
     navPage=Math.max(0,navPage-1);
    redrawNav();
    return null;
   }
   const row=Math.floor((y-39)/36);
   const item=row>=0&&row<4?
    navItems[navPage*4+row]:undefined;
   if(!item)return null;
   menuOpen=false;
   return item.id;
  }
 };
}
