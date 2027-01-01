const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');

const original=require.extensions['.ts'];

require.extensions['.ts']=(module,filename)=>{
  const result=ts.transpileModule(
    fs.readFileSync(filename,'utf8'),
    {
      compilerOptions:{
        module:ts.ModuleKind.CommonJS,
        target:ts.ScriptTarget.ES2022
      }
    }
  );

  module._compile(result.outputText,filename);
};

let venue,layoutApi,navigation;

try{

  venue=require(
    '../../src/lib/troo-world/verse-stadium-interior.ts'
  );

  layoutApi=require(
    '../../src/lib/troo-world/verse-layout.ts'
  );

  navigation=require(
    '../../src/lib/troo-world/verse-navigation.ts'
  );

}finally{
  if(original)require.extensions['.ts']=original;
  else delete require.extensions['.ts'];
}

const {
  VERSE_STADIUM_ACCESS:a,
  verseStadiumDoorway,
  crossesVerseStadiumEntrance,
  verseStadiumArrival,
  resolveVerseStadiumReturn,
  stadiumPublicSpawn,
  stadiumPublicFloor,
  withinStadiumPublic,
  moveStadiumPublic,
  crossesStadiumPublicExit
}=venue;

const {defaultVerseLayout,modelSolids}=layoutApi;
const {canWalkVerse}=navigation;

function point(door,distance,lateral=0){

  return {
    x:door.threshold.x+
      door.inward.x*distance-
      door.inward.z*lateral,

    z:door.threshold.z+
      door.inward.z*distance+
      door.inward.x*lateral
  };
}

test('south entrance faces inward toward stadium',()=>{

  const layout=defaultVerseLayout();

  const door=verseStadiumDoorway(layout);

  assert.ok(door);
  assert.equal(door.threshold.x,-157);
  assert.ok(door.inward.z<-.99);
});

test('direct inward pedestrian movement activates entrance',()=>{

  const layout=defaultVerseLayout();
  const door=verseStadiumDoorway(layout);

  assert.ok(crossesVerseStadiumEntrance(
    point(door,-.1),
    point(door,.1),
    layout
  ));
});

test('outward and parallel movement reject entry',()=>{

  const layout=defaultVerseLayout();
  const door=verseStadiumDoorway(layout);

  assert.equal(crossesVerseStadiumEntrance(
    point(door,.1),
    point(door,-.1),
    layout
  ),false);

  assert.equal(crossesVerseStadiumEntrance(
    point(door,-.1,-.2),
    point(door,-.1,.2),
    layout
  ),false);
});

test('entry rejects movement outside doorway and teleport distances',()=>{

  const layout=defaultVerseLayout();
  const door=verseStadiumDoorway(layout);

  assert.equal(crossesVerseStadiumEntrance(
    point(door,-.1,2),
    point(door,.1,2),
    layout
  ),false);

  assert.equal(crossesVerseStadiumEntrance(
    point(door,-2),
    point(door,2),
    layout
  ),false);
});

test('stadium doorway follows layout rotation',()=>{

  for(const rotation of [0,90,180,270]){

    const layout=defaultVerseLayout();

    const placement=layout.placements.find(
      p=>p.id==='stadium'
    );

    placement.rotation=rotation;

    const door=verseStadiumDoorway(layout);

    assert.ok(crossesVerseStadiumEntrance(
      point(door,-.1),
      point(door,.1),
      layout
    ));
  }
});

test('disabled stadium rejects access',()=>{

  const layout=defaultVerseLayout();

  layout.placements.find(
    p=>p.id==='stadium'
  ).enabled=false;

  assert.equal(verseStadiumDoorway(layout),null);
});

test('arrival and return reject blocked exterior',()=>{

  const layout=defaultVerseLayout();

  assert.equal(
    verseStadiumArrival(layout,()=>false),null
  );

  assert.equal(
    resolveVerseStadiumReturn(layout,()=>false),null
  );
});

