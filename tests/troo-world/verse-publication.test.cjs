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

test('member lots refer only to existing same-site property IDs and remain disabled until assigned',()=>{
 const d=layouts.defaultVerseLayout(),url='/api/world-assets/town-property/11111111-1111-4111-8111-111111111111';
 const members=layouts.memberCatalog({imports:[{glbUrl:url,elementKey:'member-'+url.split('/').at(-1),businessSign:'Existing Building',position:[0,0,0]},{glbUrl:'https://example.com/model.glb',position:[0,0,0]}]});
 assert.equal(members.length,1);assert.equal(layouts.findPlacement(d,'member-a').enabled,false);assert.throws(()=>layouts.updatePlacement(d,'member-a',{enabled:true}));
 const next=layouts.updatePlacement(layouts.assignMemberAsset(d,'member-a',members[0]),'member-a',{enabled:true});assert.equal(next.memberAssets['member-a'].url,url);assert.equal(layouts.assetDisplayName(next,'member-a'),'Existing Building');
 assert.throws(()=>layouts.assignMemberAsset(next,'member-b',members[0]),/only be placed once/);
 assert.deepEqual(publication.validateVersePublication({...publication.defaultVersePublication(),layout:next}).layout,next);
 const previous={...d,placements:d.placements.filter(p=>!layouts.MEMBER_SLOTS.includes(p.id))};assert.equal(layouts.findPlacement(layouts.validateVerseLayout(previous),'member-b').enabled,false);
});
test('actual landmark entry is delegated to original public renderer without replacing its admission or elevator mechanisms',()=>{
 const interactions=cached(base+'verse-interactions.ts'),landing=cached(base+'landing-destination.ts');
 assert.equal(interactions.SERVICE_ENTRANCES.stadium.href,'/troo-verse?destination=stadium');
 assert.equal(interactions.SERVICE_ENTRANCES.troothhurtz.href,'/troo-verse?destination=executive-office');
 assert.equal(landing.parseLandingDestination('executive-office'),'executive-office');
 const page=fs.readFileSync('src/app/troo-verse/page.tsx','utf8'),town=fs.readFileSync('src/components/green-terrain/GreenTerrainExperience.tsx','utf8');
 assert.match(page,/<LegacyTownEntry\/>/);assert.match(town,/void handleEnterStadium\(\)/);assert.match(town,/handleEnterTroothhertz\(\);return/);
});

test('selected world scale is persisted and changes the actual collision envelope without mutating the source layout',()=>{
 const old=layouts.defaultVerseLayout(),p=layouts.findPlacement(old,'center'),before=layouts.placementRect(p);
 const scaled=layouts.updatePlacement(old,'center',{scale:.8}),after=layouts.placementRect(layouts.findPlacement(scaled,'center'));
 assert.ok(Math.abs((after.maxX-after.minX)/(before.maxX-before.minX)-.8)<1e-8);
 assert.equal(layouts.findPlacement(old,'center').scale,undefined);
 assert.equal(publication.nextVersePublication({...publication.defaultVersePublication(),layout:scaled},0,0).layout.placements.find(p=>p.id==='center').scale,.8);
 assert.throws(()=>layouts.updatePlacement(old,'airport',{scale:2}));
 assert.throws(()=>layouts.updatePlacement(old,'center',{scale:3}),/street|overlap/);
});

test('one Green Terrain workspace scopes world switching and retains the original scale control',()=>{
 const read=p=>fs.readFileSync(p,'utf8'),root='src/components/green-terrain/';
 const page=read('src/app/green-terrain/page.tsx'),workspace=read(root+'GreenTerrainWorkspace.tsx'),town=read(root+'GreenTerrainExperience.tsx'),editor=read(root+'VerseTerrainEditor.tsx'),manager=read(root+'WorldManagementUI.tsx');
 assert.match(page,/access.actor\?\.admin/);assert.match(page,/world==='troo-verse'&&!verseUser/);assert.match(page,/<GreenTerrainWorkspace/);
 assert.match(workspace,/window.history.replaceState/);assert.match(workspace,/<VerseTerrainEditor/);assert.match(workspace,/<GreenTerrainExperience/);
 assert.match(town,/Save any TROO Town changes/);assert.match(manager,/<WorldWorkspaceSelector world="troo-town"/);assert.match(editor,/<WorldWorkspaceSelector world="troo-verse"/);
 assert.match(editor,/<ModelScaleControl/);assert.match(editor,/scale:Number\(scale\)/);assert.match(editor,/expectedRevision:saved.revision/);
 const initial=publication.defaultVersePublication(),draft={...initial,layout:layouts.updatePlacement(initial.layout,'smart-trust',{scale:.8})};
 const next=publication.nextVersePublication(draft,0,0);assert.equal(layouts.findPlacement(next.layout,'smart-trust').scale,.8);
 assert.throws(()=>layouts.updatePlacement(initial.layout,'airport',{scale:2}));assert.throws(()=>layouts.updatePlacement(initial.layout,'smart-trust',{scale:4}));
});
test('visitor HUD retains navigation, movement, entry restrictions and functional graphics callbacks inside the world',()=>{
 const source=fs.readFileSync('src/components/city-v2/district/DistrictWalkthrough.tsx','utf8');
 assert.match(source,/aria-label="Directional pad"/);assert.match(source,/travelOpen\?travelPanel:/);assert.doesNotMatch(source,/controlsOpen|movementPanel/);assert.match(source,/h-\[100dvh\]/);
 assert.match(source,/canEnterVehicle\(view,car,canDrive\)/);assert.match(source,/!boardable/);assert.match(source,/onStart=\{\(\)=>autoStart.current\(\)\}/);
 assert.match(source,/held.current.clear\(\);setTravelOpen\(false\)/);assert.match(source,/onPointerCancel/);assert.match(source,/onChange=\{setQuality\}/);
});

test('compact visitor pad keeps all four movement directions and mode-specific flight elevation',()=>{
 const source=fs.readFileSync('src/components/city-v2/district/DistrictWalkthrough.tsx','utf8');
 assert.match(source,/padUp=flying\?'f':padOrbit\?'r':'arrowup',padDown=flying\?'b':padOrbit\?'f':'arrowdown'/);
 assert.match(source,/padButton\('arrowleft'/);assert.match(source,/padButton\('arrowright'/);
 assert.match(source,/padButton\('arrowup','Ascend',Plus\)/);assert.match(source,/padButton\('arrowdown','Descend',Minus\)/);
 assert.match(source,/onPointerCancel=\{release\}/);assert.match(source,/onLostPointerCapture=\{release\}/);
 assert.match(source,/if\(driving\)autoStop.current\('Manual takeover/);
 assert.match(source,/aria-label="Travel and vehicles"/);assert.match(source,/aria-label="Graphics settings" title="Settings"/);assert.match(source,/<Settings aria-hidden="true"/);
 assert.doesNotMatch(source,/>Controls<|>⚙ Settings</);
 const flight=cached(base+'verse-helicopter.ts');
 assert.equal(flight.helicopterInput(new Set(['f'])).forward,1);
 assert.equal(flight.helicopterInput(new Set(['b'])).forward,-1);
 assert.equal(flight.helicopterInput(new Set(['arrowup'])).lift,1);
 assert.equal(flight.helicopterInput(new Set(['arrowdown'])).lift,-1);
});
