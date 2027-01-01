const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const read=p=>fs.readFileSync(p,'utf8');
const page=read('src/app/troo-verse/page.tsx');
const root='src/components/city-v2/district/';
const world=read(root+'DistrictWalkthrough.tsx');

test('public TROO-VERSE never grants world editing based on administrator status',()=>{
  assert.match(page,/canEdit=\{false\}/);
  assert.doesNotMatch(page,/actor\?\.admin|actor!\.userId/);
  assert.doesNotMatch(page,/\/green-terrain|World Editor/);
  assert.doesNotMatch(page,/layoutStorageKey|layoutKey\(/);
  assert.match(page,/publishedLayout=\{publication.layout\}/);
  assert.match(page,/publishedNames=\{publication.names\}/);
});

test('building directory and interaction HUD editing require explicit editing permission',()=>{
  assert.match(world,/\{canEdit&&activeHud!/);
  assert.match(world,/\{canEdit&&storageKey&&!publishedLayout/);
  assert.match(world,/\{canEdit&&<a href="\/green-terrain/);
  assert.match(world,/if\(!canEdit\|\|!storageKey\)return/);
  assert.match(world,/canEdit=\{canEdit\}/);
});

test('World Atlas and airport editing remain disabled through the public permission boundary',()=>{
  const nav=read(root+'VerseNavHud.tsx');
  const atlas=read(root+'VerseWorldAtlas.tsx');
  const airport=read(root+'VerseDepartures.tsx');

  assert.match(nav,/<VerseWorldAtlas canEdit=\{p.canEdit\}/);
  assert.match(atlas,/\{canEdit&&key&&/);
  assert.match(atlas,/if\(!canEdit\|\|!draft\|\|!validGeo\(draft\)\|\|!key\)return/);
  assert.match(airport,/\{canEdit&&<a/);
  assert.match(world,/<VerseDepartures canEdit=\{canEdit\}/);
  assert.match(page,/canEdit=\{false\}/);
});

test('Green Terrain retains administrator publication authority and public vehicle permissions remain independent',()=>{
  const gate=read('src/app/green-terrain/layout.tsx');
  const editor=read('src/components/green-terrain/VerseTerrainEditor.tsx');
  const api=read('src/app/api/admin/troo-world/verse-layout/route.ts');

  assert.match(gate,/if \(!actor.admin\) notFound\(\)/);
  assert.match(api,/if\(!actor.admin\)/);
  assert.match(api,/requireSameOrigin\(request\)/);
  assert.match(editor,/method:'PUT'/);
  assert.match(page,/canDrive=\{canOperate\}/);
  assert.match(page,/verseMemberAccess/);
});
