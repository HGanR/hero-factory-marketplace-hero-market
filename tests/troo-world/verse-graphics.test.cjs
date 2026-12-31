const {test}=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),THREE=require('three');
function load(path,dependencies={}){const code=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>dependencies[k]??require(k));return m.exports;}
const api=load('src/lib/troo-world/verse-graphics.ts');
test('all four profiles have bounded render resolution, FPS and reflection/shadow allocations',()=>{
 for(const id of api.GRAPHICS_PROFILES){
  const b=api.GRAPHICS_BUDGETS[id],s=api.graphicsPreset(id);
  const d=api.graphicsDimensions(7680,4320,id);assert.ok(d.width<=b.width&&d.height<=b.height);assert.ok(b.fps<=30);assert.ok(b.shadowSize<=1024&&b.mirrorSize<=512);
  assert.deepEqual(api.normalizeGraphics(s),s);
 }
 assert.equal(api.graphicsPreset('mobile').bloom,0);assert.equal(api.graphicsPreset('mobile').normals,0);
 assert.ok(api.graphicsPreset('cinematic').bloom>api.graphicsPreset('balanced').bloom);
 assert.deepEqual(api.graphicsDimensions(390,820,'mobile'),{width:257,height:540});
});
test('invalid storage and expensive mobile effects fail safe, custom settings stay finite and scoped',()=>{
 const huge={profile:'mobile',bloom:100,contact:100,normals:100,roughness:-10,environment:Infinity,reflections:100,shadows:100,haze:100};
 assert.deepEqual(api.normalizeGraphics(huge),{...api.graphicsPreset('mobile'),roughness:60});
 assert.equal(api.readGraphics({getItem(){throw Error('storage denied')}},'mobile').profile,'mobile');
 assert.equal(api.readGraphics({getItem(){return '{bad json'}},'balanced').profile,'balanced');
 assert.equal(api.readGraphics({getItem(k){assert.equal(k,api.GRAPHICS_KEY);return JSON.stringify({profile:'high',roughness:111,bloom:999,reflections:999})}},'mobile').reflections,45);
 assert.equal(api.normalizeGraphics({profile:'unknown',roughness:NaN},'mobile').profile,'mobile');
});
test('derived tangent normals are bounded, preserve flat surfaces and resolve textured gradients',()=>{
 const flat=new Uint8Array(4*4*4).fill(127);const result=api.deriveNormalPixels(flat,4,4);
 for(let i=0;i<result.length;i+=4)assert.deepEqual([...result.slice(i,i+4)],[128,128,255,255]);
 const ramp=new Uint8Array(4*4*4);for(let i=0;i<16;i++)ramp.fill((i%4)*85,i*4,i*4+4);
 const normals=api.deriveNormalPixels(ramp,4,4);assert.ok(normals.some((v,i)=>i%4===0&&v!==128));assert.throws(()=>api.deriveNormalPixels(ramp,513,4));
});
async function engineModule(){
 const paths=['EffectComposer','RenderPass','ShaderPass','UnrealBloomPass','OutputPass'];
 const deps={'../../../lib/troo-world/verse-graphics':api};
 for(const name of paths){const path='three/examples/jsm/postprocessing/'+name+'.js';deps[path]=await import(path);}
 const reflector='three/examples/jsm/objects/Reflector.js';deps[reflector]=await import(reflector);
 return load('src/components/city-v2/district/verse-graphics-engine.ts',deps);
}
function fakeRenderer(hdr){
 let calls=0;
 return {capabilities:{isWebGL2:true},extensions:{has:()=>hdr},shadowMap:{enabled:false},getPixelRatio:()=>1,getSize:v=>v.set(800,450),getRenderTarget:()=>null,setRenderTarget(){},render(){calls++},getContext:()=>({isContextLost:()=>false}),count:()=>calls};
}
function sceneFixture(){
 const scene=new THREE.Scene(),sun=new THREE.DirectionalLight();sun.name='TROO sun';scene.add(sun);
 const roadMat=new THREE.MeshStandardMaterial({roughness:.65,envMapIntensity:1});const road=new THREE.Mesh(new THREE.PlaneGeometry(20,50).rotateX(-Math.PI/2).translate(0,.005,0),roadMat);road.name='Unified Meridian asphalt';scene.add(road);
 const camera=new THREE.PerspectiveCamera(64,1,.12,1000);camera.position.y=2;return {scene,sun,road,camera};
}
test('mobile renders directly without composer, honors material controls and releases resources',async()=>{
 const {createVerseGraphics}=await engineModule(),r=fakeRenderer(false),{scene,sun,road,camera}=sceneFixture();const notices=[];const baseline=road.material.roughness;
 const engine=createVerseGraphics(r,scene,camera,m=>notices.push(m)),s=api.normalizeGraphics({...api.graphicsPreset('mobile'),roughness:80});
 engine.configure(s,0);engine.render(s,0,{x:0,z:0},false);assert.equal(r.count(),1);assert.equal(r.shadowMap.enabled,false);assert.equal(scene.getObjectByName('TROO asphalt reflection layer'),undefined);assert.ok(road.material.roughness<baseline);assert.equal(notices.length,0);
 engine.dispose();assert.equal(road.material.roughness,baseline);assert.equal(sun.target.parent,null);
});
test('high quality allocates one bounded road reflector, then removes it on mobile and restores materials',async()=>{
 const {createVerseGraphics}=await engineModule(),r=fakeRenderer(true),{scene,road,camera}=sceneFixture(),e=createVerseGraphics(r,scene,camera,()=>{});
 const high=api.graphicsPreset('high');e.resize(1440,810);e.configure(high,.1);
 const mirror=scene.getObjectByName('TROO asphalt reflection layer');assert.ok(mirror);assert.equal(mirror.getRenderTarget().width,256);assert.equal(mirror.getRenderTarget().samples,0);assert.equal(mirror.geometry.getAttribute('position').count,road.geometry.getAttribute('position').count);
 let dispose=0;mirror.getRenderTarget().addEventListener('dispose',()=>dispose++);e.configure(api.graphicsPreset('mobile'),.1);assert.equal(dispose,1);assert.equal(scene.getObjectByName('TROO asphalt reflection layer'),undefined);e.dispose();
});
test('unsupported HDR and optional renderer failure fall back without changing memberships or city data',async()=>{
 const {createVerseGraphics}=await engineModule(),r=fakeRenderer(false),{scene,camera}=sceneFixture(),notices=[];const e=createVerseGraphics(r,scene,camera,m=>notices.push(m)),high=api.graphicsPreset('high');
 e.configure(high,0);e.render(high,0,{x:0,z:0},true);assert.equal(r.count(),1);assert.equal(notices.length,1);assert.equal(scene.getObjectByName('TROO asphalt reflection layer'),undefined);e.dispose();
 const source=fs.readFileSync('src/components/city-v2/district/DistrictWalkthrough.tsx','utf8');assert.match(source,/confirmOperation\(\)/);assert.match(source,/\/api\/troo-world\/vehicle-access/);assert.match(source,/engine\?\.dispose\(\)/);
});

test('an optional effects render failure discards the extra targets, then uses the direct renderer',async()=>{
 const {createVerseGraphics}=await engineModule(),r=fakeRenderer(true),{scene,camera}=sceneFixture(),notices=[];
 const e=createVerseGraphics(r,scene,camera,m=>notices.push(m)),high=api.graphicsPreset('high');e.configure(high,0);
 // The fake renderer intentionally lacks GPU-only composer methods. Allocation is real; rendering throws.
 e.render(high,0,{x:0,z:0},false);assert.equal(r.count(),1);assert.ok(notices.some(n=>/could not render/.test(n)));assert.equal(scene.getObjectByName('TROO asphalt reflection layer'),undefined);assert.equal(r.shadowMap.enabled,false);
 e.render(high,0,{x:0,z:0},false);assert.equal(r.count(),2);e.dispose();
});
