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

let nft,layoutApi,district;

try{
  nft=require(
    '../../src/lib/troo-world/verse-nft-interior.ts'
  );

  layoutApi=require(
    '../../src/lib/troo-world/verse-layout.ts'
  );

  district=require(
    '../../src/lib/troo-world/district-layout.ts'
  );

}finally{
  if(original)require.extensions['.ts']=original;
  else delete require.extensions['.ts'];
}

const {
  NFT_GALLERY:r,
  nftDoorway,
  crossesNftEntrance,
  resolveNftReturn,
  nftGallerySpawn,
  withinNftGallery,
  moveNftGallery,
  crossesNftGalleryExit
}=nft;

const {
  defaultVerseLayout,
  modelSolids
}=layoutApi;

const {RADIUS}=district;

function approach(door,distance,lateral=0){
  return {
    x:door.threshold.x+
      door.inward.x*distance-
      door.inward.z*lateral,

    z:door.threshold.z+
      door.inward.z*distance+
      door.inward.x*lateral
  };
}

test('west entrance uses calibrated doorway',()=>{
  const door=nftDoorway(defaultVerseLayout());

  assert.ok(door);
  assert.equal(door.threshold.z,-65);
  assert.ok(door.inward.x>.99);
});

test('direct inward walking activates entrance',()=>{
  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);

  assert.ok(crossesNftEntrance(
    approach(door,-.1),
    approach(door,.1),
    layout
  ));
});

test('walking outward cannot activate entry',()=>{
  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);

  assert.equal(crossesNftEntrance(
    approach(door,.1),
    approach(door,-.1),
    layout
  ),false);
});

test('parallel movement cannot activate entry',()=>{
  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);

  assert.equal(crossesNftEntrance(
    approach(door,-.1,-.1),
    approach(door,-.1,.1),
    layout
  ),false);
});

test('entry outside doorway width is rejected',()=>{
  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);

  assert.equal(crossesNftEntrance(
    approach(door,-.1,2),
    approach(door,.1,2),
    layout
  ),false);
});

test('stationary visitor cannot activate entry',()=>{
  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);
  const point=approach(door,-.1);

  assert.equal(crossesNftEntrance(
    point,point,layout
  ),false);
});

test('teleport displacement cannot activate entry',()=>{
  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);

  assert.equal(crossesNftEntrance(
    approach(door,-2),
    approach(door,2),
    layout
  ),false);
});

test('doorway follows relocated and rotated building',()=>{
  for(const rotation of [0,90,180,270]){
    const layout=defaultVerseLayout();

    const placement=layout.placements.find(
      p=>p.id==='nft'
    );

    placement.x+=10;
    placement.z+=12;
    placement.rotation=rotation;

    const door=nftDoorway(layout);

    assert.ok(crossesNftEntrance(
      approach(door,-.1),
      approach(door,.1),
      layout
    ));
  }
});

test('disabled or uncalibrated building rejects entry',()=>{
  const layout=defaultVerseLayout();

  const placement=layout.placements.find(
    p=>p.id==='nft'
  );

  placement.enabled=false;

  assert.equal(nftDoorway(layout),null);

  placement.enabled=true;
  placement.scale=1.5;

  assert.equal(nftDoorway(layout),null);
});

test('gallery spawn is walkable',()=>{
  assert.ok(withinNftGallery(nftGallerySpawn()));
});

test('both gallery wings are walkable',()=>{
  assert.ok(withinNftGallery({x:153,z:-65}));
  assert.ok(withinNftGallery({x:153,z:-61}));
});

test('raised central section blocks pedestrian movement',()=>{
  assert.equal(
    withinNftGallery({x:153,z:-63}),
    false
  );

  let point={x:153,z:-65};

  for(let i=0;i<100;i++){
    point=moveNftGallery(point,0,.12);
    assert.ok(withinNftGallery(point));
  }

  assert.ok(point.z<-63);
});

test('western passage connects both gallery wings',()=>{
  let point={x:153,z:-65};

  for(let i=0;i<45;i++){
    point=moveNftGallery(point,-.1,0);
  }

  assert.ok(point.x<=149.3);

  for(let i=0;i<40;i++){
    point=moveNftGallery(point,0,.1);
  }

  assert.ok(point.z>-62);

  for(let i=0;i<50;i++){
    point=moveNftGallery(point,.1,0);
  }

  assert.ok(point.x>152);
  assert.ok(withinNftGallery(point));
});

test('invalid coordinates are rejected',()=>{
  assert.equal(
    withinNftGallery({x:NaN,z:-65}),false
  );

  assert.equal(
    withinNftGallery({x:149,z:Infinity}),false
  );
});

test('large pedestrian movement is bounded',()=>{
  const before={x:149,z:-65};

  const after=moveNftGallery(before,100,0);

  assert.ok(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )<=r.maximumStep+1e-8);
});

