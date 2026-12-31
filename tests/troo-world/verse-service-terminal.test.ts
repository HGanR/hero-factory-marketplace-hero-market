import test from 'node:test';
import assert from 'node:assert/strict';

import {
  defaultVerseLayout,
  findPlacement,
  transformPoint
} from '../../src/lib/troo-world/verse-layout';

import {
  TROO_ID_TERMINAL,
  trooIdTerminalPose,
  nearTrooIdTerminal
} from '../../src/lib/troo-world/verse-service-terminal';

test('terminal uses calibrated default coordinates',()=>{
  const p=trooIdTerminalPose(defaultVerseLayout())!;
  assert.deepEqual(p.screen,TROO_ID_TERMINAL.screen);
  assert.deepEqual(p.approach,TROO_ID_TERMINAL.approach);
});

test('terminal faces the visitor',()=>{
  const p=trooIdTerminalPose(defaultVerseLayout())!;
  assert.equal(p.screenYaw,-Math.PI/2);
  assert.ok(p.camera.x<p.screen.x);
});

test('terminal follows translated building',()=>{
  const layout=defaultVerseLayout();
  const building=findPlacement(layout,'sovereign');

  building.x+=12;
  building.z+=20;

  const p=trooIdTerminalPose(layout)!;

  assert.ok(Math.abs(p.screen.x-88.65)<1e-8);
  assert.equal(p.screen.z,20);
});

for(const rotation of [0,90,180,270] as const){
  test(`terminal follows ${rotation} degree rotation`,()=>{
    const layout=defaultVerseLayout();
    const building=findPlacement(layout,'sovereign');

    building.rotation=rotation;

    const p=trooIdTerminalPose(layout)!;
    const expected=transformPoint(
      TROO_ID_TERMINAL.screen,building
    );

    assert.equal(p.screen.x,expected.x);
    assert.equal(p.screen.z,expected.z);

    assert.equal(
      p.screenYaw,
      -Math.PI/2+rotation*Math.PI/180
    );
  });
}

test('terminal dimensions follow building scale',()=>{
  const layout=defaultVerseLayout();

  findPlacement(layout,'sovereign').scale=1.5;

  const p=trooIdTerminalPose(layout)!;

  assert.ok(Math.abs(p.screenWidth-1.8)<1e-8);
  assert.equal(p.screen.y,2.85*1.5);
});

test('disabled building has no active terminal',()=>{
  const layout=defaultVerseLayout();

  findPlacement(layout,'sovereign').enabled=false;

  assert.equal(trooIdTerminalPose(layout),null);
  assert.equal(
    nearTrooIdTerminal({x:74.5,z:0},layout),
    false
  );
});

test('visitor can interact within reception zone',()=>{
  const layout=defaultVerseLayout();

  assert.equal(
    nearTrooIdTerminal({x:74.5,z:0},layout),
    true
  );
});

test('visitor cannot interact from entrance',()=>{
  assert.equal(
    nearTrooIdTerminal(
      TROO_ID_TERMINAL.entrance,
      defaultVerseLayout()
    ),
    false
  );
});

test('invalid visitor coordinates are rejected',()=>{
  assert.equal(
    nearTrooIdTerminal(
      {x:NaN,z:0},
      defaultVerseLayout()
    ),
    false
  );
});

import {
  trooIdReceptionCorridor,
  withinTrooIdReception
} from '../../src/lib/troo-world/verse-service-terminal';

test('reception corridor reaches entrance threshold',()=>{
  assert.ok(withinTrooIdReception(
    TROO_ID_TERMINAL.entrance,
    defaultVerseLayout()
  ));
});

test('reception corridor reaches interaction zone',()=>{
  assert.ok(withinTrooIdReception(
    TROO_ID_TERMINAL.approach,
    defaultVerseLayout()
  ));
});

test('reception counter remains outside walking corridor',()=>{
  assert.equal(withinTrooIdReception(
    TROO_ID_TERMINAL.counter,
    defaultVerseLayout()
  ),false);
});

test('corridor excludes side furnishings',()=>{
  assert.equal(withinTrooIdReception(
    {x:72,z:4},
    defaultVerseLayout()
  ),false);
});

test('corridor preserves visitor radius clearance',()=>{
  assert.equal(withinTrooIdReception(
    {x:72,z:1.5},
    defaultVerseLayout()
  ),false);
});

test('invalid visitor coordinates are rejected',()=>{
  assert.equal(withinTrooIdReception(
    {x:Infinity,z:0},
    defaultVerseLayout()
  ),false);
});

test('negative clearance is rejected',()=>{
  assert.equal(withinTrooIdReception(
    {x:72,z:0},
    defaultVerseLayout(),
    -1
  ),false);
});

for(const rotation of [0,90,180,270] as const){
  test('reception follows rotation '+rotation,()=>{
    const layout=defaultVerseLayout();
    const p=findPlacement(layout,'sovereign');

    p.rotation=rotation;
    p.x+=10;
    p.z+=20;

    const visitor=transformPoint(
      TROO_ID_TERMINAL.approach,p
    );

    assert.ok(withinTrooIdReception(
      visitor,layout
    ));
  });
}

test('disabled building has no reception corridor',()=>{
  const layout=defaultVerseLayout();

  findPlacement(layout,'sovereign').enabled=false;

  assert.equal(
    trooIdReceptionCorridor(layout),null
  );
});

test('uncalibrated scale preserves exterior restriction',()=>{
  const layout=defaultVerseLayout();

  findPlacement(layout,'sovereign').scale=1.5;

  assert.equal(
    trooIdReceptionCorridor(layout),null
  );
});
