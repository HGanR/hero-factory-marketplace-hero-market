const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');

const previous=require.extensions['.ts'];

require.extensions['.ts']=(module,filename)=>{
  const result=ts.transpileModule(
    fs.readFileSync(filename,'utf8'),
    {
      fileName:filename,
      compilerOptions:{
        target:ts.ScriptTarget.ES2022,
        module:ts.ModuleKind.CommonJS
      }
    }
  );
  module._compile(result.outputText,filename);
};

const root=path.resolve(
  __dirname,'../../src/lib/troo-world'
);

const {
  trooIdDoorway,
  crossesTrooIdEntrance,
  crossesTrooIdExit,
  resolveTrooIdReturn
}=require(path.join(root,'verse-building-entrance.ts'));

const {
  defaultVerseLayout,
  findPlacement
}=require(path.join(root,'verse-layout.ts'));

const {
  canWalkVerse,
  moveVerseWalker,
  verseSolids
}=require(path.join(root,'verse-navigation.ts'));

if(previous)
  require.extensions['.ts']=previous;
else
  delete require.extensions['.ts'];

function point(d,forward,lateral=0){
  return {
    x:d.threshold.x+
      d.inward.x*forward-
      d.inward.z*lateral,
    z:d.threshold.z+
      d.inward.z*forward+
      d.inward.x*lateral
  };
}

test('direct inward movement activates entrance',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);

  assert.ok(d);
  assert.equal(
    crossesTrooIdEntrance(
      point(d,-.15),point(d,.05),layout
    ),true
  );
});

test('walking parallel to entrance does not activate',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);

  assert.equal(
    crossesTrooIdEntrance(
      point(d,-.1,-.15),
      point(d,-.1,.15),layout
    ),false
  );
});

test('outward movement does not activate entrance',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);

  assert.equal(
    crossesTrooIdEntrance(
      point(d,.05),point(d,-.15),layout
    ),false
  );
});

test('movement outside doorway width is rejected',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);

  for(const side of [-1,1]){
    const offset=side*(d.halfWidth+.1);

    assert.equal(
      crossesTrooIdEntrance(
        point(d,-.15,offset),
        point(d,.05,offset),layout
      ),false
    );
  }
});

test('stationary visitor does not activate entrance',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);
  const p=point(d,0);

  assert.equal(
    crossesTrooIdEntrance(p,p,layout),false
  );
});

test('entrance follows relocated and rotated building',()=>{
  for(const rotation of [0,90,180,270]){
    const layout=defaultVerseLayout();
    const placement=findPlacement(layout,'sovereign');

    placement.rotation=rotation;
    placement.x+=20;
    placement.z+=10;

    const d=trooIdDoorway(layout);

    assert.ok(d);

    assert.equal(
      crossesTrooIdEntrance(
        point(d,-.15),point(d,.05),layout
      ),true
    );

    assert.equal(
      crossesTrooIdEntrance(
        point(d,.05),point(d,-.15),layout
      ),false
    );
  }
});

test('disabled building has no active entrance',()=>{
  const layout=defaultVerseLayout();
  findPlacement(layout,'sovereign').enabled=false;

  assert.equal(trooIdDoorway(layout),null);
});

test('uncalibrated building scale is rejected',()=>{
  const layout=defaultVerseLayout();
  findPlacement(layout,'sovereign').scale=1.5;

  assert.equal(trooIdDoorway(layout),null);
});

test('invalid coordinates and teleport distances rejected',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);

  assert.equal(
    crossesTrooIdEntrance(
      {x:NaN,z:0},point(d,.05),layout
    ),false
  );

  assert.equal(
    crossesTrooIdEntrance(
      point(d,-2),point(d,.05),layout
    ),false
  );
});

test('entrance threshold reachable without disabling collisions',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);
  const solids=verseSolids(layout);

  const start=point(d,-.15);

  assert.ok(canWalkVerse(start,solids));
  assert.ok(canWalkVerse(d.threshold,solids));

  const next=moveVerseWalker(
    start,d.inward.x*.2,d.inward.z*.2,solids
  );

  assert.equal(
    crossesTrooIdEntrance(start,next,layout),true
  );
});

