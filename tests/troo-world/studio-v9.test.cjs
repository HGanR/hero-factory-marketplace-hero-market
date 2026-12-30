'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript'),THREE=require('three');
const root=path.resolve(__dirname,'../..'),cache=new Map();
function load(name){
 if(cache.has(name))return cache.get(name);
 const source=fs.readFileSync(path.join(root,'src/lib/troo-world',name+'.ts'),'utf8');
 const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
 assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
 const mod={exports:{}};new Function('module','exports','require',out.outputText)(mod,mod.exports,p=>p.startsWith('./')?load(p.slice(2)):require(p));cache.set(name,mod.exports);return mod.exports;
}
const {addStudioUpperApproach,studioV9Walker}=load('studio-v9-navigation');
const {fromInteriorLocal,toInteriorLocal}=load('stadium-navigation');
const audio=load('studio-audio');
async function loadActualStudio(){
 const raw=fs.readFileSync(path.join(root,'public/models/world-assets/TROO-Studio-V9-Materials.glb'));
 const length=raw.readUInt32LE(12),json=JSON.parse(raw.subarray(20,20+length).toString()),bin=raw.subarray(28+length);
 // Strip only textures from a disposable test copy to load the real mesh geometry without a browser.
 const strip=x=>{if(!x||typeof x!=='object')return;for(const k of Object.keys(x)){if(/Texture$/.test(k))delete x[k];else strip(x[k])}};
 json.materials.forEach(strip);delete json.textures;delete json.images;
 const j=Buffer.from(JSON.stringify(json)),len=Math.ceil(j.length/4)*4,out=Buffer.alloc(28+len+bin.length,32);
 raw.copy(out,0,0,12);out.writeUInt32LE(out.length,8);out.writeUInt32LE(len,12);out.writeUInt32LE(0x4e4f534a,16);j.copy(out,20);out.writeUInt32LE(bin.length,20+len);out.writeUInt32LE(0x004e4942,24+len);bin.copy(out,28+len);
 globalThis.self??=globalThis;globalThis.ProgressEvent??=class ProgressEvent{constructor(type,args){Object.assign(this,{type},args)}};
 const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 return (await new GLTFLoader().parseAsync(out.buffer.slice(out.byteOffset,out.byteOffset+out.length),'')).scene;
}
test('published V9 stair route reaches all 3 floors and descends at its saved placement',async()=>{
 const scene=await loadActualStudio();
 const f={position:[-23,0,20],scale:1.1,rotationY:Math.PI/2};
 const rootGroup=new THREE.Group();rootGroup.position.fromArray(f.position);rootGroup.scale.setScalar(f.scale);rootGroup.rotation.y=f.rotationY;rootGroup.add(scene);
 addStudioUpperApproach(scene);assert.equal(addStudioUpperApproach(scene),undefined);
 assert.ok(scene.getObjectByName('Slab_1'));assert.ok(scene.getObjectByName('Slab_2'));assert.ok(scene.getObjectByName('Step_0_15'));assert.ok(scene.getObjectByName('Step_1_15'));
 rootGroup.updateMatrixWorld(true);
 const walker=studioV9Walker(f,()=>rootGroup);let p=fromInteriorLocal([0,1.72,3.8],f);
 const go=(x,z,y)=>{p=walker.move(p,fromInteriorLocal([x,0,z],f));const l=toInteriorLocal(p,f);assert.ok(Math.abs(l[0]-x)<.12&&Math.abs(l[2]-z)<.12,`Could not reach ${x},${z}, got ${l}`);if(y!==undefined)assert.ok(Math.abs(l[1]-1.7-y)<.04,`Expected floor ${y}, got ${l[1]-1.7}`);};
 go(6.3,-2.6,.02);go(8.4,-2.6,.02);go(8.4,4.7,4.2);go(6.3,4.7,4.2);go(6.3,-2.6,4.2);go(8.4,-2.6,4.2);go(8.4,4.7,8.4);go(5.8,4.7,8.4);go(8.4,4.7,8.4);go(8.4,-2.6,4.2);go(6.3,-2.6,4.2);go(6.3,4.7,4.2);go(8.4,4.7,4.2);go(8.4,-2.6,.02);go(0,3.8,.02);
 // No travel through the external shell or into unsupported space.
 p=walker.move(p,fromInteriorLocal([30,0,3.8],f));assert.ok(toInteriorLocal(p,f)[0]<=9.51);
});
test('missing model never moves a visitor',()=>{const f={position:[0,0,0],scale:1,rotationY:0},p=[0,1.72,0];assert.deepEqual(studioV9Walker(f,()=>undefined).move(p,[8,1.72,0]),p)});
test('synth pitches follow MIDI frequencies',()=>{assert.equal(audio.midiFrequency(69),440);assert.equal(audio.midiFrequency(81),880);assert.equal(audio.midiFrequency(57),220)});
test('solo and mute rules do not leak muted tracks',()=>{assert.equal(audio.audibleTrack({muted:true,solo:true},true),false);assert.equal(audio.audibleTrack({muted:false,solo:false},true),false);assert.equal(audio.audibleTrack({muted:false,solo:true},true),true);assert.equal(audio.audibleTrack({muted:false,solo:false},false),true)});
test('mix duration includes clip placement',()=>{assert.equal(audio.studioDuration([{offset:2,buffer:{duration:3}},{offset:5,buffer:{duration:2}}]),7)});
test('WAV output is valid interleaved 16-bit PCM and clamps peaks',()=>{const bytes=audio.studioWav({sampleRate:44100,length:2,numberOfChannels:2,getChannelData:c=>c?[1.2,-1.2]:[0,.5]});const v=new DataView(bytes);assert.equal(Buffer.from(bytes).subarray(0,4).toString(),'RIFF');assert.equal(v.getUint32(4,true),44);assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(40,true),8);assert.equal(v.getInt16(44,true),0);assert.equal(v.getInt16(46,true),32767);assert.equal(v.getInt16(48,true),16383);assert.equal(v.getInt16(50,true),-32768)});
test('reserved recording sessions block climbing; authorized visitors can ascend and revocation permits descent',async()=>{
 const scene=await loadActualStudio(),f={position:[-23,0,20],scale:1.1,rotationY:Math.PI/2};
 const root=new THREE.Group();root.position.fromArray(f.position);root.scale.setScalar(f.scale);root.rotation.y=f.rotationY;root.add(scene);addStudioUpperApproach(scene);root.updateMatrixWorld(true);
 let authorized=false;const walker=studioV9Walker(f,()=>root,()=>authorized);
 let p=fromInteriorLocal([0,1.72,3.8],f);const go=(x,z)=>{p=walker.move(p,fromInteriorLocal([x,0,z],f));return toInteriorLocal(p,f)[1]-1.7};
 go(6.3,-2.6);go(8.4,-2.6);assert.ok(go(8.4,4.7)<.31);authorized=true;assert.ok(Math.abs(go(8.4,4.7)-4.2)<.04);authorized=false;assert.ok(go(8.4,-2.6)<.31);
});
test('refined recording interior keeps the corridor clear, booth doorway usable, and third floor approachable',async()=>{
 const scene=await loadActualStudio(),f={position:[-23,0,20],scale:1.1,rotationY:Math.PI/2},rootGroup=new THREE.Group();
 rootGroup.position.fromArray(f.position);rootGroup.scale.setScalar(f.scale);rootGroup.rotation.y=f.rotationY;rootGroup.add(scene);
 const {prepareStudioInterior}=load('studio-v9-navigation');
 const restore=prepareStudioInterior(scene);addStudioUpperApproach(scene);rootGroup.updateMatrixWorld(true);
 assert.equal(scene.getObjectByName('Floor2_VocalBooth__glass').visible,false);
 const walker=studioV9Walker(f,()=>rootGroup);let p=fromInteriorLocal([0,1.72,3.8],f);
 const go=(x,z,y)=>{p=walker.move(p,fromInteriorLocal([x,0,z],f));const l=toInteriorLocal(p,f);assert.ok(Math.abs(l[0]-x)<.12&&Math.abs(l[2]-z)<.12,`route to ${x},${z}: ${l}`);assert.ok(Math.abs(l[1]-1.7-y)<.04)};
 go(6.3,-2.6,.02);go(8.4,-2.6,.02);go(8.4,4.7,4.2);go(6.3,4.7,4.2);
 go(2.25,5.8,4.2);go(6.3,4.7,4.2);go(6.3,-2.6,4.2);go(-3.25,-2.6,4.2);go(-3.25,-4.7,4.2);go(-4.35,-4.7,4.2);
 // The solid booth wall blocks attempted direct movement through the glazing.
 p=walker.move(p,fromInteriorLocal([-5,0,-2.6],f));assert.ok(toInteriorLocal(p,f)[2]<-3.4);
 go(-3.25,-4.7,4.2);go(-3.25,-2.6,4.2);go(6.3,-2.6,4.2);go(8.4,-2.6,4.2);
 go(8.4,4.7,8.4);go(5.8,4.7,8.4);
 restore();assert.equal(scene.getObjectByName('Floor2_VocalBooth__glass').visible,true);
});
test('physical studio fixtures wire to the gated DAW and keyboard percussion input',()=>{
 const experience=fs.readFileSync(path.join(root,'src/components/green-terrain/StudioV9Experience.tsx'),'utf8');
 const fixtures=fs.readFileSync(path.join(root,'src/components/green-terrain/StudioInteriorFixtures.tsx'),'utf8');
 const workbench=fs.readFileSync(path.join(root,'src/components/green-terrain/StudioWorkbench.tsx'),'utf8');
 assert.match(experience,/RecordingFixtures onActivate=\{value=>void enter\(value\)\}/);
 assert.match(experience,/!studioCanUse\(access\)\|\|!studioCanUse\(current.current\)/);
 assert.match(fixtures,/onActivate\('console'\)/);assert.match(fixtures,/onActivate\('keys'\)/);assert.match(fixtures,/onActivate\('booth'\)/);assert.doesNotMatch(fixtures,/<(?:pointLight|spotLight|directionalLight)/);
 assert.match(workbench,/DRUM_KEYS=\['Digit1','Digit2','Digit3'\]/);assert.match(workbench,/ClipWaveform buffer=\{track.buffer\}/);
});
