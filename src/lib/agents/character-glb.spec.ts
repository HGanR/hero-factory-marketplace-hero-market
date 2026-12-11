import {test} from "node:test";
import assert from "node:assert/strict";
import {inspectCharacterGlb,MAX_CHARACTER_BYTES} from "./character-glb";
function fixture(doc:object):ArrayBuffer {
 const json=Buffer.from(JSON.stringify(doc));const n=Math.ceil(json.length/4)*4;
 const bytes=new ArrayBuffer(20+n);const v=new DataView(bytes);
 v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,bytes.byteLength,true);v.setUint32(12,n,true);v.setUint32(16,0x4e4f534a,true);
 const payload=new Uint8Array(bytes,20);payload.fill(32);payload.set(json);return bytes;
}
const base={asset:{version:"2.0"},meshes:[{}]};
test("extracts character metadata",()=>assert.deepEqual(inspectCharacterGlb(fixture({...base,skins:[{}],animations:[{name:"Idle"},{}]})),{meshCount:1,skinCount:1,animationNames:["Idle","Animation 2"]}));
test("rejects external textures",()=>assert.throws(()=>inspectCharacterGlb(fixture({...base,images:[{uri:"https://example.com/texture.png"}]}))));
test("rejects external buffers",()=>assert.throws(()=>inspectCharacterGlb(fixture({...base,buffers:[{uri:"mesh.bin"}]}))));
test("rejects missing meshes",()=>assert.throws(()=>inspectCharacterGlb(fixture({asset:{version:"2.0"}}))));
test("rejects incorrect header",()=>{const b=fixture(base);new DataView(b).setUint32(0,0,true);assert.throws(()=>inspectCharacterGlb(b));});
test("rejects truncated data",()=>assert.throws(()=>inspectCharacterGlb(fixture(base).slice(0,-1))));
test("rejects oversized files",()=>assert.throws(()=>inspectCharacterGlb(new ArrayBuffer(MAX_CHARACTER_BYTES+1))));
