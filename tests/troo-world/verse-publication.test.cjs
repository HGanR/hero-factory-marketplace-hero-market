const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),path=require('node:path');
const base='src/lib/troo-world/';
const cache=new Map();
function load(file,deps={}){const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};new Function('module','exports','require',source)(m,m.exports,k=>deps[k]??(k.startsWith('.')?cached(path.join(path.dirname(file),k+'.ts')):require(k)));return m.exports;}
function cached(file){if(!cache.has(file))cache.set(file,load(file));return cache.get(file);}
const publication=cached(base+'verse-publication.ts'),layouts=cached(base+'verse-layout.ts'),mode=cached(base+'city-preview-mode.ts');
test('standalone production URL independent of preview flag; unrelated previews remain closed',()=>{
 assert.ok(mode.verseWorldAvailable({VERCEL_ENV:'production'}));assert.ok(mode.verseWorldAvailable({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'fix/troo-verse-architectural-lighting-20261230'}));assert.ok(!mode.verseWorldAvailable({VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'unknown'}));
});
test('publish preserves exact moves, street names, core building names, and refuses stale/malformed saves',()=>{
 const initial=publication.defaultVersePublication(),draft={...initial,layout:layouts.updateStreetName(layouts.updatePlacement(initial.layout,'smart-trust',{x:157,z:65,rotation:90}),'z:0','Published Meridian'),names:{...initial.names,'troo-exchange':'Published Exchange'}};
 const next=publication.nextVersePublication(draft,0,0);assert.equal(next.layout.revision,1);assert.equal(layouts.findPlacement(next.layout,'smart-trust').x,157);assert.equal(next.layout.streetNames['z:0'],'Published Meridian');assert.equal(next.names['troo-exchange'],'Published Exchange');
 assert.throws(()=>publication.nextVersePublication(draft,0,1),publication.VersePublicationConflict);assert.throws(()=>publication.nextVersePublication({...draft,layout:{...draft.layout,revision:2}},0,0),publication.VersePublicationConflict);assert.throws(()=>publication.validateVersePublication({...draft,names:{bad:'bad'}}));
});
test('server snapshot adapter uses independent bucket, commits one revision, and a fresh reader sees it',async()=>{
 const rows=new Map(),col=()=>({primaryKey(){return this},notNull(){return this},$type(){return this},defaultNow(){return this},onUpdateNow(){return this}});
 let key;
 const db={select:()=>({from:()=>({where:k=>({limit:()=>{key=k;const list=rows.has(k)?[structuredClone(rows.get(k))]:[];list.for=async()=>list;return list;}})})}),transaction:async fn=>fn(db),insert:()=>({values:async row=>{assert.ok(!rows.has(row.worldId));rows.set(row.worldId,structuredClone(row));}}),update:()=>({set:row=>({where:async k=>{rows.set(k,structuredClone({...rows.get(k),...row}));}})})};
 const store=load(base+'verse-publication-store.ts',{'drizzle-orm':{eq:(_c,k)=>k},'drizzle-orm/mysql-core':{mysqlTable:(_n,c)=>c,varchar:col,int:col,json:col,timestamp:col},'@/lib/db':{getDb:async()=>db,withDbTimeout:p=>p}});
 const oldEnv=process.env.VERCEL_ENV,oldRef=process.env.VERCEL_GIT_COMMIT_REF;
 try{process.env.VERCEL_ENV='preview';process.env.VERCEL_GIT_COMMIT_REF='fix/troo-verse-architectural-lighting-20261230';const preview=store.versePublicationBucket();assert.match(preview,/^verse-preview-/);assert.equal(store.versePublicationBucket({VERCEL_ENV:'production'}),'troo-verse');
  const original=await store.loadVersePublication();assert.equal(rows.size,0);const draft={...original,layout:layouts.updateStreetName(original.layout,'z:0','Shared Street')};await store.saveVersePublication(draft,0);
  assert.equal((await store.loadVersePublication()).layout.streetNames['z:0'],'Shared Street');assert.equal(rows.size,1);assert.equal(key,preview);await assert.rejects(store.saveVersePublication(draft,0),publication.VersePublicationConflict);
  process.env.VERCEL_ENV='production';assert.equal((await store.loadVersePublication()).layout.revision,0);assert.equal(rows.size,1);
 }finally{if(oldEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=oldEnv;if(oldRef===undefined)delete process.env.VERCEL_GIT_COMMIT_REF;else process.env.VERCEL_GIT_COMMIT_REF=oldRef;}
});
test('admin-only same-origin publication, public server snapshot replaces local overrides, original school URL preserved',()=>{
 const api=fs.readFileSync('src/app/api/admin/troo-world/verse-layout/route.ts','utf8'),page=fs.readFileSync('src/app/troo-verse/page.tsx','utf8'),editor=fs.readFileSync('src/components/green-terrain/VerseTerrainEditor.tsx','utf8'),town=fs.readFileSync('src/components/green-terrain/GreenTerrainExperience.tsx','utf8');
 assert.match(api,/if\(!actor.admin\)/);assert.match(api,/requireSameOrigin\(request\)/);assert.match(api,/no-store/);assert.match(page,/publishedLayout=\{publication.layout\}/);assert.match(editor,/method:'PUT'/);assert.doesNotMatch(editor,/saveVerseLayout\(localStorage/);
 const interactions=cached(base+'verse-interactions.ts');assert.ok(town.includes(interactions.SERVICE_ENTRANCES.veritas.href));assert.equal(interactions.SERVICE_ENTRANCES.veritas.href,'/veritas-3d/veritas-3d.html');
});
