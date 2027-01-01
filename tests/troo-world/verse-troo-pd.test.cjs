const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const cache = new Map();

function load(file) {
  file = path.resolve(file);

  if (cache.has(file)) {
    return cache.get(file).exports;
  }

  const m = {exports:{}};
  cache.set(file,m);

  const code = ts.transpileModule(
    fs.readFileSync(file,'utf8'),
    {
      compilerOptions:{
        module:ts.ModuleKind.CommonJS,
        target:ts.ScriptTarget.ES2022
      }
    }
  ).outputText;

  new Function(
    'module','exports','require',code
  )(
    m,m.exports,
    k=>k.startsWith('.')
      ?load(path.resolve(path.dirname(file),k+'.ts'))
      :require(k)
  );

  return m.exports;
}

const root = 'src/lib/troo-world/';

const ctrl = load(root+'troo-pd-controller.ts');
const vehicle = load(root+'verse-vehicle.ts');
const layout = load(root+'verse-layout.ts');
const parking = load(root+'troo-pd-parking.ts');
const nav = load(root+'verse-navigation.ts');
const config = load(root+'troo-pd-config.ts');

const city = layout.defaultVerseLayout();

const obstacles = [
  vehicle.vehicleFootprint(vehicle.DRIVE_START)
];

const distance = (a,b) =>
  Math.hypot(a.x-b.x,a.z-b.z);

test('Officer completes two recurring patrol circuits',()=>{
  let state = ctrl.createPatrolController(
    city,obstacles
  );

  assert.ok(state);

  let exits = 0;
  let boardings = 0;
  let frames = 0;

  while (
    state.driving.completedCycles < 2 &&
    frames++ < 100000
  ) {
    const previous = state;

    state = ctrl.stepPatrolController(
      state,city,.05,obstacles
    );

    const moved = distance(
      previous.driving.car,state.driving.car
    );

    assert.ok(moved <= .28);

    assert.ok(vehicle.canDriveAt(
      state.driving.car,[],obstacles
    ));

    if (moved > 1e-7) {
      assert.ok(previous.lifecycle.occupied);
      assert.ok(state.lifecycle.occupied);
    }

    if (
      !previous.lifecycle.occupied &&
      state.lifecycle.occupied
    ) boardings++;

    if (
      previous.lifecycle.occupied &&
      !state.lifecycle.occupied
    ) {
      const sector = config.TROO_PD_SECTORS[
        state.driving.sectorIndex
      ];

      const bay = parking.parkingBayForSector(
        sector.id
      );

      assert.ok(parking.isPatrolVehicleParked(
        state.driving.car,bay,obstacles
      ));

      assert.equal(
        nav.onRoad(state.walking.position),
        false
      );

      exits++;
    }

    assert.notEqual(
      state.lifecycle.phase,'blocked'
    );
  }

  assert.equal(state.driving.completedCycles,2);
  assert.equal(state.driving.completedSectors,8);
  assert.equal(exits,8);
  assert.equal(boardings,9);
});

test('Patrol stops for obstruction and resumes after clearance',()=>{
  let state = ctrl.createPatrolController(
    city,obstacles
  );

  assert.ok(state);

  for (let i=0;i<10000;i++) {
    state = ctrl.stepPatrolController(
      state,city,.05,obstacles
    );

    if (
      state.lifecycle.occupied &&
      Math.abs(state.driving.car.speed)>1
    ) break;
  }

  assert.ok(state.lifecycle.occupied);
  assert.ok(Math.abs(state.driving.car.speed)>1);

  // Find a future position on the actual route.
  let future = state;

  for (let i=0;i<1500;i++) {
    future = ctrl.stepPatrolController(
      future,city,.05,obstacles
    );

    if (distance(
      future.driving.car,state.driving.car
    )>9) break;
  }

  assert.ok(distance(
    future.driving.car,state.driving.car
  )>9);

  const p = future.driving.car;

  const blocker = {
    minX:p.x-.4,maxX:p.x+.4,
    minZ:p.z-.4,maxZ:p.z+.4
  };

  const blockedRoad = [...obstacles,blocker];

  assert.ok(vehicle.canDriveAt(
    state.driving.car,[],blockedRoad
  ));

  for(let i=0;i<1500;i++) {
    state = ctrl.stepPatrolController(
      state,city,.05,blockedRoad
    );

    assert.ok(vehicle.canDriveAt(
      state.driving.car,[],blockedRoad
    ));

    if(state.lifecycle.phase==='blocked') break;
  }

  assert.equal(
    state.lifecycle.phase,'blocked'
  );

  assert.equal(state.driving.car.speed,0);
  assert.equal(state.lifecycle.occupied,true);

  const stopped = {...state.driving.car};

  for(let i=0;i<60;i++) {
    state = ctrl.stepPatrolController(
      state,city,.05,blockedRoad
    );

    assert.equal(
      distance(state.driving.car,stopped),0
    );
  }

  let resumed = false;

  for(let i=0;i<200;i++) {
    state = ctrl.stepPatrolController(
      state,city,.05,obstacles
    );

    assert.ok(vehicle.canDriveAt(
      state.driving.car,[],obstacles
    ));

    if(distance(state.driving.car,stopped)>.1) {
      resumed = true;
      break;
    }
  }

  assert.ok(resumed,'Patrol did not resume');
});

test('Patrol vehicles are designated NPC-only',()=>{
  for(const car of Object.values(
    config.TROO_PD_VEHICLES
  )) {
    assert.equal(car.npcOnly,true);
    assert.ok(fs.existsSync('public'+car.model));
  }

  for(const officer of config.TROO_PD_OFFICERS) {
    assert.equal(officer.visitorInteraction,false);
  }
});
