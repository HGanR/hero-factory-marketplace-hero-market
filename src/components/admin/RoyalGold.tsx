"use client";
import {useEffect,useRef,useState} from "react";
import * as THREE from "three";
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";

export default function RoyalGold({artwork}:{artwork:string}){
 const host=useRef<HTMLDivElement>(null);
 const textureRef=useRef<THREE.Texture|null>(null);
 useEffect(()=>{let active=true;const img=new Image();img.onload=()=>{if(active&&textureRef.current){textureRef.current.image=img;textureRef.current.needsUpdate=true}};img.src=artwork;return()=>{active=false}},[artwork]);
 const [error,setError]=useState("");
 const [motion,setMotion]=useState(true);
 const [template,setTemplate]=useState<"royal"|"electric">("royal");
 const moving=useRef(true);
 useEffect(()=>{moving.current=motion},[motion]);
 useEffect(()=>{
 const el=host.current;if(!el)return;
 let renderer:THREE.WebGLRenderer;
 try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false})}catch{setError("WebGL unavailable. Return to Design to edit your card.");return}
 const electric=template==="electric";
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x050b17);
 const camera=new THREE.PerspectiveCamera(38,1,.1,50);camera.position.set(0,1,9);camera.lookAt(0,.25,0);
 renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.45;
 el.appendChild(renderer.domElement);
 const pmrem=new THREE.PMREMGenerator(renderer);const room=new RoomEnvironment();const env=pmrem.fromScene(room,.04);scene.environment=env.texture;room.dispose();pmrem.dispose();
 const gold=new THREE.MeshStandardMaterial({color:electric?0xa8cfff:0xffc34b,metalness:1,roughness:.16,envMapIntensity:1.7});
 const black=new THREE.MeshStandardMaterial({color:0x101019,metalness:.8,roughness:.22});
 const ruby=new THREE.MeshPhysicalMaterial({color:electric?0x9944ff:0xff164d,metalness:.25,roughness:.07,clearcoat:1});
 const diamond=new THREE.MeshPhysicalMaterial({color:0xeaffff,metalness:.65,roughness:.06,clearcoat:1});
 const cyan=new THREE.MeshStandardMaterial({color:0x00eaff,emissive:0x00bfff,emissiveIntensity:2});
 const violet=new THREE.MeshStandardMaterial({color:0xb24dff,emissive:0x8b22ff,emissiveIntensity:3});
 const card=new THREE.Group();scene.add(card);card.position.y=.45;
 function mesh(g:THREE.BufferGeometry,m:THREE.Material,x:number,y:number,z:number,parent:THREE.Object3D=card){const o=new THREE.Mesh(g,m);o.position.set(x,y,z);parent.add(o);return o}
 function outline(w:number,h:number){const s=new THREE.Shape();const c=.13;s.moveTo(-w/2+c,-h/2);s.lineTo(w/2-c,-h/2);s.lineTo(w/2,-h/2+c);s.lineTo(w/2,h/2-c);s.lineTo(w/2-c,h/2);s.lineTo(-w/2+c,h/2);s.lineTo(-w/2,h/2-c);s.lineTo(-w/2,-h/2+c);s.closePath();return s}
 const shape=outline(2.85,3.72);shape.holes.push(new THREE.Path(outline(2.42,3.23).getPoints().reverse()));
 mesh(new THREE.ExtrudeGeometry(shape,{depth:.28,bevelEnabled:true,bevelThickness:.045,bevelSize:.045,bevelSegments:3,steps:1}),gold,0,0,-.14);
 mesh(new THREE.BoxGeometry(2.7,3.55,.12),black,0,0,-.12);
 if(electric){const rail=outline(2.77,3.64);rail.holes.push(new THREE.Path(outline(2.70,3.57).getPoints().reverse()));mesh(new THREE.ExtrudeGeometry(rail,{depth:.018,bevelEnabled:false}),cyan,0,0,.19);for(const x of [-1.35,1.35])for(const y of [-1.2,-.6,0,.6,1.2])mesh(new THREE.BoxGeometry(.055,.26,.04),violet,x,y,.22);const halo=mesh(new THREE.TorusGeometry(1.78,.035,12,96),violet,0,-1.83,0,scene);halo.rotation.x=Math.PI/2;}
 const texture=new THREE.Texture();textureRef.current=texture;const initial=new Image();initial.onload=()=>{if(textureRef.current===texture&&!texture.image){texture.image=initial;texture.needsUpdate=true}};initial.src=artwork;texture.colorSpace=THREE.SRGBColorSpace;
 mesh(new THREE.PlaneGeometry(2.42,3.23312),new THREE.MeshBasicMaterial({map:texture}),0,0,.15);
 for(const x of [-1.32,1.32])for(const y of [-1.73,1.73]){const gem=mesh(new THREE.OctahedronGeometry(.14),ruby,x,y,.24);gem.scale.z=.65;}
 for(const y of [-1.74,1.74])for(const x of [-.85,-.42,0,.42,.85])mesh(new THREE.OctahedronGeometry(.065),diamond,x,y,.23);
 mesh(new THREE.CylinderGeometry(1.8,1.95,.27,96),black,0,-2.02,0,scene);
 mesh(new THREE.CylinderGeometry(1.82,1.82,.065,96),gold,0,-1.94,0,scene);
 const ring=mesh(new THREE.TorusGeometry(1.65,.025,12,96),cyan,0,-1.87,0,scene);ring.rotation.x=Math.PI/2;
 scene.add(new THREE.HemisphereLight(0xdffaff,0x413020,2));
 const light=new THREE.DirectionalLight(electric?0xc4a0ff:0xffe1a0,4);light.position.set(3,5,5);scene.add(light);
 const rim=new THREE.DirectionalLight(0x66dfff,3);rim.position.set(-4,2,-3);scene.add(rim);
 const resize=()=>{const w=Math.max(1,el.clientWidth),h=Math.max(1,el.clientHeight);renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix()};const observer=new ResizeObserver(resize);observer.observe(el);resize();
 let id=0;const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 let angle=0;const tick=(t:number)=>{if(moving.current&&!reduced){angle=Math.sin(t*.00065)*.55;card.position.y=.45+Math.sin(t*.0012)*.08;}card.rotation.y=angle;renderer.render(scene,camera);id=requestAnimationFrame(tick)};id=requestAnimationFrame(tick);
 return()=>{cancelAnimationFrame(id);observer.disconnect();scene.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();const mats=Array.isArray(o.material)?o.material:[o.material];mats.forEach(m=>m.dispose())}});textureRef.current=null;texture.dispose();env.dispose();renderer.dispose();renderer.domElement.remove()};
 },[template]);
 return <section className="flex min-h-0 flex-1 flex-col gap-2"><div className="flex items-center gap-3"><strong className="text-cyan-200">Container template</strong><select aria-label="Container template" className="rounded border border-cyan-500 bg-slate-900 p-1" value={template} onChange={e=>setTemplate(e.target.value==="electric"?"electric":"royal")}><option value="royal">Royal Gold</option><option value="electric">Electric Sovereign</option></select><label><input type="checkbox" checked={motion} onChange={e=>setMotion(e.target.checked)}/> Floating rotation</label></div>{error&&<p role="alert">{error}</p>}<div ref={host} className="min-h-[360px] flex-1 overflow-hidden rounded-xl"/><p className="text-xs text-slate-300">Live artwork texture preview. Interactive links and saved container settings are not enabled in this prototype.</p></section>
}
