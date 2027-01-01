'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');

const root=path.resolve(__dirname,'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function loadTS(source){
  const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
  assert.equal(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const module={exports:{}};
  new Function('module','exports','require',out.outputText)(module,module.exports,require);
  return module.exports;
}
const {terrainHeight}=loadTS(read('src/lib/troo-world/terrain-height.ts'));
// Reference copied from the published production checkpoint, before the flat-zone fast path.
const {reference}=loadTS(`
function fade(t: number) { return t * t * t * (t * (t * 6 - 15) + 10); }
function lerpN(a: number, b: number, t: number) { return a + t * (b - a); }
function grad(h: number, x: number, y: number) { const u = (h & 2) ? -x : x, v = (h & 1) ? -y : y; return u + v; }
const _p = new Uint8Array(512);
(() => {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let seed = 42;
  for (let i = 255; i > 0; i--) { seed = (seed * 1664525 + 1013904223) & 0xffffffff; const j = Math.abs(seed) % (i + 1); [s[i], s[j]] = [s[j], s[i]]; }
  for (let i = 0; i < 512; i++) _p[i] = s[i & 255];
})();
function noise2(x: number, y: number) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
  const xf = x - Math.floor(x), yf = y - Math.floor(y);
  const u = fade(xf), v = fade(yf);
  return lerpN(lerpN(grad(_p[_p[X]+Y],xf,yf),grad(_p[_p[X+1]+Y],xf-1,yf),u),lerpN(grad(_p[_p[X]+Y+1],xf,yf-1),grad(_p[_p[X+1]+Y+1],xf-1,yf-1),u),v);
}
function fbm(x: number, y: number, o = 5) { let v=0,a=0.5,f=1,m=0; for(let i=0;i<o;i++){v+=noise2(x*f,y*f)*a;m+=a;a*=0.5;f*=2;} return v/m; }
const FLAT_RADIUS = 120;
// Center City (0,0) + 4 plains further out so they feel like distinct areas (not edge of center)
const PLAIN_CENTERS: [number, number][] = [[0, 0], [0, -95], [0, 95], [95, 0], [-95, 0]];

function terrainHeight(x: number, z: number, stadiumDepress?: { pos: [number,number,number]; radius: number; depth: number }) {
  const nx = x / 200 + 0.5, nz = z / 200 + 0.5;
  let h = fbm(nx * 3, nz * 3) * 8 + fbm(nx * 7, nz * 7) * 2;
  let minD = Infinity;
  for (const [cx, cz] of PLAIN_CENTERS) {
    const d = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2);
    minD = Math.min(minD, d);
  }
  if (minD < FLAT_RADIUS) h = 0;
  else {
    const t = Math.min(1, (minD - FLAT_RADIUS) / 30);
    h *= t * t * (3 - 2 * t);
  }
  // Depression near stadium so terrain doesn't overlay it
  if (stadiumDepress) {
    const dx = x - stadiumDepress.pos[0], dz = z - stadiumDepress.pos[2];
    const dist = Math.sqrt(dx*dx + dz*dz);
    if (dist < stadiumDepress.radius) {
      const fade = Math.min(1, dist / stadiumDepress.radius);
      const depress = stadiumDepress.depth * (1 - fade * fade);
      h = Math.max(-1, h - depress);
    }
  }
  return h;
}
export const reference=terrainHeight;`);
test('all 66,049 vertices retain exact original terrain heights',()=>{
  for(let ix=0;ix<=256;ix++)for(let iz=0;iz<=256;iz++){
    const x=ix*400/256-200,z=iz*400/256-200;
    assert.equal(terrainHeight(x,z),reference(x,z));
  }
});
test('stadium depression and terrain remain identical at all vertices',()=>{
  for(const pos of [[0,0,60],[-55,0,30],[135,0,80]]){
    const depression={pos,radius:45,depth:3};
    for(let ix=0;ix<=256;ix++)for(let iz=0;iz<=256;iz++){
      const x=ix*400/256-200,z=iz*400/256-200;
      assert.equal(terrainHeight(x,z,depression),reference(x,z,depression));
    }
  }
});
test('flat-zone boundary, slope, and stadium edge preserve exact values',()=>{
  const depression={pos:[0,0,60],radius:45,depth:3};
  for(const [x,z] of [[215,0],[214.999999,0],[215.000001,0],[0,105],[0,104.999999],[240,87],[0,60],[0,0]]){
    assert.equal(terrainHeight(x,z,depression),reference(x,z,depression));
  }
});
const {fetchTownLayout,startTownLayoutRequest}=loadTS(read('src/components/green-terrain/town-layout-request.ts'));
test('initial transport starts immediately, uses fresh GET, and can be shared without a second fetch',async t=>{
  const controller=new AbortController();
  let calls=0,complete;
  const deferred=new Promise(resolve=>{complete=resolve});
  t.mock.method(globalThis,'fetch',(url,options)=>{
    calls++;
    assert.equal(url,'/api/troo-world/green-terrain-layout');
    assert.equal(options.cache,'no-store');
    assert.equal(options.signal,controller.signal);
    assert.equal(options.method,undefined);
    return deferred;
  });
  const request=startTownLayoutRequest(controller.signal);
  assert.equal(calls,1);
  const payload={ok:true,revision:49,layout:{version:1}};
  complete({ok:true,json:async()=>payload});
  assert.deepEqual(await request,{responseOk:true,data:payload});
  assert.deepEqual(await request,{responseOk:true,data:payload});
  assert.equal(calls,1);
});
test('refresh creates a fresh request and preserves response status',async t=>{
  const responses=[{ok:true,revision:49},{ok:false,error:'unavailable'}];
  let calls=0;
  t.mock.method(globalThis,'fetch',async (_url,{cache})=>{
    assert.equal(cache,'no-store');
    const entry=responses[calls++];
    return {ok:entry.ok,json:async()=>entry};
  });
  const signal=new AbortController().signal;
  assert.equal((await startTownLayoutRequest(signal)).data.revision,49);
  assert.deepEqual(await fetchTownLayout(signal),{responseOk:false,data:responses[1]});
  assert.equal(calls,2);
});
test('preloaded request preserves network rejection for the later viewer',async t=>{
  const failure=new Error('network failed');
  t.mock.method(globalThis,'fetch',()=>Promise.reject(failure));
  const result=startTownLayoutRequest(new AbortController().signal);
  await new Promise(resolve=>setImmediate(resolve));
  await assert.rejects(result,error=>error===failure);
});
test('route-level cancellation is propagated to the network',async t=>{
  const controller=new AbortController();
  t.mock.method(globalThis,'fetch',(_url,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));
  const request=startTownLayoutRequest(controller.signal);
  controller.abort();
  await assert.rejects(request,{name:'AbortError'});
});
test('public page passes one initial request; retries and editor reads use fresh transport',()=>{
  const route=read('src/app/troo-town/page.tsx');
  const page=read('src/components/city-v2/LegacyTownEntry.tsx');
  const hook=read('src/components/green-terrain/useSavedTownLayout.ts');
  assert.match(route,/import LegacyTownEntry from ['"]@\/components\/city-v2\/LegacyTownEntry['"]/);
  assert.match(route,/if \(process\.env\.VERCEL_ENV !== 'preview' \|\| cityBrowserDraftMode\(\)\) return <LegacyTownEntry\/>/);
  assert.match(page,/<GreenTerrainExperience readOnly initialLayoutRequest=\{initialRequest\}/);
  assert.match(page,/startTownLayoutRequest\(controller\.signal\)/);
  assert.match(page,/initialLayoutRequest=\{initialRequest\}/);
  assert.match(page,/return\(\)=>controller\.abort\(\)/);
  assert.match(hook,/readOnly&&reload===0&&initialRequest\s*\?initialRequest:fetchTownLayout\(controller\.signal\)/);
  assert.match(hook,/validateLayout\(data\.layout\)/);
  assert.match(hook,/window\.addEventListener\('focus',refresh\)/);
});
test('portal readiness and stadium admission interlock remain intact',()=>{
  const scene=read('src/components/green-terrain/GreenTerrainExperience.tsx');
  assert.match(scene,/if\(portalArrival!=="resolved"\)return;/);
  assert.match(scene,/if\(portalAssets\.active\)return;/);
  assert.match(scene,/portalAssets\.loaded<portalAssets\.total\)return;/);
  assert.match(scene,/fetch\('\/api\/troo-world\/green-terrain-layout',\{cache:'no-store'\}\)/);
  assert.match(scene,/admissionEvent\(data\.layout\?\.stadium\)/);
});
