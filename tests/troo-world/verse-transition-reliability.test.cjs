const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');

const previous=require.extensions['.ts'];

require.extensions['.ts']=(module,filename)=>{
  module._compile(
    ts.transpileModule(
      fs.readFileSync(filename,'utf8'),
      {
        compilerOptions:{
          module:ts.ModuleKind.CommonJS,
          target:ts.ScriptTarget.ES2022
        }
      }
    ).outputText,
    filename
  );
};

const root=path.resolve(
  __dirname,'../../src/lib/troo-world'
);

const {defaultVerseLayout}=require(
  path.join(root,'verse-layout.ts')
);

const {
  verseSolids,
  moveVerseWalker,
  canWalkVerse
}=require(path.join(root,'verse-navigation.ts'));

const {
  trooIdDoorway,
  crossesTrooIdEntrance,
  crossesTrooIdExit,
  resolveTrooIdReturn
}=require(path.join(root,'verse-building-entrance.ts'));

const {
  smartTrustDoorway,
  crossesSmartTrustEntrance
}=require(path.join(root,'verse-smart-trust-entrance.ts'));

const {
  withinTrooIdReception
}=require(path.join(root,'verse-service-terminal.ts'));

if(previous){
  require.extensions['.ts']=previous;
}else{
  delete require.extensions['.ts'];
}

const frameRates=[15,20,24,30,45,60,90,120,144];

const offsets=[
  .65,.71,.8,.87,1.03,1.2,1.37,1.5
];

const lateralPositions=[-.8,-.4,0,.4,.8];

for(const [name,doorway,crosses] of [
  ['TROO ID',trooIdDoorway,crossesTrooIdEntrance],
  ['Smart Trust HQ',smartTrustDoorway,
    crossesSmartTrustEntrance]
]){

  test(name+' passes 720 collision-aware approaches',()=>{

    const layout=defaultVerseLayout();
    const solids=verseSolids(layout);
    const door=doorway(layout);

    assert.ok(door);

    const {threshold,inward,halfWidth}=door;

    let successful=0;

    for(const speed of [3.7,6.105]){
      for(const fps of frameRates){
        for(const offset of offsets){
          for(const lateral of lateralPositions){

            const step=speed*Math.min(1/fps,.05);
            const side=lateral*halfWidth;

            let position={
              x:threshold.x-inward.x*offset-
                inward.z*side,
              z:threshold.z-inward.z*offset+
                inward.x*side
            };

            assert.ok(canWalkVerse(position,solids));

            let entered=false;

            for(let frame=0;frame<300;frame++){

              const next=moveVerseWalker(
                position,
                inward.x*step,
                inward.z*step,
                solids
              );

              assert.ok(canWalkVerse(next,solids));

              if(crosses(position,next,layout)){
                entered=true;
                break;
              }

              if(
                next.x===position.x&&
                next.z===position.z
              )break;

              position=next;
            }

            assert.ok(
              entered,
              JSON.stringify({
                name,speed,fps,offset,lateral
              })
            );

            successful++;
          }
        }
      }
    }

    assert.equal(successful,720);
  });
}

test('TROO ID passes 360 collision-aware interior exits',()=>{

  const layout=defaultVerseLayout();
  const solids=verseSolids(layout);

  let successful=0;

  for(const fps of frameRates){
    for(const offset of offsets){
      for(const lateral of lateralPositions){

        const step=2.4*Math.min(1/fps,.05);

        let visitor={
          x:61.99+offset,
          z:lateral
        };

        assert.ok(
          withinTrooIdReception(visitor,layout)
        );

        let exited=false;

        for(let frame=0;frame<300;frame++){

          const nextX={
            x:visitor.x-step,
            z:visitor.z
          };

          const next={
            x:withinTrooIdReception(nextX,layout)
              ?nextX.x:visitor.x,
            z:visitor.z
          };

          assert.ok(
            withinTrooIdReception(next,layout)
          );

          if(crossesTrooIdExit(visitor,next,layout)){

            const returned=resolveTrooIdReturn(
              layout,p=>canWalkVerse(p,solids)
            );

            assert.ok(returned);
            assert.ok(canWalkVerse(returned,solids));

            exited=true;
            break;
          }

          if(next.x===visitor.x)break;

          visitor=next;
        }

        assert.ok(
          exited,
          JSON.stringify({fps,offset,lateral})
        );

        successful++;
      }
    }
  }

  assert.equal(successful,360);
});