test('natural outward walking activates gallery exit',()=>{
  assert.ok(crossesNftGalleryExit(
    {x:r.exitX+.05,z:-65},
    {x:r.exitX-.05,z:-65}
  ));
});

test('return resolver refuses obstructed exterior',()=>{
  assert.equal(
    resolveNftReturn(defaultVerseLayout(),()=>false),
    null
  );
});

test('NFT Studio passes 720 collision-aware approaches',()=>{

  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);
  const solids=modelSolids(layout);

  const walkable=point=>!solids.some(
    b=>point.x>b.minX-RADIUS&&
       point.x<b.maxX+RADIUS&&
       point.z>b.minZ-RADIUS&&
       point.z<b.maxZ+RADIUS
  );

  let completed=0;

  for(const speed of [3.7,6.105]){
    for(const fps of [20,24,30,40,50,60,75,120,144]){
      for(const offset of [.15,.27,.39,.51,.63,.75,.87,1.03]){
        for(const lateral of [-.5,-.25,0,.25,.5]){

          let point=approach(
            door,-offset,lateral
          );

          let entered=false;

          for(let i=0;i<500;i++){

            const next={
              x:point.x+door.inward.x*speed/fps,
              z:point.z+door.inward.z*speed/fps
            };

            if(!walkable(next))break;

            if(crossesNftEntrance(point,next,layout)){
              entered=true;
              break;
            }

            point=next;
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

test('NFT Studio passes 360 collision-aware gallery exits',()=>{

  let completed=0;

  for(const fps of [20,24,30,40,50,60,75,120,144]){
    for(const offset of [.12,.24,.36,.48,.6,.72,.84,.96]){
      for(const lateral of [-.5,-.25,0,.25,.5]){

        let point={
          x:r.exitX+.15+offset,
          z:-65+lateral
        };

        let exited=false;

        const step=r.walkingSpeed*
          Math.min(1/fps,.05);

        for(let i=0;i<500;i++){

          const next=moveNftGallery(
            point,-step,0
          );

          if(crossesNftGalleryExit(point,next)){
            exited=true;
            break;
          }

          point=next;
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


test('dedicated NFT arrival faces the calibrated entrance',()=>{
  const layout=defaultVerseLayout();
  const door=nftDoorway(layout);

  const spot=nft.nftArrival(layout,()=>true);

  assert.ok(spot);

  assert.ok(crossesNftEntrance(
    approach(door,-.1),
    approach(door,.1),
    layout
  ));

  assert.ok(
    Math.abs(Math.sin(spot.yaw)+door.inward.x)<1e-8
  );

  assert.ok(
    Math.abs(Math.cos(spot.yaw)+door.inward.z)<1e-8
  );
});

test('obstructed exterior arrival fails safely',()=>{
  assert.equal(
    nft.nftArrival(defaultVerseLayout(),()=>false),
    null
  );
});

test('display remains inside protected central section',()=>{
  const d=nft.NFT_DISPLAY;

  assert.ok(d.halfDepth<r.raisedHalfWidth);

  assert.ok(
    d.centerX-d.halfWidth>r.raisedStartX
  );
});

test('north gallery activates creator workspace only',()=>{
  assert.equal(
    nft.nftDisplayService({x:152,z:-65}),
    'studio'
  );
});

test('south gallery activates marketplace only',()=>{
  assert.equal(
    nft.nftDisplayService({x:152,z:-61}),
    'marketplace'
  );
});

test('visitor at entrance cannot activate gallery displays',()=>{
  assert.equal(
    nft.nftDisplayService(nftGallerySpawn()),
    null
  );
});

test('raised section and invalid coordinates reject display access',()=>{
  assert.equal(
    nft.nftDisplayService({x:152,z:-63}),
    null
  );

  assert.equal(
    nft.nftDisplayService({x:NaN,z:-65}),
    null
  );
});

test('NFT scene retains intentional selection and private avatar loading',()=>{
  const component=fs.readFileSync(
    'src/components/city-v2/district/VerseNftInterior.tsx',
    'utf8'
  );

  assert.ok(component.includes('nftDisplayService(visitor)'));
  assert.ok(component.includes("event.type==='pointerup'"));
  assert.match(component,/distance<=6/);
  assert.match(component,/loadPlayerAvatar/);
  assert.ok(component.includes('/dashboard/nft-studio'));
  assert.ok(component.includes('/nft-marketplace'));
});

test('city connects NFT walking transitions and exterior return',()=>{
  const component=fs.readFileSync(
    'src/components/city-v2/district/DistrictWalkthrough.tsx',
    'utf8'
  );

  assert.ok(component.includes(
    'crossesNftEntrance(position,next,layout)'
  ));

  assert.ok(component.includes(
    "openBuildingInterior('nft')"
  ));

  assert.ok(component.includes('resolveNftReturn'));
  assert.ok(component.includes('<VerseNftInterior'));
  assert.ok(component.includes('const activeHud=hudTarget;'));
});
