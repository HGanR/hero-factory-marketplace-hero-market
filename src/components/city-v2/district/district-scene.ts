import * as THREE from 'three';
import { BLOCKS, BENCH_POINTS, LOBBY, PARKED_CARS, TREE_POINTS, type Block } from '../../../lib/troo-world/district-layout';

/** Baked-looking original architectural materials; no remote images, huge maps or imported scene. */
export function buildDistrict(scene: THREE.Scene) {
 const geometries=new Set<THREE.BufferGeometry>(), materials=new Set<THREE.Material>(), textures=new Set<THREE.Texture>();
 const box=new THREE.BoxGeometry(1,1,1);geometries.add(box);
 const dummy=new THREE.Object3D();
 const matrix=new THREE.Matrix4(), batches=new Map<THREE.Material,{matrices:THREE.Matrix4[],colors:THREE.Color[]}>();
 let seed=374;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 const color=(c:THREE.ColorRepresentation)=>new THREE.Color(c);
 function tex(w:number,h:number,draw:(c:CanvasRenderingContext2D)=>void){const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const c=canvas.getContext('2d');if(!c)throw Error('Texture canvas unavailable');draw(c);const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=1;textures.add(t);return t;}
 function material(c:THREE.ColorRepresentation,map?:THREE.Texture,roughness=0.82,emissive?:THREE.ColorRepresentation){const m=new THREE.MeshStandardMaterial({color:c,map:map??null,roughness,metalness:0,emissive:emissive??0,emissiveIntensity:emissive?0.30:0});materials.add(m);return m;}
 function noise(c:CanvasRenderingContext2D,w:number,h:number,count:number,amount=.1){for(let i=0;i<count;i++){c.fillStyle=rand()>.5?`rgba(255,255,255,${rand()*amount})`:`rgba(0,0,0,${rand()*amount})`;c.fillRect(rand()*w,rand()*h,1+rand()*2,1+rand()*2);}}
 const asphaltMap=tex(128,128,c=>{c.fillStyle='#444850';c.fillRect(0,0,128,128);noise(c,128,128,12000,.28);});asphaltMap.wrapS=asphaltMap.wrapT=THREE.RepeatWrapping;asphaltMap.repeat.set(21,70);
 const pavingMap=tex(256,256,c=>{c.fillStyle='#a09c91';c.fillRect(0,0,256,256);for(let y=0;y<256;y+=64)for(let x=-64;x<256;x+=64){const xx=x+(y/64%2)*32;const t=134+Math.round(rand()*24);c.fillStyle=`rgb(${t+15},${t+10},${t})`;c.fillRect(xx+1,y+1,62,62);}noise(c,256,256,9000,.15);});pavingMap.wrapS=pavingMap.wrapT=THREE.RepeatWrapping;pavingMap.repeat.set(1,22);
 const glassMap=tex(128,128,c=>{const g=c.createLinearGradient(0,0,110,128);g.addColorStop(0,'#87b4c4');g.addColorStop(.29,'#476c83');g.addColorStop(.52,'#a2b7ba');g.addColorStop(.67,'#293f57');g.addColorStop(1,'#162c40');c.fillStyle=g;c.fillRect(0,0,128,128);c.fillStyle='rgba(241,215,169,.14)';c.beginPath();c.moveTo(0,4);c.lineTo(128,25);c.lineTo(128,37);c.lineTo(0,14);c.fill();c.fillStyle='rgba(237,243,237,.065)';c.fillRect(17,0,8,128);c.fillRect(94,0,3,128);noise(c,128,128,2200,.03);});
 const warmMap=tex(128,128,c=>{const g=c.createLinearGradient(0,0,0,128);g.addColorStop(0,'#262c35');g.addColorStop(.18,'#bc9566');g.addColorStop(.35,'#715649');g.addColorStop(.72,'#353c43');g.addColorStop(1,'#181d22');c.fillStyle=g;c.fillRect(0,0,128,128);for(let i=0;i<4;i++){c.fillStyle='#b39365';c.fillRect(12+i*29,30,16,3);c.fillStyle='#403c35';c.fillRect(13+i*29,67,18,45);c.fillStyle='#7e6050';c.fillRect(15+i*29,75,14,12);}c.fillStyle='rgba(164,203,222,.17)';c.fillRect(0,0,128,128);});
 const stoneMap=tex(128,128,c=>{c.fillStyle='#a9a79b';c.fillRect(0,0,128,128);noise(c,128,128,6500,.12);c.fillStyle='rgba(48,45,40,.24)';c.fillRect(0,126,128,2);c.fillRect(126,0,2,128);});
 const brickMap=tex(256,128,c=>{c.fillStyle='#746862';c.fillRect(0,0,256,128);for(let y=0;y<128;y+=16)for(let x=-32;x<256;x+=32){const v=119+Math.floor(rand()*30);c.fillStyle=`rgb(${v+40},${v-3},${v-17})`;c.fillRect(x+(y/16%2)*16+1,y+1,30,14);}noise(c,256,128,9000,.15);});brickMap.wrapS=brickMap.wrapT=THREE.RepeatWrapping;brickMap.repeat.set(7,9);
 const lobbyGlass=new THREE.MeshStandardMaterial({color:'#88b7c5',roughness:.32,metalness:.05,transparent:true,opacity:.24,depthWrite:false});materials.add(lobbyGlass);
 const asphalt=material('#ffffff',asphaltMap),paving=material('#ffffff',pavingMap),curb=material('#a9a79a'),ground=material('#746f62'),white=material('#e5ddd0'),gold=material('#c8a64f'),dark=material('#263038'),black=material('#171d21'),metal=material('#64727a',undefined,.42),stone=material('#ffffff',stoneMap),brick=material('#e1d2bd',brickMap),glass=material('#f3f6f6',glassMap,.37,'#38617b'),warm=material('#ffffff',warmMap,.55,'#67451e'),charcoal=material('#414951'),roof=material('#68716d'),blue=material('#7e9aaf'),cream=material('#c7c0aa'),wood=material('#805b3c'),leaf=material('#4f663e'),bark=material('#60513e'),light=material('#fff3d4',undefined,.5,'#ffe1a4'),teal=material('#95e6dc',undefined,.4,'#52e2d9');
 function batch(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,ry=0,tint:THREE.ColorRepresentation='#ffffff',base?:THREE.Matrix4,rx=0,rz=0){dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,rz);dummy.scale.set(sx,sy,sz);dummy.updateMatrix();const a=batches.get(m)??{matrices:[],colors:[]};if(!batches.has(m))batches.set(m,a);a.matrices.push(base?matrix.multiplyMatrices(base,dummy.matrix).clone():dummy.matrix.clone());a.colors.push(color(tint));}
 function place(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,ry=0,tint?:THREE.ColorRepresentation){batch(m,x,y,z,sx,sy,sz,ry,tint);}
 function plane(map:THREE.Texture,w:number,h:number,x:number,y:number,z:number,angle:number,base?:THREE.Matrix4,alpha=false){const m=new THREE.MeshBasicMaterial({map,color:0xffffff,transparent:false,alphaTest:alpha?.45:0,side:THREE.DoubleSide,depthWrite:true,toneMapped:false});materials.add(m);const g=new THREE.PlaneGeometry(w,h);geometries.add(g); const mesh=new THREE.Mesh(g,m);mesh.position.set(x,y,z);mesh.rotation.y=angle;mesh.updateMatrix();if(base)mesh.applyMatrix4(base);scene.add(mesh);return mesh;}
 function sign(text:string,w:number,h:number,x:number,y:number,z:number,base?:THREE.Matrix4,night=false){const t=tex(512,96,c=>{c.fillStyle=night?'#15282c':'#17252c';c.fillRect(0,0,512,96);c.strokeStyle='#95a79d';c.lineWidth=2;c.strokeRect(4,4,504,88);c.font='600 39px Arial';c.textAlign='center';c.textBaseline='middle';c.fillStyle=night?'#aefcf0':'#f5eedb';c.fillText(text,256,49,470);});plane(t,w,h,x,y,z,Math.PI,base);}
 // Roadway, sidewalks with curbs and intersection. Shallow physical curb is reflected in walkingHeight.
 place(ground,0,-.25,0,76,.4,152);place(asphalt,0,-.05,0,12.8,.1,146);place(asphalt,0,-.045,-35,72,.1,12.4);
 for(const s of [-1,1])for(const [z,len] of [[-57,31.6],[19.6,96.8]]){place(paving,s*18.3,.07,z,23.8,.18,len);place(curb,s*6.55,.08,z,.3,.16,len);place(white,s*6.25,.012,z,.095,.012,len);}
 for(let z=-69;z<=70;z+=6){if(Math.abs(z+35)<8)continue;place(gold,-.10,.012,z,.09,.014,3.1);place(gold,.10,.012,z,.09,.014,3.1);}
 for(let x=-31;x<32;x+=6){if(Math.abs(x)<8)continue;place(gold,x,.015,-35,3.1,.011,.1);}
 for(const z of [-42.5,-27.5]){for(let x=-5.5;x<=5.5;x+=1.15)place(white,x,.019,z,.67,.012,3.4);place(white,0,.018,z+(z<-35?-2.2:2.2),12,.01,.13);}
 for(const x of [-7.7,7.7])for(let z=-40.5;z<-29;z+=1.14)place(white,x,.02,z,2.5,.012,.63);
 // Tree shadows are inexpensive transparent-looking baked patches; no dynamic shadow maps.
 const shadowMat=material('#817f73');
 for(const p of TREE_POINTS){place(shadowMat,p.x,.169,p.z,1.05,.013,1.05);place(ground,p.x,.22,p.z,1.0,.12,1.0);place(bark,p.x,1.55,p.z,.19,2.7,.19);place(bark,p.x+.13,2.65,p.z,.13,1.13,.13,.16);}
 // Original hand-painted tree cards, crossed to give dimensional canopies. Texture alpha is cut out.
 const treeMap=tex(256,256,c=>{c.clearRect(0,0,256,256);const clusters=[[128,92,72],[84,119,60],[171,124,61],[126,153,74],[129,54,45]];for(const [cx,cy,r] of clusters){for(let i=0;i<1000;i++){const a=rand()*Math.PI*2,rad=Math.sqrt(rand())*r;const x=cx+Math.cos(a)*rad,y=cy+Math.sin(a)*rad*.75;const v=rand();c.fillStyle=v<.25?'#324b31':v<.55?'#46613b':v<.82?'#6f8550':'#9a9d5b';c.beginPath();c.ellipse(x,y,2+rand()*5,1.4+rand()*4,rand()*3,0,Math.PI*2);c.fill();}}});
 for(const p of TREE_POINTS){for(const a of [0,Math.PI/3,Math.PI*2/3])plane(treeMap,4.8,5,p.x,3.8,p.z,a,undefined,true);}
 // Street lamps and seating.
 for(const s of [-1,1])for(const z of [-65,-45,-24,-1,20,43,65]){const x=s*6.85;place(dark,x,2.95,z,.12,5.8,.12);place(dark,x-s*.43,5.65,z,.92,.12,.13);place(light,x-s*.91,5.56,z,.65,.09,.28);place(metal,x,.4,z,.23,.55,.23);}
 for(const p of BENCH_POINTS){for(const dz of [-.82,.82])place(dark,p.x,.42,p.z+dz,.55,.5,.12);for(let i=0;i<5;i++)place(wood,p.x-.31+i*.145,.73,p.z,.11,.09,2);for(let i=0;i<3;i++)place(wood,p.x+Math.sign(p.x)*.37,1.02+i*.14,p.z,.08,.11,2);}
 for(const s of [-1,1])for(const z of [-43,-27]){const x=s*8.8;place(dark,x,2.05,z,.18,4.1,.18);place(black,x,3.5,z,.44,1.06,.44);place(material('#c13b2b',undefined,.8,'#ff5137'),x,3.83,z+.24,.2,.20,.055);place(dark,x,3.51,z+.24,.25,.23,.055);place(teal,x,3.19,z+.24,.17,.17,.05);}
 // Parked car studies: layered body, roof glass slopes, separate wheels, lights and bumpers.
 const cars=[material('#2d465b',undefined,.3),material('#ccc9bf',undefined,.32),material('#79544a',undefined,.32)];const wheelGeometry=new THREE.CylinderGeometry(.36,.36,.24,12);geometries.add(wheelGeometry);
 PARKED_CARS.forEach((p,i)=>{const m=cars[i];place(m,p.x,.69,p.z,1.84,.55,4.55);place(m,p.x,.99,p.z,1.58,.24,3.72);place(m,p.x,1.43,p.z+.12,1.4,.13,1.82);place(glass,p.x,1.2,p.z-.98,1.36,.46,.1,0);place(glass,p.x,1.2,p.z+1.12,1.36,.46,.1,0);for(const s of [-1,1]){place(glass,p.x+s*.72,1.22,p.z+.04,.10,.36,1.92);place(m,p.x+s*.75,1.03,p.z+.05,.13,.22,1.88);for(const dz of [-1.4,1.4]){const tire=new THREE.Mesh(wheelGeometry,black);tire.rotation.z=Math.PI/2;tire.position.set(p.x+s*.91,.38,p.z+dz);scene.add(tire);}place(light,p.x+s*.64,.79,p.z-2.3,.35,.13,.05);place(gold,p.x+s*.63,.79,p.z+2.3,.38,.12,.05);}place(metal,p.x,.48,p.z-2.3,1.65,.13,.10);});
 function building(b:Block){const base=new THREE.Matrix4().makeRotationY(b.side*Math.PI/2);base.setPosition(b.side*11,.16,b.z);const w=b.width,d=b.depth,front=b.style==='glass'?charcoal:b.style==='brick'?brick:stone,band=b.style==='glass'?metal:cream;const h=5+b.floors*3.25;
 const B=(m:THREE.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,ry=0,tint?:THREE.ColorRepresentation)=>batch(m,x,y,z,sx,sy,sz,ry,tint,base);
 // Non-enterable towers have solid bodies. Ground-floor commercial facade is articulated and recessed.
 B(front,0,5+(h-5)/2,d/2,w,h-5,d);B(dark,0,h+.08,d/2,w+.42,.28,d+.42);B(roof,0,h+.29,d/2,w-.7,.15,d-.7);
 B(metal,0,h+.6,d*.62,w*.46,1.0,d*.38);B(roof,0,h+1.13,d*.62,w*.48,.14,d*.41);
 for(let f=0;f<b.floors;f++){const y=5.72+f*3.25; B(band,0,y-.35,-.14,w+.21,.25,.35);for(let x=-w/2+1.5;x<w/2-1;x+=2.7){const variation=rand();B(dark,x,y+1.0,-.10,2.18,2.42,.17);B(variation<.12?warm:glass,x,y+1.0,-.218,1.98,2.18,.075,0,variation<.12?'#ffffff':variation>.7?'#c8d3d7':'#edf2f2');B(band,x,y+1.0,-.275,.055,2.18,.06);B(band,x,y+.91,-.275,1.98,.05,.06);}
 for(const s of [-1,1])for(let z=1.5;z<d-1;z+=2.65){B(dark,s*(w/2+.065),y+1,z,.16,2.40,2.16);B(glass,s*(w/2+.16),y+1,z,.07,2.15,1.96);B(band,s*(w/2+.21),y+1,z,.06,2.15,.05);}}
 for(const s of [-1,1]){B(band,s*(w/2-.11),h/2,-.26,.27,h,.47);B(front,s*(w/2-.16),2.5,d/2,.32,5,d);}
 B(front,0,2.5,d-.175,w,5,.35);B(dark,0,4.8,-.2,w+.3,.40,.68);B(metal,0,4.52,-.8,w-.45,.13,1.6);B(dark,0,4.44,-.8,w-.55,.06,1.48);
 if(!b.lobby)B(charcoal,0,2.5,d/2,w-.45,5,d-.6);
 // Ground storefronts: framing, mullions, warm interiors reflected on pane material.
 for(const s of [-1,1])for(let x=3.05;x<w/2-.4;x+=2.55){const px=s*x; if(b.lobby){B(dark,px-1.19,2.15,-.09,.10,3.95,.22);B(dark,px+1.19,2.15,-.09,.10,3.95,.22);B(lobbyGlass,px,2.26,-.24,2.29,3.47,.075);}else{B(dark,px,2.15,-.09,2.48,3.95,.22);B(warm,px,2.26,-.24,2.29,3.47,.075);}B(metal,px,2.26,-.29,.07,3.47,.08);B(band,px,.43,-.26,2.45,.25,.18);B(band,px,4.13,-.25,2.45,.13,.17);}
 B(band,0,4.08,-.19,3.75,.20,.42);B(metal,-1.85,2.04,-.17,.11,4.01,.28);B(metal,1.85,2.04,-.17,.11,4.01,.28);
 if(!b.lobby){for(const s of [-1,1]){B(glass,s*.88,2.09,-.23,1.67,3.94,.17);B(metal,s*1.26,1.1,-.38,.07,.50,.1);}B(metal,0,2.04,-.32,.065,4.0,.1);}
 sign(b.name,Math.min(13,w-2),1.05,0,3.95,-.45,base,b.lobby); B(teal,0,4.66,-1.55,w-.6,.035,.045);
 if(b.lobby){ // Actual geometry and open doorway, with reception furnished at real scale.
 B(cream,0,.03,d/2,w-.35,.08,d-.35);B(cream,0,4.77,d/2,w-.4,.25,d-.4);B(dark,0,4.6,d/2,w-1.2,.05,d-1.2);
 for(const x of [-7,-3.5,0,3.5,7])for(const z of [3,8,13,17])B(light,x,4.56,z,.84,.05,.28);
 B(stone,0,2.5,d-.35,w-.75,5,.15);sign('TROO EXCHANGE',10,1.2,0,3.15,d-.49,base,true);
 // Desk at world x=24.5..27 (local z=13.5..16), with workstations behind.
 B(wood,0,.63,14.75,5.55,1.18,2.45);B(cream,0,1.26,14.75,5.75,.13,2.65);B(teal,0,.35,13.51,5.45,.065,.04);
 for(const x of [-1.45,1.45]){B(metal,x,1.45,15.2,.55,.26,.38);B(dark,x,1.77,15.2,.90,.53,.10);B(glass,x,1.77,15.14,.82,.45,.04);}
 for(const x of [-8.7,8.7]){B(wood,x,.24,10.55,1.65,.45,2.26);B(blue,x,.54,10.55,1.58,.22,2.22);B(blue,x+Math.sign(x)*.68,.96,10.55,.22,.78,2.22);}
 }
 }
 BLOCKS.forEach(building);
 // Distant context beyond the walkable district; fog-softened roofline only, never navigable geometry.
 for(const s of [-1,1])for(const z of [-82,-63,-38,-12,14,42,69,87]){const h=17+rand()*26,x=s*(44+rand()*10);place(blue,x,h/2,z,12+rand()*9,h,15+rand()*9,0,'#aeb6bb');place(charcoal,x,h+.25,z,10,.5,12,0,'#b4babf');}
 for(const z of [-90,90])for(const x of [-25,-8,17,32]){const h=12+rand()*22;place(stone,x,h/2,z,11,h,12,0,'#b3bcc0');}

 // Efficient static batches. One instanced draw per material, not per window or paving tile.
 for(const [m,a] of batches){const inst=new THREE.InstancedMesh(box,m,a.matrices.length);a.matrices.forEach((v,i)=>{inst.setMatrixAt(i,v);inst.setColorAt(i,a.colors[i]);});inst.computeBoundingSphere();scene.add(inst);}
 // Gradient sky avoids HDR environment maps and postprocessing on the older GPU.
 scene.background=new THREE.Color('#c6d3d9');scene.fog=new THREE.Fog('#c6d3d9',63,149);
 scene.add(new THREE.HemisphereLight('#e8f1fa','#9d8b73',2.25));const sun=new THREE.DirectionalLight('#ffe5ba',2.6);sun.position.set(-48,55,35);scene.add(sun);
 return {dispose(){for(const m of materials)m.dispose();for(const g of geometries)g.dispose();for(const t of textures)t.dispose();scene.clear();}};
}
