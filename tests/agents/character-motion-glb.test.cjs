const test=require('node:test'),assert=require('node:assert/strict');
const {registerHooks}=require('node:module');
const hook=registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&!/\.[a-z]+$/.test(s))return n(s+'.ts',c);throw e}}});
const {appendCharacterMotions,motionFromClip,motionsFromGlb}=require('../../src/lib/agents/character-motion-glb.ts');
const {inspectCharacterGlb}=require('../../src/lib/agents/character-glb.ts');
const {AnimationClip,VectorKeyframeTrack,QuaternionKeyframeTrack,InterpolateDiscrete}=require('three');
hook.deregister();
function makeGlb(){
 const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1]}],nodes:[{name:'Body',mesh:0,skin:0},{name:'Hips'}],skins:[{joints:[1]}],meshes:[{primitives:[{attributes:{POSITION:0,JOINTS_0:1,WEIGHTS_0:2}}]}],buffers:[{byteLength:108}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:24},{buffer:0,byteOffset:60,byteLength:48}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]},{bufferView:1,componentType:5123,count:3,type:'VEC4'},{bufferView:2,componentType:5126,count:3,type:'VEC4'}]};
 const json=Buffer.from(JSON.stringify(doc)),padding=(json.length+3)&~3,buf=Buffer.alloc(28+padding+108);
 buf.writeUInt32LE(0x46546c67,0);buf.writeUInt32LE(2,4);buf.writeUInt32LE(buf.length,8);buf.writeUInt32LE(padding,12);buf.writeUInt32LE(0x4e4f534a,16);buf.fill(32,20,20+padding);json.copy(buf,20);buf.writeUInt32LE(108,20+padding);buf.writeUInt32LE(0x004e4942,24+padding);
 const binary=28+padding;[0,0,0,1,0,0,0,1,0].forEach((n,i)=>buf.writeFloatLE(n,binary+i*4));for(let v=0;v<3;v++)buf.writeFloatLE(1,binary+60+v*16);
 return buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
}
function decode(bytes){const v=new DataView(bytes),len=v.getUint32(12,true);return {doc:JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,len))),bin:new Uint8Array(bytes,28+len)};}
function clip(name='Wave',bone='Hips'){return new AnimationClip(name,1,[new VectorKeyframeTrack(bone+'.position',[0,1],[0,0,0,1,0,0]),new QuaternionKeyframeTrack(bone+'.quaternion',[0,1],[0,0,0,1,0,0,1,0])]);}
test('append and reload keep original mesh, skin, binary data and prior animations',async()=>{
 const base=makeGlb(),first=appendCharacterMotions(base,[motionFromClip(clip())]);
 const next=appendCharacterMotions(first,[motionFromClip(clip('Walking'))]);
 const a=decode(base),b=decode(first),c=decode(next);
 assert.deepEqual(c.doc.meshes,a.doc.meshes);assert.deepEqual(c.doc.skins,a.doc.skins);assert.deepEqual(c.doc.nodes,a.doc.nodes);assert.deepEqual(c.bin.subarray(0,a.bin.length),a.bin);
 assert.deepEqual(c.doc.animations[0],b.doc.animations[0]);assert.deepEqual(inspectCharacterGlb(next).animationNames,['Wave','Walking']);
 const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
 const restored=await new GLTFLoader().parseAsync(next,'');
 assert.deepEqual(restored.animations.map(a=>a.name),['Wave','Walking']);assert.equal(restored.animations[1].tracks.length,2);
 assert.deepEqual(Array.from(restored.animations[1].tracks[0].values),[0,0,0,1,0,0]);
});
test('reject duplicates, non-joint tracks, and invalid key times',()=>{
 const base=makeGlb(),first=appendCharacterMotions(base,[motionFromClip(clip())]);
 assert.throws(()=>appendCharacterMotions(first,[motionFromClip(clip())]),/unique animation name/);
 assert.throws(()=>appendCharacterMotions(base,[motionFromClip(clip('Other','Body'))]),/bone/);
 assert.throws(()=>appendCharacterMotions(base,[motionFromClip(clip('Other','Unknown'))]),/bone/);
 const invalid=motionFromClip(clip());invalid.tracks[0].times[1]=0;
 assert.throws(()=>appendCharacterMotions(base,[invalid]),/track/);
});
test('step interpolation survives storage',()=>{
 const motion=motionFromClip(new AnimationClip('Pose',1,[new VectorKeyframeTrack('Hips.scale',[0,1],[1,1,1,2,2,2],InterpolateDiscrete)]));
 assert.equal(decode(appendCharacterMotions(makeGlb(),[motion])).doc.animations[0].samplers[0].interpolation,'STEP');
});

test('donor motions transfer without decoding or replacing the original character',()=>{
 const base=makeGlb(),donor=appendCharacterMotions(base,[motionFromClip(clip("Running"))]);
 const output=appendCharacterMotions(base,motionsFromGlb(donor));
 assert.deepEqual(decode(output).doc.animations,decode(donor).doc.animations);
 assert.deepEqual(decode(output).bin,decode(donor).bin);
});