test('public spectator spawn is on the existing upper landing',()=>{

  const spawn=stadiumPublicSpawn();

  assert.ok(withinStadiumPublic(spawn));
  assert.ok(Math.abs(spawn.floorHeight-15.1)<1e-8);
});

test('visitor can descend stairs and return to upper landing',()=>{

  let p={x:0,z:56.8};

  for(let i=0;i<300;i++){
    p=moveStadiumPublic(p,0,-.12);
  }

  assert.ok(p.z<27);
  assert.ok(Math.abs(stadiumPublicFloor(p.x,p.z)-.3)<1e-8);

  for(let i=0;i<300;i++){
    p=moveStadiumPublic(p,0,.12);
  }

  assert.ok(p.z>55);
  assert.ok(stadiumPublicFloor(p.x,p.z)>14);
});

test('ordinary visitors cannot enter the restricted stage',()=>{

  let p={x:0,z:22};

  for(let i=0;i<300;i++){
    p=moveStadiumPublic(p,0,-.12);
  }

  assert.ok(Math.hypot(p.x,p.z)>=18.39);

  assert.equal(
    withinStadiumPublic({x:0,z:0}),
    false
  );
});

test('ordinary visitors cannot enter reserved guest seating area',()=>{

  assert.equal(
    withinStadiumPublic({x:14,z:0}),
    false
  );
});

test('large movement request remains bounded',()=>{

  const before={x:0,z:57};

  const after=moveStadiumPublic(
    before,0,-100
  );

  assert.ok(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )<=a.maximumStep+1e-8);
});

test('natural outward walking activates stadium exit',()=>{

  const z=a.interiorExitZ;

  assert.ok(crossesStadiumPublicExit(
    {x:0,z:z-.05},
    {x:0,z:z+.05}
  ));

  assert.equal(crossesStadiumPublicExit(
    {x:0,z:z+.05},
    {x:0,z:z-.05}
  ),false);
});

test('stadium passes 720 collision-aware exterior approaches',()=>{

  const layout=defaultVerseLayout();
  const door=verseStadiumDoorway(layout);
  const solids=modelSolids(layout);

  let completed=0;

  for(const speed of [3.7,6.105]){
    for(const fps of [20,24,30,40,50,60,75,120,144]){
      for(const offset of [.15,.27,.39,.51,.63,.75,.87,1.03]){
        for(const lateral of [-.5,-.25,0,.25,.5]){

          let p=point(door,-offset,lateral);
          let entered=false;

          for(let i=0;i<500;i++){

            const next={
              x:p.x+door.inward.x*speed/fps,
              z:p.z+door.inward.z*speed/fps
            };

            if(!canWalkVerse(next,solids))break;

            if(crossesVerseStadiumEntrance(
              p,next,layout
            )){
              entered=true;
              break;
            }

            p=next;
          }

          assert.ok(entered,JSON.stringify({
            speed,fps,offset,lateral
          }));

          completed++;
        }
      }
    }
  }

  assert.equal(completed,720);
});

test('stadium passes 360 pedestrian interior exits',()=>{

  let completed=0;

  for(const fps of [20,24,30,40,50,60,75,120,144]){
    for(const offset of [.12,.24,.36,.48,.6,.72,.84,.96]){
      for(const lateral of [-2,-1,0,1,2]){

        let p={
          x:lateral,
          z:a.interiorExitZ-.15-offset
        };

        let exited=false;

        const step=a.walkingSpeed*
          Math.min(1/fps,.05);

        for(let i=0;i<500;i++){

          const next=moveStadiumPublic(p,0,step);

          if(crossesStadiumPublicExit(p,next)){
            exited=true;
            break;
          }

          p=next;
        }

        assert.ok(exited,JSON.stringify({
          fps,offset,lateral
        }));

        completed++;
      }
    }
  }

  assert.equal(completed,360);
});
