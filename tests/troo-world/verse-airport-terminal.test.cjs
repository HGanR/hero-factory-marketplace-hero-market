const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');

require.extensions['.ts']=(module,filename)=>{
  const result=ts.transpileModule(
    fs.readFileSync(filename,'utf8'),
    {
      compilerOptions:{
        module:ts.ModuleKind.CommonJS,
        target:ts.ScriptTarget.ES2022,
        esModuleInterop:true
      },
      fileName:filename
    }
  );

  module._compile(result.outputText,filename);
};

const {
  defaultVerseLayout,
  findPlacement,
  modelSolids
}=require('../../src/lib/troo-world/verse-layout.ts');

const {
  canWalkVerse
}=require('../../src/lib/troo-world/verse-navigation.ts');

const {
  RADIUS
}=require('../../src/lib/troo-world/district-layout.ts');

const {
  VERSE_AIRPORT_TERMINAL:T,
  airportTerminalDoorway,
  crossesAirportTerminalEntrance,
  airportTerminalArrival,
  resolveAirportTerminalReturn,
  airportTerminalSpawn,
  withinAirportTerminal,
  moveAirportTerminal,
  crossesAirportTerminalExit,
  nearAirportDepartureDisplay
}=require('../../src/lib/troo-world/verse-airport-terminal.ts');

const close=(a,b)=>
  assert.ok(Math.abs(a-b)<1e-8);

test('terminal dimensions match calibrated exterior',()=>{
  close(T.maxX-T.minX,88.2);
  close(T.maxZ-T.minZ,13.72);
  close(T.roofHeight-T.baseHeight,5.88);
});

test('south-facing entrance directs visitors inward',()=>{
  const door=airportTerminalDoorway(
    defaultVerseLayout()
  );

  assert.ok(door);
  close(door.threshold.x,0);
  close(door.inward.x,0);
  close(door.inward.z,-1);
});

test('direct inward walking activates entrance',()=>{
  const layout=defaultVerseLayout();
  const {threshold:p}=airportTerminalDoorway(layout);

  assert.equal(crossesAirportTerminalEntrance(
    {x:p.x,z:p.z+.08},
    {x:p.x,z:p.z-.08},
    layout
  ),true);
});

test('outward and parallel movement reject entry',()=>{
  const layout=defaultVerseLayout();
  const {threshold:p}=airportTerminalDoorway(layout);

  assert.equal(crossesAirportTerminalEntrance(
    {x:p.x,z:p.z-.08},
    {x:p.x,z:p.z+.08},
    layout
  ),false);

  assert.equal(crossesAirportTerminalEntrance(
    {x:p.x-.1,z:p.z+.1},
    {x:p.x+.1,z:p.z+.1},
    layout
  ),false);
});

test('entrance rejects walking outside doorway',()=>{
  const layout=defaultVerseLayout();
  const door=airportTerminalDoorway(layout);

  const x=door.threshold.x+door.halfWidth+.2;
  const z=door.threshold.z;

  assert.equal(crossesAirportTerminalEntrance(
    {x,z:z+.1},
    {x,z:z-.1},
    layout
  ),false);
});

test('stationary and teleport movement reject entry',()=>{
  const layout=defaultVerseLayout();
  const {threshold:p}=airportTerminalDoorway(layout);

  assert.equal(crossesAirportTerminalEntrance(
    p,p,layout
  ),false);

  assert.equal(crossesAirportTerminalEntrance(
    {x:p.x,z:p.z+2},
    {x:p.x,z:p.z-2},
    layout
  ),false);
});

test('invalid coordinates reject entry',()=>{
  assert.equal(crossesAirportTerminalEntrance(
    {x:NaN,z:0},
    {x:0,z:0},
    defaultVerseLayout()
  ),false);
});

test('doorway follows translated and rotated airport',()=>{
  const layout=defaultVerseLayout();

  const placement=findPlacement(layout,'airport');

  placement.x+=10;
  placement.z+=5;
  placement.rotation=90;

  const door=airportTerminalDoorway(layout);

  assert.ok(door);
  close(door.inward.x,-1);
  close(door.inward.z,0);

  const p=door.threshold;

  assert.equal(crossesAirportTerminalEntrance(
    {x:p.x+.1,z:p.z},
    {x:p.x-.1,z:p.z},
    layout
  ),true);
});

test('disabled or incorrectly scaled airport rejects access',()=>{
  const layout=defaultVerseLayout();
  const placement=findPlacement(layout,'airport');

  placement.enabled=false;

  assert.equal(airportTerminalDoorway(layout),null);

  placement.enabled=true;
  placement.scale=1.5;

  assert.equal(airportTerminalDoorway(layout),null);
});

test('arrival and return are walkable and correctly oriented',()=>{
  const layout=defaultVerseLayout();
  const solids=modelSolids(layout);

  const canOccupy=p=>canWalkVerse(p,solids);

  const arrival=airportTerminalArrival(layout,canOccupy);

  const exit=resolveAirportTerminalReturn(
    layout,canOccupy
  );

  assert.ok(arrival);
  assert.ok(exit);
  assert.ok(canOccupy(arrival));
  assert.ok(canOccupy(exit));

  close(Math.cos(arrival.yaw),1);
  close(Math.cos(exit.yaw),-1);
});

