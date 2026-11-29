import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const source=readFileSync(new URL('../src/lib/nft-studio/forge-source.ts',import.meta.url),'utf8');
const html=JSON.parse(source.split('export const forgeSource = ')[1].trim().replace(/;$/,''));
const script=html.slice(html.indexOf('<script>',html.indexOf('<body'))+8,html.lastIndexOf('</script>'));
test('editor JavaScript parses',()=>new vm.Script(script));
test('GIF encoder emits GIF89a with two frames and loop extension',()=>{
const start=script.indexOf('function quant('),end=script.indexOf("$('gif').onclick=",start);
const ctx=vm.createContext({});
vm.runInContext(script.slice(start,end),ctx);
const bytes=Buffer.from(vm.runInContext('encGif([new Uint8Array(16),new Uint8Array(16).fill(255)],4,4,5)',ctx));
assert.equal(bytes.subarray(0,6).toString(),'GIF89a');
assert.equal(bytes.readUInt16LE(6),4);assert.equal(bytes.readUInt16LE(8),4);
assert.ok(bytes.includes(Buffer.from('NETSCAPE2.0')));
let p=13+768,frames=0;
while(p<bytes.length){const tag=bytes[p++];if(tag===0x3b)break;
if(tag===0x21){p++;while(bytes[p])p+=1+bytes[p];p++;}
else if(tag===0x2c){frames++;p+=9;p++;while(bytes[p])p+=1+bytes[p];p++;}
else assert.fail('Unexpected GIF block '+tag);}
assert.equal(frames,2);assert.equal(bytes.at(-1),0x3b);
});
test('export controls are present',()=>{for(const id of ['png','jpeg','gif','mp4','htmlExport','projectSave','projectLoad','zip','bundle'])assert.ok(html.includes('id="'+id+'"'),id);});
