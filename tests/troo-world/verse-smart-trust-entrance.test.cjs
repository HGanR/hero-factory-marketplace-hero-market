const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');

const previous=require.extensions['.ts'];

require.extensions['.ts']=(module,file)=>{
  const source=fs.readFileSync(file,'utf8');

  const result=ts.transpileModule(source,{
    compilerOptions:{
      module:ts.ModuleKind.CommonJS,
      target:ts.ScriptTarget.ES2022
    }
  });

  module._compile(result.outputText,file);
};

let entrance,layout,nav;

try{
  entrance=require(
    '../../src/lib/troo-world/verse-smart-trust-entrance.ts'
  );

  layout=require(
    '../../src/lib/troo-world/verse-layout.ts'
  );

  nav=require(
    '../../src/lib/troo-world/verse-navigation.ts'
  );
}finally{
  if(previous){
    require.extensions['.ts']=previous;
  }else{
    delete require.extensions['.ts'];
  }
}

const {
  smartTrustDoorway,
  crossesSmartTrustEntrance,
  resolveSmartTrustReturn
}=entrance;

const city=layout.defaultVerseLayout();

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

test('west-facing entrance uses calibrated center',()=>{
  const door=smartTrustDoorway(city);

  assert.ok(door);
  assert.equal(door.threshold.z,-63);
  assert.equal(door.inward.x,1);
  assert.equal(door.inward.z,0);
  assert.ok(door.halfWidth>1.5);
});

test('direct inward walking activates entrance',()=>{
  const door=smartTrustDoorway(city);

  assert.ok(crossesSmartTrustEntrance(
    point(door,-.1),
    point(door,.1),
    city
  ));
});

test('parallel walking does not activate entrance',()=>{
  const door=smartTrustDoorway(city);

  assert.equal(crossesSmartTrustEntrance(
    point(door,-.1,-.1),
    point(door,-.1,.1),
    city
  ),false);
});

test('outward walking does not activate entrance',()=>{
  const door=smartTrustDoorway(city);

  assert.equal(crossesSmartTrustEntrance(
    point(door,.1),
    point(door,-.1),
    city
  ),false);
});

test('walking outside entrance width is rejected',()=>{
  const door=smartTrustDoorway(city);

  assert.equal(crossesSmartTrustEntrance(
    point(door,-.1,2.5),
    point(door,.1,2.5),
    city
  ),false);
});

test('stationary pedestrian cannot activate entrance',()=>{
  const door=smartTrustDoorway(city);
  const p=point(door,-.1);

  assert.equal(
    crossesSmartTrustEntrance(p,p,city),
    false
  );
});

test('teleport and invalid coordinates are rejected',()=>{
  const door=smartTrustDoorway(city);

  assert.equal(crossesSmartTrustEntrance(
    point(door,-5),
    point(door,5),
    city
  ),false);

  assert.equal(crossesSmartTrustEntrance(
    {x:NaN,z:0},
    point(door,.1),
    city
  ),false);
});

test('entrance follows saved building rotation',()=>{
  for(const rotation of [0,90,180,270]){
    const moved=layout.defaultVerseLayout();

    Object.assign(
      layout.findPlacement(moved,'smart-trust'),
      {x:157,z:65,rotation}
    );

    const door=smartTrustDoorway(moved);

    assert.ok(crossesSmartTrustEntrance(
      point(door,-.1),
      point(door,.1),
      moved
    ));
  }
});

test('disabled and uncalibrated buildings reject entry',()=>{
  for(const change of [
    {enabled:false},
    {scale:1.5}
  ]){
    const modified=layout.defaultVerseLayout();

    Object.assign(
      layout.findPlacement(modified,'smart-trust'),
      change
    );

    assert.equal(
      smartTrustDoorway(modified),
      null
    );
  }
});

test('entrance is reachable using exterior collisions',()=>{
  const door=smartTrustDoorway(city);
  const solids=nav.verseSolids(city);

  let p=point(door,-.8);
  let entered=false;

  assert.ok(nav.canWalkVerse(p,solids));

  for(let i=0;i<30;i++){
    const next=nav.moveVerseWalker(
      p,.04,0,solids
    );

    if(crossesSmartTrustEntrance(p,next,city)){
      entered=true;
      break;
    }

    p=next;
  }

  assert.ok(entered);
});

test('return position is walkable and faces outward',()=>{
  const solids=nav.verseSolids(city);

  const result=resolveSmartTrustReturn(
    city,p=>nav.canWalkVerse(p,solids)
  );

  assert.ok(result);
  assert.ok(nav.canWalkVerse(result,solids));
  assert.ok(Math.abs(result.yaw-Math.PI/2)<.001);
});

test('return resolver searches alternate positions',()=>{
  let calls=0;

  const result=resolveSmartTrustReturn(
    city,()=>++calls>1
  );

  assert.ok(result);
  assert.ok(calls>1);
});

test('fully obstructed exterior fails safely',()=>{
  assert.equal(
    resolveSmartTrustReturn(city,()=>false),
    null
  );
});
