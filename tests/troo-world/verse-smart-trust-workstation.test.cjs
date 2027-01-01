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

let navigation;

try{
  navigation=require(
    '../../src/lib/troo-world/verse-smart-trust-interior.ts'
  );
}finally{
  if(original)require.extensions['.ts']=original;
  else delete require.extensions['.ts'];
}

const {
  SMART_TRUST_RECEPTION:r,
  SMART_TRUST_WORKSTATION:w,
  smartTrustReceptionSpawn,
  withinSmartTrustReception,
  withinSmartTrustWorkstationReach,
  moveSmartTrustReception,
  crossesSmartTrustReceptionExit
}=navigation;

test('workstation is inside calibrated model envelope',()=>{
  assert.ok(w.centerX+w.depth/2<=70.8);
  assert.ok(w.centerZ-w.width/2>=-65);
  assert.ok(w.centerZ+w.width/2<=-61);
});

test('pedestrian boundary remains clear of workstation',()=>{
  assert.ok(
    r.maxX<=w.centerX-w.depth/2-w.pedestrianClearance+1e-8
  );
});

test('workstation does not obstruct reception spawn',()=>{
  assert.ok(
    withinSmartTrustReception(smartTrustReceptionSpawn())
  );
});

test('workstation cannot be selected from reception spawn',()=>{
  assert.equal(
    withinSmartTrustWorkstationReach(
      smartTrustReceptionSpawn()
    ),false
  );
});

test('nearby pedestrian can intentionally select workstation',()=>{
  assert.equal(
    withinSmartTrustWorkstationReach({
      x:69,z:-63
    }),true
  );
});

test('visitor outside the reception cannot select workstation',()=>{
  assert.equal(
    withinSmartTrustWorkstationReach({
      x:71,z:-63
    }),false
  );
});

test('invalid visitor coordinates reject interaction',()=>{
  for(const x of [NaN,Infinity,-Infinity]){
    assert.equal(
      withinSmartTrustWorkstationReach({x,z:-63}),
      false
    );
  }
});

test('continuous forward walking cannot penetrate desk',()=>{
  let point={x:r.spawnX,z:r.spawnZ};

  for(let i=0;i<200;i++){
    point=moveSmartTrustReception(point,.12,0);
    assert.ok(withinSmartTrustReception(point));
  }

  assert.ok(point.x<w.centerX-w.depth/2);
  assert.ok(withinSmartTrustWorkstationReach(point));
});

test('Smart Trust passes 360 collision-aware exits',()=>{
  let completed=0;

  for(const fps of [20,24,30,40,50,60,75,120,144]){
    for(const offset of [.12,.24,.36,.48,.6,.72,.84,.96]){
      for(const lateral of [-.8,-.4,0,.4,.8]){

        let point={
          x:r.exitX+.15+offset,
          z:r.spawnZ+lateral
        };

        let exited=false;

        const step=r.walkingSpeed*
          Math.min(1/fps,.05);

        for(let i=0;i<500;i++){

          const next=moveSmartTrustReception(
            point,-step,0
          );

          if(crossesSmartTrustReceptionExit(
            point,next
          )){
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

test('workstation uses intentional input and existing service routes',()=>{
  const source=fs.readFileSync(
    'src/components/city-v2/district/VerseSmartTrustInterior.tsx',
    'utf8'
  );

  assert.match(source,/event\.type==='pointerup'/);
  assert.match(source,/movement<=6/);
  assert.match(source,/raycaster\.intersectObjects/);
  assert.match(source,/withinSmartTrustWorkstationReach\(visitor\)/);
  assert.match(source,/event\.code==='KeyE'/);
  assert.match(source,/href="\/smart-trust\/dashboard"/);
  assert.match(source,/href="\/trust-records"/);
  assert.match(source,/loaded&&!workstationOpenRef\.current/);
});
