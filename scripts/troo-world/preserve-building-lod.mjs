// Geometry fidelity export: preserve original material and indexed components.
// Target error in placed meters, not a blanket percent/fixed triangle cap.
// Invoke from repo root: node scripts/troo-world/preserve-building-lod.mjs SOURCE_DIR OUTPUT_DIR
import fs from 'node:fs';
import path from 'node:path';
import {Matrix4,Matrix3,Vector3,Quaternion} from 'three';
import {MeshoptSimplifier as S} from 'meshoptimizer';
await S.ready;
const [source,out,variant]=process.argv.slice(2);
const airportDetail=variant==='--airport-detail';
const airportViewing=airportDetail||variant==='--airport-viewing-apron';
const placements=[
 ['smart-trust','SMART_TRUST_HQ_V5.glb',78,-63,60,48,1,-Math.PI/2],
 ['center','TROO_CENTER_V6.glb',-78,-63,60,48,1,Math.PI/2],
 ['ai','TROO_AI_STUDIOS_V7.glb',-157,0,64,48,1,Math.PI/2],
 ['sovereign','TROO_ID_STUDIO_V1.glb',78,0,60,48,1.45,-Math.PI/2],
 ['seal-maker','SEAL_MAKER_STUDIOS_V1.glb',-157,-63,64,48,1,Math.PI/2],
 ['airport','airport_cycle_30min.glb',0,-161,320,100,.49,0],
];
const vector=new Vector3();
function load(file,yaw){
 const b=fs.readFileSync(file),len=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+len)),bin=b.subarray(28+len);
 function accessor(i){const a=g.accessors[i],v=g.bufferViews[a.bufferView],comp={SCALAR:1,VEC3:3}[a.type],width={5126:4,5125:4,5123:2,5121:1}[a.componentType];if(!comp||!width||a.sparse)throw Error('Unsupported accessor');const read={5126:'readFloatLE',5125:'readUInt32LE',5123:'readUInt16LE',5121:'readUInt8'}[a.componentType];const values=new (a.componentType===5126?Float32Array:Uint32Array)(a.count*comp);for(let j=0;j<a.count;j++)for(let k=0;k<comp;k++)values[j*comp+k]=bin[read]((v.byteOffset??0)+(a.byteOffset??0)+j*(v.byteStride??comp*width)+k*width);return values;}
 const parts=[],lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 function walk(i,parent){const n=g.nodes[i],local=n.matrix?new Matrix4().fromArray(n.matrix):new Matrix4().compose(new Vector3(...(n.translation??[0,0,0])),new Quaternion(...(n.rotation??[0,0,0,1])),new Vector3(...(n.scale??[1,1,1]))),m=parent.clone().multiply(local);
 if(n.mesh!==undefined)for(const prim of g.meshes[n.mesh].primitives){if((prim.mode??4)!==4)continue;const positions=accessor(prim.attributes.POSITION),indices=prim.indices!==undefined?accessor(prim.indices):Uint32Array.from({length:positions.length/3},(_,k)=>k);for(let j=0;j<positions.length;j+=3){vector.fromArray(positions,j).applyMatrix4(m);for(let k=0;k<3;k++){const v=vector.getComponent(k);positions[j+k]=v;lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v);}}const normals=airportDetail&&prim.attributes.NORMAL!==undefined?accessor(prim.attributes.NORMAL):undefined;if(normals){const normalMatrix=new Matrix3().getNormalMatrix(m);for(let j=0;j<normals.length;j+=3)vector.fromArray(normals,j).applyMatrix3(normalMatrix).normalize().toArray(normals,j);}parts.push({positions,indices,normals,material:prim.material??0,name:n.name??''});}
 for(const child of n.children??[])walk(child,m);}
 for(const i of g.scenes[g.scene??0].nodes)walk(i,new Matrix4().makeRotationY(yaw));
 return {g,parts,lo,hi};
}
function exportGlb(file,materials,batches){
 const chunks=[],views=[],accessors=[],meshes=[],nodes=[];let length=0;
 function append(a,type,componentType,min,max,target){const b=Buffer.from(a.buffer,a.byteOffset,a.byteLength),pad=(4-b.length%4)%4;const id=views.length;views.push({buffer:0,byteOffset:length,byteLength:b.length,target});chunks.push(b,Buffer.alloc(pad));length+=b.length+pad;const ai=accessors.length;accessors.push({bufferView:id,componentType,count:a.length/(type==='VEC3'?3:1),type,...(min?{min,max}:{})});return ai;}
 for(const [material,parts] of batches){let nv=0,ni=0;for(const p of parts){nv+=p.positions.length;ni+=p.indices.length;}
 const pos=new Float32Array(nv),idx=new Uint32Array(ni),normals=airportDetail?new Float32Array(nv):undefined;let v=0,i=0;const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const p of parts){pos.set(p.positions,v);if(normals){if(!p.normals)throw Error('Missing source normals');normals.set(p.normals,v);}for(let n=0;n<p.indices.length;n++)idx[i+n]=p.indices[n]+v/3;v+=p.positions.length;i+=p.indices.length;}
 for(let j=0;j<pos.length;j++) {const k=j%3;lo[k]=Math.min(lo[k],pos[j]);hi[k]=Math.max(hi[k],pos[j]);}
 const pa=append(pos,'VEC3',5126,lo,hi,34962),use16=pos.length/3<=65535,ia=append(use16?Uint16Array.from(idx):idx,'SCALAR',use16?5123:5125,null,null,34963);
 nodes.push({mesh:meshes.length});meshes.push({primitives:[{attributes:{POSITION:pa,...(normals?{NORMAL:append(normals,'VEC3',5126,null,null,34962)}:{})},indices:ia,material,mode:4}]});
 }
 const g={asset:{version:'2.0',generator:'TROO-VERSE topology-preserving static export'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,meshes,materials,bufferViews:views,accessors,buffers:[{byteLength:length}]};
 const raw=Buffer.from(JSON.stringify(g)),json=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]),h=Buffer.alloc(20),bh=Buffer.alloc(8);h.writeUInt32LE(0x46546c67);h.writeUInt32LE(2,4);h.writeUInt32LE(28+json.length+length,8);h.writeUInt32LE(json.length,12);h.writeUInt32LE(0x4e4f534a,16);bh.writeUInt32LE(length);bh.writeUInt32LE(0x004e4942,4);fs.writeFileSync(file,Buffer.concat([h,json,bh,...chunks]));
}
for(const [id,filename,x,z,w,d,preferred,yaw] of placements){
 if(airportViewing&&id!=='airport')continue;
 const file=path.join(source,filename);if(!fs.existsSync(file))continue;
 const {g,parts,lo,hi}=load(file,yaw),scale=Math.min(preferred,(w-6)/(hi[0]-lo[0]),(d-6)/(hi[2]-lo[2])),batches=new Map();let before=0,after=0,maxErr=0;
 // The city overview uses the original shape and signage. Treat outer tower glazing as tinted,
 // opaque facade glass so layered transparent triangles cannot corrupt its appearance.
 const mats=g.materials.map(m=>{const copy=structuredClone(m);if(['smart-trust','ai','center'].includes(id)&&copy.alphaMode==='BLEND'){copy.alphaMode='OPAQUE';copy.pbrMetallicRoughness.baseColorFactor[3]=1;copy.pbrMetallicRoughness.roughnessFactor=.3;}return copy;});
 // Retain the original gate aircraft; add a parked, human-scale regional jet on
 // the eastern apron by reusing the owner's supplied plane and landing gear.
 if(airportViewing&&id==='airport'){
  const aircraft=parts.filter(p=>p.name==='Airliner'||p.name.startsWith('Gear_'));
  if(!aircraft.length)throw Error('Original aircraft missing');
  for(const p of aircraft){
   const positions=p.positions.slice();
   for(let i=0;i<positions.length;i+=3){
    positions[i]=(positions[i]*.62+105-x)/scale;
    positions[i+1]=(positions[i+1]*.62+.13-.05)/scale+lo[1];
    positions[i+2]=((positions[i+2]-60)*.62-160-z)/scale+(lo[2]+hi[2])/2;
   }
   parts.push({...p,positions,name:'Viewing apron '+p.name});
  }
 }
 for(const p of parts){
  // Exclude redundant, dense surrounding glow shells (retain the original luminous cores),
  // and occluded high-rise interiors behind the preview's opaque facade glazing.
  if(id==='center'&&(/^Neon_.*_pink$/.test(p.name)||/_office_(back|floor|ceiling|lights|desks)_/.test(p.name)))continue;
  if(id==='smart-trust'&&['warm','Interior luminous ceiling panels','SMART TRUST | neon letter contours'].includes(p.name))continue;
  if(id==='ai'&&['warm','Electric blue sign outline'].includes(p.name))continue;
  if(airportDetail){
   const positions=p.positions.map((v,i)=>(v-(i%3===0?(lo[0]+hi[0])/2:i%3===1?lo[1]:(lo[2]+hi[2])/2))*scale+(i%3===0?x:i%3===1?.05:z));
   const group=batches.get(p.material)??[];group.push({...p,positions});batches.set(p.material,group);before+=p.indices.length/3;after+=p.indices.length/3;continue;
  }
  // Deduplicate effectively identical source positions; keep all geometry separate by primitive.
  const unique=[],remap=new Uint32Array(p.positions.length/3),map=new Map();
  for(let i=0;i<p.positions.length;i+=3){const a=[(p.positions[i]-(lo[0]+hi[0])/2)*scale+x,(p.positions[i+1]-lo[1])*scale+.05,(p.positions[i+2]-(lo[2]+hi[2])/2)*scale+z],key=a.map(v=>Math.round(v*100000)).join(',');let idx=map.get(key);if(idx===undefined){idx=unique.length/3;map.set(key,idx);unique.push(...a);}remap[i/3]=idx;}
  const pos=Float32Array.from(unique),raw=Uint32Array.from(p.indices,i=>remap[i]),valid=[];for(let i=0;i<raw.length;i+=3)if(raw[i]!==raw[i+1]&&raw[i]!==raw[i+2]&&raw[i+1]!==raw[i+2])valid.push(raw[i],raw[i+1],raw[i+2]);
  const input=Uint32Array.from(valid);before+=p.indices.length/3;
  const isText=/letter|sign|subtitle|branding|neon_.*pink/i.test(p.name),limit=isText?.018:.055;
  let idx=input;
  if(input.length>90){const result=S.simplify(input,pos,3,Math.max(36,Math.floor(input.length*.055/3)*3),Math.min(.15,limit/Math.max(.0001,S.getScale(pos,3))));idx=result[0];maxErr=Math.max(maxErr,result[1]*S.getScale(pos,3));}
  const [rem,used]=S.compactMesh(idx),compact=new Float32Array(used*3);for(let i=0;i<rem.length;i++)if(rem[i]!==0xffffffff&&rem[i]<used)compact.set(pos.subarray(i*3,i*3+3),rem[i]*3);
  if(!idx.length)continue;const group=batches.get(p.material)??[];group.push({positions:compact,indices:idx});batches.set(p.material,group);after+=idx.length/3;
 }
 fs.mkdirSync(out,{recursive:true});const dest=path.join(out,id+'.glb');exportGlb(dest,mats,batches);
 console.log(id,{before,after,bytes:fs.statSync(dest).size,maxErr,scale});
}
