'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'../..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const transpile=(source)=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
function load(p,deps={}){
 const out=transpile(read(p));assert.equal(out.diagnostics.length,0);
 const m={exports:{}};new Function('module','exports','require',out.outputText)(m,m.exports,p=>Object.hasOwn(deps,p)?deps[p]:require(p));return m.exports;
}
const G=load('src/lib/troo-world/graphics-safety.ts');
const firefox='Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0';
const chrome='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/136.0.0.0 Safari/537.36';
const decide=(userAgent=chrome,search='',interrupted=false,platform='Win32')=>G.chooseTownGraphics({userAgent,search,interrupted,platform});
test('affected Mac Firefox cannot bypass the pre-WebGL gate even via a low/high graphics parameter',()=>{for(const search of ['', '?graphics=low','?graphics=standard','?graphics=safe','?destination=recording-studio'])assert.deepEqual(decide(firefox,search,false,'MacIntel'),{mode:'safe',reason:'affected-browser'})});
test('Mac platform corroborates browser detection when the UA obscures OS',()=>assert.equal(decide('Mozilla/5.0 Firefox/162.0','',false,'MacIntel').mode,'safe'));
test('supported browser retains normal 3D appearance by default',()=>assert.deepEqual(decide(),{mode:'standard',reason:'default'}));
test('non-Mac Firefox remains eligible for the normal viewer',()=>assert.equal(decide('Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0','',false,'Linux x86_64').mode,'standard'));
test('manual compatibility and lower-graphics modes are explicit',()=>{assert.equal(decide(chrome,'?graphics=safe').mode,'safe');assert.equal(decide(chrome,'?graphics=low').mode,'low')});
test('an unfinished 3D startup cannot be automatically retried in any quality mode',()=>{for(const search of ['', '?graphics=low','?graphics=standard'])assert.deepEqual(decide(chrome,search,true),{mode:'safe',reason:'interrupted'})});
test('browser storage marker survives unfinished startup and a different tab cannot clear it',()=>{const map=new Map(),s={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};assert.equal(G.readTownGraphicsMarker(s),false);G.markTownGraphicsStartup(s,'tab1');assert.equal(G.readTownGraphicsMarker(s),true);G.markTownGraphicsStartup(s,'tab2');G.clearTownGraphicsStartup(s,'tab1');assert.equal(G.readTownGraphicsMarker(s),true);G.clearTownGraphicsStartup(s,'tab2');assert.equal(G.readTownGraphicsMarker(s),false)});
test('restricted or disabled browser storage cannot prevent page entry',()=>{const s={getItem:()=>{throw Error()},setItem:()=>{throw Error()},removeItem:()=>{throw Error()}};for(const candidate of [s,undefined]){assert.equal(G.readTownGraphicsMarker(candidate),false);assert.doesNotThrow(()=>G.markTownGraphicsStartup(candidate,'test'));assert.doesNotThrow(()=>G.clearTownGraphicsStartup(candidate,'test'))}});
test('public viewer is gated before layout transport, animated portal, or 3D viewer mount; editor startup is independent',()=>{const p=read('src/app/troo-town/page.tsx');assert.match(p,/if\(selected\.mode==='safe'\)return;[\s\S]*?startTownLayoutRequest\(controller\.signal\)/);assert.match(p,/if\(!decision\)return <main/);assert.match(p,/if\(failed\|\|decision\.mode==='safe'\)return <TownCompatibilityView/);assert.match(p,/markTownGraphicsStartup\(browserStorage\(\),token\.current\);\s*setInitialRequest/);assert.match(p,/GraphicsBoundary onFailure=\{failure\}/);assert.match(p,/onGraphicsReady=\{ready\} onGraphicsFailure=\{failure\}/)});
test('lower graphics bypasses the complete reflection and bloom pipeline, MSAA and shadow rendering',()=>{const s=read('src/components/green-terrain/GreenTerrainExperience.tsx');assert.match(s,/const lowGraphics=readOnly&&graphicsProfile==='low'/);assert.match(s,/shadows=\{!lowGraphics\}/);assert.match(s,/antialias: !lowGraphics/);assert.match(s,/failIfMajorPerformanceCaveat: lowGraphics/);assert.match(s,/dpr=\{lowGraphics\?1:\[1, 1\.5\]\}/);assert.match(s,/\{!lowGraphics&&<TownRenderQuality/);assert.match(s,/canvas\.addEventListener\('webglcontextlost',lost\)/);assert.match(s,/canvas\.removeEventListener\('webglcontextlost',lost\)/);assert.match(s,/if\(readOnly&&portalComplete\)onGraphicsReady\?\.\(\)/)});
test('compatibility view renders working studio entry buttons without WebGL or the animated portal',()=>{const React=require('react'),render=require('react-dom/server').renderToStaticMarkup;
 const view=load('src/components/green-terrain/TownCompatibilityView.tsx',{'./StudioReservations':{__esModule:true,default:()=>null,useStudioAvailability:()=>({})}}).default;
 const markup=render(React.createElement(view,{reason:'affected-browser'}));assert.match(markup,/This browser is on a Mac graphics compatibility path/);assert.match(markup,/Reserve a session/);assert.match(markup,/Book NFT consultation/);assert.doesNotMatch(markup,/<canvas|Enter 3D|lower-graphics 3D/);
 const source=read('src/components/green-terrain/TownCompatibilityView.tsx');assert.doesNotMatch(source,/from ['"](?:three|@react-three|.*TrooPortal|.*GreenTerrainExperience)/);assert.match(source,/<StudioReservations studio=\{studio\}/);
});
test('actual page effect takes the safe branch on affected Firefox without starting transport or loading the dynamic viewer',()=>{
 const source=transpile(read('src/app/troo-town/page.tsx'));assert.equal(source.diagnostics.length,0);
 const React=require('react'),values=[],effects=[];let cursor=0,loads=0,transport=0;
 const storage={getItem:()=>null,setItem:()=>assert.fail('safe path must not mark startup'),removeItem:()=>assert.fail('safe path must not modify storage')};
 const component=()=>null,Portal=()=>null;const mockedReact={...React,useState(initial){const i=cursor++;if(!(i in values))values[i]=initial;return [values[i],v=>values[i]=v]},useRef(initial){const i=cursor++;if(!(i in values))values[i]={current:initial};return values[i]},useEffect(fn){effects.push(fn)},useCallback(fn){return fn}};
 const mocked={'next/dynamic':{default:()=>{return function DynamicViewer(){loads++;return null}}},react:mockedReact,'@/components/green-terrain/town-layout-request':{startTownLayoutRequest(){transport++;return Promise.resolve({})}},'@/lib/troo-world/graphics-safety':G,'@/components/green-terrain/TownCompatibilityView':{default:component},'@/components/green-terrain/TrooPortal':{default:Portal}};
 const m={exports:{}};new Function('module','exports','require','window','navigator',source.outputText)(m,m.exports,p=>mocked[p]??require(p),{localStorage:storage,location:{search:'?graphics=low'}},{userAgent:firefox,platform:'MacIntel'});
 const first=m.exports.default();assert.equal(first.type,'main');effects.shift()();cursor=0;
 const second=m.exports.default();assert.equal(second.type,component);assert.equal(second.props.reason,'affected-browser');assert.equal(second.props.onReset,undefined);assert.equal(transport,0);assert.equal(loads,0);
});
test('manual reset clears only the local startup marker; it never starts the renderer',()=>{
 const data=new Map([[G.TOWN_GRAPHICS_MARKER,'unfinished'],['town-layout','untouched']]);G.resetTownGraphicsWarning({removeItem:key=>data.delete(key)});assert.equal(data.has(G.TOWN_GRAPHICS_MARKER),false);assert.equal(data.get('town-layout'),'untouched');
});
