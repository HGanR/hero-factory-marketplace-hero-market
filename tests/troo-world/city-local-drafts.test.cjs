const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const fs=require('node:fs');
function load(path, deps={}) {
  const code=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>deps[k]??require(k));return m.exports;
}
const c=load('src/lib/troo-world/city-catalog.ts');
const {readLocalCatalog,saveLocalCommand,importLocalCatalog,CITY_LOCAL_KEY}=load('src/lib/troo-world/city-local-drafts.ts',{'./city-catalog':c});
const {cityBrowserDraftMode}=load('src/lib/troo-world/city-preview-mode.ts');
const keys=new Set(['approved-building']);
const id='c-'+'a'.repeat(32);
const db=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}};
const create=(s,rev=0)=>saveLocalCommand(s,keys,rev,{action:'create',name:'TROO City V2'},()=>id);
const layout={...c.emptyLayout(),placements:[{id:'p-'+'a'.repeat(32),assetKey:'approved-building',x:0,z:0,yaw:0,scale:1}]};
test('exact preview branch only',()=>{assert.equal(cityBrowserDraftMode({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/troo-city-v2-world-foundation-20261230'}),true);assert.equal(cityBrowserDraftMode({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'feat/troo-city-v2-world-foundation-20261230'}),false);assert.equal(cityBrowserDraftMode({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'another'}),false);});
test('browser catalog starts empty with original active',()=>assert.deepEqual(readLocalCatalog(db(),keys),c.emptyCatalog()));
test('create and save survive fresh reads',()=>{const s=db(),a=create(s); const b=saveLocalCommand(s,keys,a.revision,{action:'save',id,layout},()=>id);assert.deepEqual(readLocalCatalog(s,keys),b);assert.equal(b.activeId,c.ORIGINAL_CITY);assert.equal(b.cities[0].published,null)});
test('publishing and activation never mutate storage',()=>{const s=db();create(s);const before=s.getItem(CITY_LOCAL_KEY);for(const command of [{action:'publish',id},{action:'activate',id},{action:'activate',id:c.ORIGINAL_CITY}])assert.throws(()=>saveLocalCommand(s,keys,1,command,()=>id));assert.equal(s.getItem(CITY_LOCAL_KEY),before)});
test('stale editors cannot save',()=>{const s=db();create(s);assert.throws(()=>saveLocalCommand(s,keys,0,{action:'save',id,layout},()=>id),c.CityConflict)});
test('invalid stored data is preserved, never overwritten',()=>{const s=db();s.setItem(CITY_LOCAL_KEY,'{broken');assert.throws(()=>create(s));assert.equal(s.getItem(CITY_LOCAL_KEY),'{broken')});
test('published state is rejected if injected in browser storage',()=>{const s=db();let a=create(s);a=c.applyCityCommand(a,1,{action:'save',id,layout},keys,{newId:()=>id,previewActivation:true});a=c.applyCityCommand(a,2,{action:'publish',id},keys,{newId:()=>id,previewActivation:true});s.setItem(CITY_LOCAL_KEY,JSON.stringify(a));assert.throws(()=>readLocalCatalog(s,keys),/cannot include published/);});
test('storage failure cannot report a save',()=>{const s={getItem:()=>null,setItem:()=>{throw new Error('quota')}};assert.throws(()=>create(s),/quota/)});
test('unconfirmed writes cannot report a save',()=>assert.throws(()=>create({getItem:()=>null,setItem:()=>{}}),/could not be confirmed/));
test('unapproved assets cannot save',()=>{const s=db();create(s);assert.throws(()=>saveLocalCommand(s,keys,1,{action:'save',id,layout:{...layout,placements:[{...layout.placements[0],assetKey:'arbitrary'}]}},()=>id))});

test('backup import restores a new browser and cannot replace drafts',()=>{const a=db(),b=db();create(a);const raw=a.getItem(CITY_LOCAL_KEY);assert.deepEqual(importLocalCatalog(b,keys,raw),readLocalCatalog(a,keys));assert.throws(()=>importLocalCatalog(b,keys,raw),/empty browser catalog/);assert.equal(b.getItem(CITY_LOCAL_KEY),raw)});
test('malformed backup import does not write',()=>{const s=db();assert.throws(()=>importLocalCatalog(s,keys,'{}'));assert.equal(s.getItem(CITY_LOCAL_KEY),null)});

test('airport review is allowlisted only for the exact isolated preview branch',()=>{const ref='fix/troo-verse-airport-interaction-20261230';assert.ok(cityBrowserDraftMode({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:ref}));assert.ok(!cityBrowserDraftMode({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:ref}));assert.ok(!cityBrowserDraftMode({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:ref+'-other'}));});

test('architectural lighting review is exact-preview only',()=>{const ref='fix/troo-verse-architectural-lighting-20261230';assert.ok(cityBrowserDraftMode({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:ref}));assert.ok(!cityBrowserDraftMode({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:ref}));assert.ok(!cityBrowserDraftMode({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:ref+'-other'}));});