test('exterior exit is walkable',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);

  assert.ok(canWalkVerse(
    d.exit,verseSolids(layout)
  ));
});

test('natural outward exit activates at reception threshold',()=>{
  const layout=defaultVerseLayout();

  assert.equal(crossesTrooIdExit(
    {x:62.09,z:0},
    {x:61.89,z:0},
    layout
  ),true);
});

test('inward movement cannot activate exit',()=>{
  const layout=defaultVerseLayout();

  assert.equal(crossesTrooIdExit(
    {x:61.89,z:0},
    {x:62.09,z:0},
    layout
  ),false);
});

test('walking parallel to exit does not activate',()=>{
  const layout=defaultVerseLayout();

  assert.equal(crossesTrooIdExit(
    {x:62.09,z:-.1},
    {x:62.09,z:.1},
    layout
  ),false);
});

test('outward movement outside exit width is rejected',()=>{
  const layout=defaultVerseLayout();

  assert.equal(crossesTrooIdExit(
    {x:62.09,z:2},
    {x:61.89,z:2},
    layout
  ),false);
});

test('stationary visitor cannot activate exit',()=>{
  const layout=defaultVerseLayout();
  const p={x:61.99,z:0};

  assert.equal(
    crossesTrooIdExit(p,p,layout),false
  );
});

test('invalid exit coordinates and teleport distances rejected',()=>{
  const layout=defaultVerseLayout();

  assert.equal(crossesTrooIdExit(
    {x:NaN,z:0},
    {x:61.89,z:0},
    layout
  ),false);

  assert.equal(crossesTrooIdExit(
    {x:65,z:0},
    {x:61.89,z:0},
    layout
  ),false);
});

test('disabled building cannot activate exit transition',()=>{
  const layout=defaultVerseLayout();
  findPlacement(layout,'sovereign').enabled=false;

  assert.equal(crossesTrooIdExit(
    {x:62.09,z:0},
    {x:61.89,z:0},
    layout
  ),false);
});

test('exterior return uses a walkable position',()=>{
  const layout=defaultVerseLayout();
  const solids=verseSolids(layout);

  const result=resolveTrooIdReturn(
    layout,p=>canWalkVerse(p,solids)
  );

  assert.ok(result);
  assert.ok(canWalkVerse(result,solids));
});

test('exterior return faces away from the building',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);
  const result=resolveTrooIdReturn(layout,()=>true);

  assert.ok(result);

  const forward={
    x:-Math.sin(result.yaw),
    z:-Math.cos(result.yaw)
  };

  const dot=
    forward.x*d.inward.x+
    forward.z*d.inward.z;

  assert.ok(dot<-.999);
});

test('return resolver searches alternatives when exit is blocked',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);

  const result=resolveTrooIdReturn(
    layout,p=>Math.hypot(
      p.x-d.exit.x,p.z-d.exit.z
    )>.6
  );

  assert.ok(result);
  assert.ok(Math.hypot(
    result.x-d.exit.x,result.z-d.exit.z
  )>.6);
});

test('fully obstructed exterior fails safely',()=>{
  const layout=defaultVerseLayout();

  assert.equal(
    resolveTrooIdReturn(layout,()=>false),
    null
  );
});

test('return position stays outside the entrance threshold',()=>{
  const layout=defaultVerseLayout();
  const d=trooIdDoorway(layout);
  const result=resolveTrooIdReturn(layout,()=>true);

  assert.ok(result);

  const distance=
    (result.x-d.threshold.x)*d.inward.x+
    (result.z-d.threshold.z)*d.inward.z;

  assert.ok(distance<-.1);
});

