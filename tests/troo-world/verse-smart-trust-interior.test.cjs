const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');

const previous=require.extensions['.ts'];

require.extensions['.ts']=(module,file)=>{
  module._compile(
    ts.transpileModule(
      fs.readFileSync(file,'utf8'),
      {
        compilerOptions:{
          module:ts.ModuleKind.CommonJS,
          target:ts.ScriptTarget.ES2022
        }
      }
    ).outputText,
    file
  );
};

let interior;

try{
  interior=require(
    '../../src/lib/troo-world/verse-smart-trust-interior.ts'
  );
}finally{
  if(previous){
    require.extensions['.ts']=previous;
  }else{
    delete require.extensions['.ts'];
  }
}

const {
  SMART_TRUST_RECEPTION:r,
  smartTrustReceptionSpawn:spawn,
  withinSmartTrustReception:within,
  moveSmartTrustReception:move,
  crossesSmartTrustReceptionExit:exit
}=interior;

test('reception spawn is within navigation bounds',()=>{
  assert.ok(within(spawn()));
});

test('camera uses calibrated floor elevation',()=>{
  assert.equal(spawn().floorHeight,.363);
  assert.ok(
    Math.abs(spawn().cameraHeight-2.053)<1e-8
  );
});

test('spawn faces inward toward reception',()=>{
  assert.equal(spawn().yaw,-Math.PI/2);
});

test('normal pedestrian movement is supported',()=>{
  const p=spawn();
  const next=move(p,.08,0);

  assert.ok(next.x>p.x);
  assert.equal(next.z,p.z);
});

test('pedestrian movement cannot cross east boundary',()=>{
  const p={x:r.maxX-.35,z:-63};

  assert.equal(move(p,.12,0).x,p.x);
});

test('pedestrian movement cannot cross lateral walls',()=>{
  const p={x:67,z:r.maxZ-.35};

  assert.equal(move(p,0,.12).z,p.z);
});

test('large movement requests are bounded',()=>{
  const p=spawn();
  const next=move(p,100,100);

  assert.ok(
    Math.hypot(next.x-p.x,next.z-p.z)
      <=r.maximumStep+1e-8
  );
});

test('invalid movement is rejected',()=>{
  const p=spawn();

  assert.deepEqual(move(p,NaN,0),p);
});

test('invalid coordinates are rejected',()=>{
  assert.equal(within({x:NaN,z:-63}),false);
  assert.equal(within({x:67,z:Infinity}),false);
});

test('outward movement activates natural exit',()=>{
  assert.ok(exit(
    {x:r.exitX+.04,z:-63},
    {x:r.exitX-.04,z:-63}
  ));
});

test('inward movement does not activate exit',()=>{
  assert.equal(exit(
    {x:r.exitX-.04,z:-63},
    {x:r.exitX+.04,z:-63}
  ),false);
});

test('parallel movement does not activate exit',()=>{
  assert.equal(exit(
    {x:r.exitX+.04,z:-63},
    {x:r.exitX+.04,z:-62.95}
  ),false);
});

test('exit outside doorway width is rejected',()=>{
  assert.equal(exit(
    {x:r.exitX+.04,z:-61.5},
    {x:r.exitX-.04,z:-61.5}
  ),false);
});

test('exit rejects teleport displacement',()=>{
  assert.equal(exit(
    {x:68,z:-63},
    {x:r.exitX-.04,z:-63}
  ),false);
});

test('natural exit works across pedestrian step sizes',()=>{
  for(const step of [.015,.03,.06,.09,.12]){
    let p=spawn();
    let exited=false;

    for(let i=0;i<500;i++){
      const next=move(p,-step,0);

      if(exit(p,next)){
        exited=true;
        break;
      }

      p=next;
    }

    assert.ok(exited,`Exit blocked at step ${step}`);
  }
});

test('blocked exterior return permits another attempt',()=>{
  const before={
    x:r.exitX+.04,
    z:-63
  };

  const after=move(before,-.08,0);

  assert.ok(exit(before,after));

  // Keep the original position when return fails.
  const retained=before;
  const retry=move(retained,-.08,0);

  assert.ok(exit(retained,retry));
});
