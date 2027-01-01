const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const dir='src/components/city-v2/district/';

const exterior=fs.readFileSync(
  dir+'DistrictWalkthrough.tsx','utf8'
);

const interior=fs.readFileSync(
  dir+'VerseTrooIdInterior.tsx','utf8'
);

const loader=fs.readFileSync(
  dir+'verse-player-avatar.ts','utf8'
);

test('interior receives the selected Agency character',()=>{
  assert.ok(exterior.includes('avatarId={avatarId}'));
  assert.ok(interior.includes('avatarSelectionRef.current=avatarId'));
});

test('interior preserves exterior camera selection',()=>{
  assert.ok(exterior.includes(
    "cameraMode={mode==='third'?'third':'first'}"
  ));
  assert.ok(interior.includes(
    'cameraModeRef.current=cameraMode'
  ));
});

test('interior reuses authenticated private character loader',()=>{
  assert.ok(interior.includes(
    "import {loadPlayerAvatar} from './verse-player-avatar'"
  ));
  assert.ok(interior.includes('void loadPlayerAvatar('));
  assert.ok(loader.includes("credentials:'same-origin'"));
  assert.ok(loader.includes("cache:'no-store'"));
});

test('stale character restoration is rejected',()=>{
  assert.ok(interior.includes('controller.signal.aborted'));
  assert.ok(interior.includes('requestedAvatar!==selected'));
  assert.ok(interior.includes(
    'avatarSelectionRef.current!==selected'
  ));
  assert.ok(interior.includes('model.dispose()'));
});

test('interior locomotion follows pedestrian displacement',()=>{
  assert.ok(interior.includes('const avatarBefore={...visitor}'));
  assert.ok(interior.includes(
    'syncInteriorAvatar(avatarBefore,dt)'
  ));
  assert.ok(interior.includes('walkingMotion('));
  assert.ok(interior.includes('avatar.pose('));
});

test('follow camera respects reception boundaries',()=>{
  assert.ok(interior.includes(
    'withinTrooIdReception(candidate,layout)'
  ));
  assert.ok(interior.includes('distance-=.1'));
  assert.ok(interior.includes(
    'avatar.root.visible=followAvailable'
  ));
});

test('first-person camera remains available',()=>{
  assert.ok(interior.includes(
    "cameraModeRef.current==='third'&&avatar"
  ));
  assert.ok(interior.includes(
    "camera.rotation.set(pitch,yaw,0,'YXZ')"
  ));
});

test('interior character resources are released on disposal',()=>{
  assert.match(
    interior,
    /avatarDisposed=true;\s*avatarAbort\?\.abort\(\);\s*avatar\?\.dispose\(\);/
  );
});

test('natural entry and exit remain connected',()=>{
  assert.ok(exterior.includes(
    'crossesTrooIdEntrance(position,next,layout)'
  ));
  assert.ok(interior.includes(
    'crossesTrooIdExit(before,next,layout)'
  ));
  assert.ok(interior.includes(
    'if(exitCallbackRef.current())'
  ));
});

test('proximity does not automatically open building HUD',()=>{
  assert.ok(exterior.includes(
    'const activeHud=hudTarget;'
  ));
});