test('return position and heading follow building rotation',()=>{
  for(const rotation of [0,90,180,270]){
    const layout=defaultVerseLayout();
    const placement=findPlacement(layout,'sovereign');

    placement.rotation=rotation;
    placement.x+=20;
    placement.z+=10;

    const d=trooIdDoorway(layout);
    const result=resolveTrooIdReturn(layout,()=>true);

    assert.ok(result);

    const distance=
      (result.x-d.threshold.x)*d.inward.x+
      (result.z-d.threshold.z)*d.inward.z;

    assert.ok(distance<-.1);

    const dot=
      -Math.sin(result.yaw)*d.inward.x-
      Math.cos(result.yaw)*d.inward.z;

    assert.ok(dot<-.999);
  }
});

test('disabled or uncalibrated buildings reject return resolution',()=>{
  const layout=defaultVerseLayout();
  const placement=findPlacement(layout,'sovereign');

  placement.enabled=false;

  assert.equal(
    resolveTrooIdReturn(layout,()=>true),null
  );

  placement.enabled=true;
  placement.scale=1.5;

  assert.equal(
    resolveTrooIdReturn(layout,()=>true),null
  );
});


test('complete pedestrian entry and exit cycle',()=>{
  const layout=defaultVerseLayout();
  const solids=verseSolids(layout);
  const d=trooIdDoorway(layout);

  assert.ok(d);

  let visitor={
    x:d.threshold.x-d.inward.x*.8,
    z:d.threshold.z-d.inward.z*.8
  };

  let entered=false;

  for(let step=0;step<30;step++){
    const next=moveVerseWalker(
      visitor,
      d.inward.x*.08,
      d.inward.z*.08,
      solids
    );

    if(crossesTrooIdEntrance(visitor,next,layout)){
      entered=true;
      break;
    }

    visitor=next;
  }

  assert.ok(entered,'Visitor must reach entrance');

  visitor={x:69,z:0};

  let exited=false;

  for(let step=0;step<150;step++){
    const next={
      x:visitor.x-.08,
      z:visitor.z
    };

    if(crossesTrooIdExit(visitor,next,layout)){
      exited=true;
      break;
    }

    visitor=next;
  }

  assert.ok(exited,'Visitor must reach exit');

  const returned=resolveTrooIdReturn(
    layout,p=>canWalkVerse(p,solids)
  );

  assert.ok(returned);
  assert.ok(canWalkVerse(returned,solids));

  const next=moveVerseWalker(
    returned,
    -Math.sin(returned.yaw)*.08,
    -Math.cos(returned.yaw)*.08,
    solids
  );

  assert.equal(
    crossesTrooIdEntrance(returned,next,layout),
    false,
    'Outward movement must not reopen interior'
  );
});

test('natural exit transition can be retried after obstruction',()=>{
  const layout=defaultVerseLayout();

  const before={x:62.09,z:0};
  const next={x:61.89,z:0};

  assert.ok(
    crossesTrooIdExit(before,next,layout)
  );

  assert.equal(
    resolveTrooIdReturn(layout,()=>false),
    null
  );

  assert.ok(
    crossesTrooIdExit(before,next,layout)
  );

  assert.ok(
    resolveTrooIdReturn(
      layout,p=>canWalkVerse(p,verseSolids(layout))
    )
  );
});

test('rotated entrances support directional exit detection',()=>{
  for(const rotation of [0,90,180,270]){
    const layout=defaultVerseLayout();
    const placement=findPlacement(layout,'sovereign');

    placement.rotation=rotation;
    placement.x+=20;
    placement.z+=10;

    const d=trooIdDoorway(layout);

    const threshold={
      x:d.threshold.x-d.inward.x*.03,
      z:d.threshold.z-d.inward.z*.03
    };

    const before={
      x:threshold.x+d.inward.x*.1,
      z:threshold.z+d.inward.z*.1
    };

    const after={
      x:threshold.x-d.inward.x*.1,
      z:threshold.z-d.inward.z*.1
    };

    assert.equal(
      crossesTrooIdExit(before,after,layout),
      true
    );

    assert.equal(
      crossesTrooIdExit(after,before,layout),
      false
    );
  }
});
