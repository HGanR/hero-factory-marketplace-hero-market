'use client';
import {useLayoutEffect,useMemo,useRef} from 'react';
import * as THREE from 'three';
type V3=[number,number,number];
type Part={p:V3;s:V3;c:string;rotation?:V3};
const dark='#172335',metal='#36475c',black='#0b1320',blue='#57add8',white='#e5e8ef';
const part=(p:V3,s:V3,c:string,rotation?:V3):Part=>({p,s,c,rotation});
/** A small set of instanced primitives for furniture detail, keys and indicators.
 * No new lights, shadow maps, textures, or models are loaded on town startup. */
function Blocks({parts,glow=false}:{parts:Part[];glow?:boolean}){
 const ref=useRef<THREE.InstancedMesh>(null);
 useLayoutEffect(()=>{const mesh=ref.current;if(!mesh)return;const temp=new THREE.Object3D(),color=new THREE.Color();parts.forEach((p,i)=>{temp.position.set(...p.p);temp.scale.set(...p.s);temp.rotation.set(...(p.rotation??[0,0,0]));temp.updateMatrix();mesh.setMatrixAt(i,temp.matrix);mesh.setColorAt(i,color.set(p.c))});mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere()},[parts]);
 return <instancedMesh ref={ref} args={[undefined,undefined,parts.length]} raycast={glow?()=>{}:undefined}><boxGeometry args={[1,1,1]}/>{glow?<meshBasicMaterial color="white"/>:<meshStandardMaterial color="white" metalness={.28} roughness={.65}/>}</instancedMesh>;
}
/** Recessed blue strips: self-colored geometry, not illumination spilling outside. */
export function RoomPiping({x0,x1,z0,z1,floor,ceiling}:{x0:number;x1:number;z0:number;z1:number;floor:number;ceiling:number}){
 const {housing,lines}=useMemo(()=>{const housing:Part[]=[],lines:Part[]=[];const add=(p:V3,s:V3,offset:V3)=>{housing.push(part(p.map((v,i)=>v+offset[i]) as V3,s.map(v=>v<.09?v+.025:v) as V3,'#172a43'));lines.push(part(p,s,blue))};const y=ceiling-.09;for(const x of [x0,x1]){add([x,y,(z0+z1)/2],[.04,.045,z1-z0],[0,.038,0]);for(const z of [z0,z1])add([x,(floor+y)/2,z],[.045,y-floor,.045],[x===x0?-.035:.035,0,z===z0?-.035:.035])}for(const z of [z0,z1])add([(x0+x1)/2,y,z],[x1-x0,.045,.04],[0,.038,0]);return{housing,lines}},[x0,x1,z0,z1,floor,ceiling]);
 return <group name="Interior_Blue_Piping"><Blocks parts={housing}/><Blocks parts={lines} glow/></group>;
}
function KeyboardRack({position,onActivate}:{position:V3;onActivate:()=>void}){
 const {body,led}=useMemo(()=>{const body:Part[]=[],led:Part[]=[];
 for(const x of [-1.48,1.48]){body.push(part([x,.05,0],[.16,.10,1.1],black),part([x,.77,-.13],[.12,1.54,.16],metal),part([x,1.13,.14],[.14,.10,.7],metal))}
 for(const [y,z,w] of [[.94,.21,3],[1.58,-.28,2.42]]){
  body.push(part([0,y,z],[w,.17,.85],dark),part([0,y+.092,z-.28],[w-.1,.035,.25],black));
  const count=w===3?25:21,step=(w-.25)/count;
  for(let i=0;i<count;i++){const x=-w/2+.125+step*(i+.5);body.push(part([x,y+.104,z+.16],[step-.006,.045,.45],white));if(i<count-1&&[0,1,3,4,5].includes(i%7))body.push(part([x+step/2,y+.137,z+.005],[step*.63,.06,.28],black))}
  for(let i=0;i<8;i++){const x=-w/2+.24+i*.17;body.push(part([x,y+.12,z-.28],[.1,.07,.09],metal));led.push(part([x,y+.162,z-.28],[.055,.012,.055],i<4?'#73afcb':'#8d7eda'))}
  led.push(part([w/2-.40,y+.12,z-.28],[.44,.015,.13],'#72c7dd'));
 }
 return {body,led}},[]);
 return <group name="TROO_Stacked_Synths" position={position} rotation={[0,Math.PI,0]} onClick={e=>{e.stopPropagation();onActivate()}}><Blocks parts={body}/><Blocks parts={led} glow/></group>;
}
function Screen({position,width=1.4,height=.85,kind='daw'}:{position:V3;width?:number;height?:number;kind?:'daw'|'nft'}){
 const {body,ui}=useMemo(()=>{const body=[part([0,0,0],[width,height,.10],black),part([0,-height/2-.16,-.025],[.10,.31,.10],metal),part([0,-height/2-.3,0],[.44,.04,.34],metal)];const ui=[part([0,0,.057],[width-.075,height-.075,.015],'#131e30'),part([0,height/2-.065,.076],[width-.14,.04,.012],'#527696')];
 if(kind==='daw'){for(let i=0;i<5;i++){const y=height*.29-i*height*.135;ui.push(part([-width*.35,y,.076],[width*.19,height*.09,.012],['#577d98','#627b9d','#7e72ad','#627b9d','#577d98'][i]));for(let j=0;j<4;j++)if((i+j)%3!==0)ui.push(part([-width*.18+j*width*.18,y,.078],[width*.16,height*.065,.014],['#55a2b5','#ae7daf','#9fba88','#677cb5'][i%4]))}}
 else{ui.push(part([-width*.22,-.025,.077],[width*.34,height*.6,.014],'#2f607b'));for(let i=0;i<5;i++)ui.push(part([width*.19,height*.24-i*height*.12,.077],[width*(.36-i*.035),height*.042,.014],i%2?'#8c8cc9':'#72b7d4'))}
 return{body,ui}},[width,height,kind]);
 return <group position={position}><Blocks parts={body}/><Blocks parts={ui} glow/></group>;
}
export function StudioChair({position,rotation=0}:{position:V3;rotation?:number}){
 const body=useMemo(()=>{const p:Part[]=[part([0,.47,0],[.61,.13,.58],black),part([0,.79,.25],[.57,.65,.12],dark,[-.13,0,0]),part([0,.24,0],[.085,.43,.085],metal),part([0,.49,.25],[.10,.12,.12],metal)];
 for(const x of [-.34,.34])p.push(part([x,.64,0],[.065,.31,.065],metal),part([x,.78,.016],[.1,.06,.37],dark));for(let i=0;i<5;i++){const a=i*Math.PI*2/5;p.push(part([Math.sin(a)*.18,.08,Math.cos(a)*.18],[.065,.055,.36],metal,[0,a,0]),part([Math.sin(a)*.35,.045,Math.cos(a)*.35],[.09,.09,.08],black))}return p},[]);
 return <group position={position} rotation={[0,rotation,0]}><Blocks parts={body}/></group>;
}
export function RecordingFixtures({onActivate}:{onActivate:(s:'keys'|'console'|'booth')=>void}){
 const {walls,rack,indicators,meters}=useMemo(()=>{
 const walls:Part[]=[],rack:Part[]=[],indicators:Part[]=[];
 // Stable booth with a visible 1.5m doorway, acoustic wall panels and viewing window.
 walls.push(part([-6.78,1.62,-5.4],[.22,3.24,3.9],dark),part([-4.6,1.62,-7.23],[4.35,3.24,.22],dark),part([-2.43,1.62,-5.4],[.22,3.24,3.9],dark),part([-5.47,.46,-3.58],[2.85,.92,.22],dark),part([-5.47,2.84,-3.58],[2.85,.8,.22],dark),part([-4.6,3.11,-3.58],[4.35,.26,.22],metal),part([-3.96,1.46,-3.58],[.10,2.92,.22],metal),part([-2.44,1.46,-3.58],[.10,2.92,.22],metal));
 for(let i=0;i<10;i++){walls.push(part([-8.95,1.55,-6.5+i*1.35],[.16,2.35,.91],i%2?'#28364a':'#1e2a3e'));walls.push(part([-6.35+i*1.05,1.56,8.25],[.76,2.4,.15],i%2?'#28364a':'#1e2a3e'))}
 // Rack effects, interface, power amps, sampler pads, all off the circulation lane.
 for(const x of [-.48,1.18]){
  rack.push(part([x,.68,-7.19],[1.25,1.36,.76],black),part([x,1.37,-7.19],[1.38,.10,.86],metal));
  for(let i=0;i<6;i++){const y=.2+i*.18;rack.push(part([x,y,-6.78],[1.16,.15,.09],i%2?metal:dark));for(let j=0;j<4;j++){rack.push(part([x-.40+j*.18,y,-6.71],[.075,.075,.06],black));indicators.push(part([x+.36,y,-6.71],[.075,.025,.015],['#68cca2','#6cb2db','#d9a96c'][i%3]))}}
 }
 for(let i=0;i<16;i++)indicators.push(part([.38+(i%4)*.13,1.44,-6.93-Math.floor(i/4)*.13],[.10,.025,.10],['#72c4e0','#9f8ade','#63baaa','#e0a96e'][i%4]));
 const meters:Part[]=[];
 for(let i=0;i<24;i++){const x=-6.65+i*.1436;for(let j=0;j<7;j++)meters.push(part([x,1.19,1.25+j*.027],[.086,.01,.018],j<4?'#58bc9b':j<6?'#dbbc69':'#df7d79'))}
 return{walls,rack,indicators,meters}},[]);
 return <group name="TROO_Refined_Studio"><group position={[0,4.2,0]} name="TROO_Refined_Production_Floor">
 <RoomPiping x0={-9.42} x1={9.52} z0={-8.46} z1={8.42} floor={.1} ceiling={3.77}/>
 <Blocks parts={walls}/>
 <mesh position={[-5.47,1.66,-3.58]}><boxGeometry args={[2.63,1.46,.055]}/><meshStandardMaterial color="#7baabc" transparent opacity={.28} depthWrite={false} roughness={.18}/></mesh>
 <group onClick={e=>{e.stopPropagation();onActivate('booth')}}><mesh position={[-3.2,2.8,-3.43]}><boxGeometry args={[1.27,.17,.06]}/><meshBasicMaterial color="#58a9c5"/></mesh><mesh position={[-4.62,1.7,-5.05]}><boxGeometry args={[.7,.9,.55]}/><meshBasicMaterial transparent opacity={0} depthWrite={false}/></mesh></group>
 <KeyboardRack position={[2.25,0,7.12]} onActivate={()=>onActivate('keys')}/>
 <group onClick={e=>{e.stopPropagation();onActivate('keys')}}><Blocks parts={rack}/><Blocks parts={indicators} glow/></group>
 <group onClick={e=>{e.stopPropagation();onActivate('console')}}>
 <Blocks parts={meters} glow/><Screen position={[-5,2.03,.96]} width={1.5} height={.88}/>
 <Screen position={[-6.45,2.03,.96]} width={1.22} height={.8}/>
 <Screen position={[-3.55,2.03,.96]} width={1.22} height={.8}/>
 <mesh position={[-5,1.21,2.0]}><boxGeometry args={[4.1,.32,1.5]}/><meshBasicMaterial transparent opacity={0} depthWrite={false}/></mesh>
 </group>
 <StudioChair position={[-5,0,3.45]}/>
 </group>
 <group position={[6.61,8.4,4.75]} name="Third_Floor_Open_Entrance">
  <mesh position={[0,1.45,-1.04]}><boxGeometry args={[.22,2.9,.15]}/><meshStandardMaterial color={metal}/></mesh>
  <mesh position={[0,1.45,1.04]}><boxGeometry args={[.22,2.9,.15]}/><meshStandardMaterial color={metal}/></mesh>
  <mesh position={[0,2.88,0]}><boxGeometry args={[.22,.16,2.22]}/><meshStandardMaterial color={metal}/></mesh>
  <mesh position={[.13,2.83,0]}><boxGeometry args={[.025,.045,1.95]}/><meshBasicMaterial color={blue}/></mesh>
 </group>
 </group>;
}