test('blocked exterior fails safely',()=>{
  const layout=defaultVerseLayout();

  assert.equal(
    airportTerminalArrival(layout,()=>false),
    null
  );

  assert.equal(
    resolveAirportTerminalReturn(layout,()=>false),
    null
  );
});

test('alternate exterior positions are considered',()=>{
  const layout=defaultVerseLayout();
  let attempts=0;

  const result=resolveAirportTerminalReturn(
    layout,
    ()=>++attempts===3
  );

  assert.ok(result);
  assert.equal(attempts,3);
});

test('interior spawn and camera elevation are valid',()=>{
  const spawn=airportTerminalSpawn();

  assert.ok(withinAirportTerminal(spawn));

  close(spawn.cameraHeight,T.floorHeight+T.eyeHeight);
});

test('both concourse wings remain walkable',()=>{
  assert.ok(withinAirportTerminal(
    {x:-35,z:-132}
  ));

  assert.ok(withinAirportTerminal(
    {x:35,z:-132}
  ));
});

test('pedestrian cannot cross terminal walls',()=>{
  let p={x:43,z:-132};

  for(let i=0;i<100;i++){
    p=moveAirportTerminal(p,.12,0);
  }

  assert.ok(withinAirportTerminal(p));

  assert.ok(p.x<=43.8-RADIUS);
});

test('seating footprints block movement',()=>{
  let p={x:10,z:-133};

  for(let i=0;i<100;i++){
    p=moveAirportTerminal(p,0,-.12);
  }

  assert.ok(p.z>-135+RADIUS);

  assert.ok(withinAirportTerminal(p));
});

test('central aisle connects entrance to departures',()=>{
  let p=airportTerminalSpawn();

  for(let i=0;i<90;i++){
    p=moveAirportTerminal(p,0,-.1);
  }

  assert.ok(nearAirportDepartureDisplay(p));
});

test('departure display rejects distant pedestrians',()=>{
  assert.equal(
    nearAirportDepartureDisplay(
      airportTerminalSpawn()
    ),
    false
  );

  assert.equal(
    nearAirportDepartureDisplay({
      x:Infinity,z:-138.5
    }),
    false
  );
});

test('large movement requests are bounded',()=>{
  const before=airportTerminalSpawn();

  const after=moveAirportTerminal(
    before,100,-100
  );

  assert.ok(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )<=T.maximumStep+1e-8);
});

test('outward walking activates natural exit',()=>{
  assert.equal(crossesAirportTerminalExit(
    {x:0,z:T.exitZ-.04},
    {x:0,z:T.exitZ+.04}
  ),true);
});

test('inward and parallel walking reject exit',()=>{
  assert.equal(crossesAirportTerminalExit(
    {x:0,z:T.exitZ+.04},
    {x:0,z:T.exitZ-.04}
  ),false);

  assert.equal(crossesAirportTerminalExit(
    {x:-.04,z:T.exitZ-.04},
    {x:.04,z:T.exitZ-.04}
  ),false);
});

test('exit outside doorway is rejected',()=>{
  const x=T.doorHalfWidth+.5;

  assert.equal(crossesAirportTerminalExit(
    {x,z:T.exitZ-.04},
    {x,z:T.exitZ+.04}
  ),false);
});

test('airport passes 720 collision-aware exterior approaches',()=>{
  const layout=defaultVerseLayout();

  const solids=modelSolids(layout);

  const door=airportTerminalDoorway(layout);

  let attempted=0;
  let passed=0;

  for(const speed of [1.2,2.4,3.7,4.8,6.105]){
    for(const fps of [20,30,60,120]){
      for(let i=0;i<36;i++){

        const offset=
          door.halfWidth*
          (-.95+1.9*i/35);

        let p={
          x:door.threshold.x+offset,
          z:door.threshold.z+2.5
        };

        attempted++;

        assert.ok(
          canWalkVerse(p,solids),
          'Approach must begin on walkable ground.'
        );

        let entered=false;

        for(let step=0;step<400;step++){
          const next={
            x:p.x,
            z:p.z-speed/fps
          };

          if(!canWalkVerse(next,solids))
            break;

          if(crossesAirportTerminalEntrance(
            p,next,layout
          )){
            entered=true;
            break;
          }

          p=next;
        }

        assert.ok(entered,JSON.stringify({
          speed,fps,offset,stoppedAt:p
        }));

        passed++;
      }
    }
  }

  assert.equal(attempted,720);
  assert.equal(passed,720);
});

test('airport passes 360 natural interior exits',()=>{
  let attempted=0;
  let passed=0;

  for(const stepSize of [.015,.035,.06,.09,.12]){
    for(let i=0;i<72;i++){

      const width=T.doorHalfWidth-RADIUS;

      let p={
        x:width*(-.95+1.9*i/71),
        z:T.exitZ-1
      };

      attempted++;

      assert.ok(withinAirportTerminal(p));

      let exited=false;

      for(let step=0;step<200;step++){
        const next=moveAirportTerminal(
          p,0,stepSize
        );

        if(crossesAirportTerminalExit(p,next)){
          exited=true;
          break;
        }

        p=next;
      }

      assert.ok(exited,JSON.stringify({
        stepSize,i,stoppedAt:p
      }));

      passed++;
    }
  }

  assert.equal(attempted,360);
  assert.equal(passed,360);
});