export function NFTDesignDesk({position,reception=false,onActivate}:{position:V3;reception?:boolean;onActivate:()=>void}){
 const {body,lights}=useMemo(()=>{const width=reception?3.7:2.9,body=[part([0,.97,0],[width,.13,1.01],metal),part([0,.90,0],[width-.12,.07,.95],dark),part([0,.50,-.40],[width-.22,.84,.10],dark)],lights:Part[]=[];
 for(const x of [-width/2+.18,width/2-.18]){body.push(part([x,.46,-.03],[.22,.87,.74],black),part([x+.0,.14,-.02],[.36,.13,.85],metal));lights.push(part([x,.53,.35],[.055,.55,.025],blue))}
 lights.push(part([0,1.015,.48],[width-.13,.045,.025],blue),part([0,.14,-.33],[width-.45,.036,.025],'#6c7fbc'));
 body.push(part([0,1.06,.20],[.64,.025,.23],black),part([.51,1.063,.20],[.11,.035,.19],black));for(let i=0;i<16;i++)lights.push(part([-.27+(i%8)*.071,1.079,.15+Math.floor(i/8)*.07],[.051,.012,.05],'#8295b3'));
 return{body,lights}},[reception]);
 return <group position={position} name={reception?'NFT_Refined_Concierge':'NFT_Refined_Design_Console'} onClick={e=>{e.stopPropagation();onActivate()}}><Blocks parts={body}/><Blocks parts={lights} glow/><Screen position={[-.65,1.57,-.19]} width={1.2} height={.72} kind="nft"/><Screen position={[.65,1.57,-.19]} width={1.2} height={.72} kind="nft"/>{!reception&&<StudioChair position={[0,0,1.05]}/>}</group>;
}

/** Original geometric gallery pieces, integrated into the design studio's rear wall. */
export function NFTGallery({floor,level}:{floor:number;level:number}){
 const {body,light}=useMemo(()=>{const body:Part[]=[],light:Part[]=[];for(let i=0;i<4;i++){
  const x=-8.1+i*3.7;
  body.push(part([x,1.85,-8.86],[2.85,2.16,.17],metal),part([x,1.85,-8.72],[2.62,1.94,.14],black),part([x,.81,-8.59],[2.62,.07,.05],dark));
  for(let j=0;j<7;j++){const a=(j*2.399+level*.8+i*.63),r=.16+j*.10;light.push(part([x+Math.cos(a)*r,1.85+Math.sin(a)*r,-8.62],[.18+.08*(j%3),.35+.13*(j%3),.018],['#65b6d2','#667cb4','#a38cc8','#9eb8cb'][(j+i+level)%4],[0,0,a]))}
  light.push(part([x,2.82,-8.61],[2.54,.035,.025],blue));
 }return{body,light}},[level]);
 return <group position={[0,floor,0]} name="NFT_Original_Gallery"><Blocks parts={body}/><Blocks parts={light} glow/></group>;
}
