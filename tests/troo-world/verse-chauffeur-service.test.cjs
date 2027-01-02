const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const ts=require('typescript');

const repo=path.resolve(__dirname,'../..');

test('actual Camille and Imperial complete passenger service',async t=>{
 const THREE=await import('three');

 const originalLoad=Module._load;
 const originalExtension=require.extensions['.ts'];
 const originalFetch=globalThis.fetch;

 let fleet;

 // Keep GLTFLoader and application code on the same Three.js
 // module instance.
 Module._load=function(request,...args){
  if(request==='three')return THREE;

  return originalLoad.call(this,request,...args);
 };

 require.extensions['.ts']=(module,file)=>{
  const source=fs.readFileSync(file,'utf8');

  const compiled=ts.transpileModule(source,{
   compilerOptions:{
    module:ts.ModuleKind.CommonJS,
    target:ts.ScriptTarget.ES2022,
    esModuleInterop:true
   }
  }).outputText;

  module._compile(compiled,file);
 };

 // Browser-only graphics APIs are mocked. Actual geometry,
 // skeletal animation, doors and runtime controllers are retained.
 globalThis.self=globalThis;

 globalThis.createImageBitmap=async()=>({
  width:1024,
  height:1024,
  close(){}
 });

 if(typeof globalThis.ProgressEvent==='undefined'){
  globalThis.ProgressEvent=class extends Event{
   constructor(type,options={}){
    super(type);
    this.lengthComputable=Boolean(options.lengthComputable);
    this.loaded=options.loaded??0;
    this.total=options.total??0;
   }
  };
 }

 function canvas(){
  const element={
   width:1024,
   height:512,
   style:{}
  };

  const context=new Proxy({
   canvas:element,

   measureText(text){
    return {width:String(text).length*10};
   },

   createLinearGradient(){
    return {addColorStop(){}};
   },

   createRadialGradient(){
    return {addColorStop(){}};
   },

   getImageData(){
    return {
     data:new Uint8ClampedArray(4),
     width:1,height:1
    };
   }
  },{
   get(target,key){
    if(key in target)return target[key];
    return ()=>{};
   },

   set(target,key,value){
    target[key]=value;
    return true;
   }
  });

  element.getContext=()=>context;

  return element;
 }

 globalThis.document={
  createElement(type){
   assert.equal(type,'canvas');
   return canvas();
  }
 };

 const assets=new Map([
  [
   '/troo-verse/chauffeur/camille-chauffeur.glb',
   'public/troo-verse/chauffeur/camille-chauffeur.glb'
  ],
  [
   '/troo-verse/vehicles/troo-imperial-chauffeur.glb',
   'public/troo-verse/vehicles/troo-imperial-chauffeur.glb'
  ],
  [
   '/troo-verse/vehicles/troo-imperial-v2.glb',
   'public/troo-verse/vehicles/troo-imperial-v2.glb'
  ]
 ]);

 const loaded=new Set();

 globalThis.fetch=async(input,options)=>{
  const url=typeof input==='string'
   ?input
   :input instanceof URL
    ?input.href
    :input.url;

  if(url.startsWith('blob:')||url.startsWith('data:'))
   return originalFetch(input,options);

  const pathname=url.startsWith('/')
   ?url
   :new URL(url).pathname;

  const file=assets.get(pathname);

  assert.ok(file,'Unexpected asset request: '+url);

  const bytes=fs.readFileSync(path.join(repo,file));

  loaded.add(pathname);

  return new Response(bytes,{
   headers:{
    'content-type':'model/gltf-binary',
    'content-length':String(bytes.length)
   }
  });
 };

 const world=path.join(repo,'src/lib/troo-world');

 const district=path.join(
  repo,'src/components/city-v2/district'
 );

 try{
  const {attachTrooImperial}=require(
   path.join(district,'troo-imperial-scene.ts')
  );

  const {createChauffeurDoorService}=require(
   path.join(district,'verse-chauffeur-service.ts')
  );

  const {planChauffeurWalking}=require(
   path.join(world,'verse-chauffeur-walking.ts')
  );

  const {
   beginChauffeurDestination,
   stepChauffeurDispatch
  }=require(
   path.join(world,'verse-chauffeur-dispatch.ts')
  );

  const {
   DRIVE_START,
   canDriveAt,
   vehicleBoardingPoint
  }=require(
   path.join(world,'verse-vehicle.ts')
  );

  const {defaultVerseLayout}=require(
   path.join(world,'verse-layout.ts')
  );

  const {
   canWalkVerse,
   verseSolids,
   verseWalkingHeight
  }=require(
   path.join(world,'verse-navigation.ts')
  );

  const layout=defaultVerseLayout();

  const start={
   ...DRIVE_START,
   speed:0,
   steer:0
  };

  const scene=new THREE.Scene();

  fleet=await attachTrooImperial(
   scene,start,new AbortController().signal
  );

  const driver=fleet.chauffeur;
  const doors=fleet.imperialDoors;

  assert.ok(driver,'Actual Camille driver unavailable.');
  assert.ok(doors,'Articulated Imperial doors unavailable.');

  assert.ok(loaded.has(
   '/troo-verse/chauffeur/camille-chauffeur.glb'
  ));

  assert.ok(loaded.has(
   '/troo-verse/vehicles/troo-imperial-chauffeur.glb'
  ));

  assert.ok(driver.seat(start));
  assert.ok(driver.isSeated());
  assert.ok(doors.allClosed());

  assert.equal(fleet.chauffeurReady?.(),true);

  console.log('PASS: Actual Camille and Imperial loaded.');
  console.log('PASS: Verified chauffeur readiness available.');

  const solids=verseSolids(layout);
  const clear=point=>canWalkVerse(point,solids);
  const height=point=>verseWalkingHeight(point,layout);

  const local=(car,x,z)=>({
   x:car.x+x*Math.cos(car.yaw)+z*Math.sin(car.yaw),
   z:car.z-x*Math.sin(car.yaw)+z*Math.cos(car.yaw)
  });

  const preferred=vehicleBoardingPoint(start,layout,[]);

  const candidates=[
   ...(preferred?[preferred]:[]),
   local(start,-2.53,-.85),
   local(start,2.53,-.85)
  ];

  let pickupPlan=null;

  for(const point of candidates){
   pickupPlan=planChauffeurWalking(
    start,point,clear
   );

   if(pickupPlan)break;
  }

  assert.ok(
   pickupPlan,
   'No physical pickup service clearance at fixture.'
  );

  const pickupState={
   phase:'parked-pickup',
   request:42,
   pickup:pickupPlan.passengerBoarding,
   stop:{x:start.x,z:start.z},
   passengerOnboard:false
  };

  const pickup=createChauffeurDoorService(
   pickupState,pickupPlan,driver,doors
  );

  assert.ok(pickup);

  function until(service,phase,car,clearance=clear){
   let steps=0;

   while(service.phase()!==phase&&steps++<3000){
    service.tick(car,.02,clearance,height);

    assert.notEqual(
     service.phase(),'blocked',
     'Physical door service became obstructed.'
    );
   }

   assert.equal(
    service.phase(),phase,
    'Expected physical service phase was not reached.'
   );

   return steps;
  }

  await t.test(
   'blocked driver exit resumes without moving the character to a new position',
   ()=>{
    until(pickup,'exiting-driver',start);

    pickup.tick(start,.02,clear,height);

    const before=driver.root.position.clone();

    pickup.tick(start,.02,()=>false,height);

    assert.equal(pickup.phase(),'blocked');
    assert.equal(driver.transferStatus(),'blocked');

    assert.ok(
     driver.root.position.distanceTo(before)<.001
    );

    assert.equal(fleet.chauffeurReady?.(),false);

    assert.equal(
     pickup.resume(start,()=>false),false
    );

    assert.ok(pickup.resume(start,clear));

    assert.equal(
     pickup.phase(),'exiting-driver'
    );

    assert.ok(
     driver.root.position.distanceTo(before)<.001
    );
   }
  );

  await t.test(
   'blocked walking resumes from the actual interrupted position',
   ()=>{
    until(pickup,'walking-outbound',start);

    pickup.tick(start,.02,clear,height);

    const before=driver.root.position.clone();

    pickup.tick(start,.02,()=>false,height);

    assert.equal(pickup.phase(),'blocked');

    assert.ok(
     driver.root.position.distanceTo(before)<.001
    );

    assert.equal(
     pickup.resume(start,()=>false),false
    );

    assert.ok(pickup.resume(start,clear));

    assert.equal(
     pickup.phase(),'walking-outbound'
    );

    assert.ok(
     driver.root.position.distanceTo(before)<.001
    );
   }
  );

  await t.test(
   'Camille exits the actual driver seat and opens a rear door',
   ()=>{
    assert.equal(
     pickup.canBoard(start,pickupPlan.passengerBoarding),
     false
    );

    until(pickup,'awaiting-passenger',start);

    assert.equal(
     pickup.lifecycle().phase,'awaiting-passenger'
    );

    assert.equal(driver.isSeated(),false);
    assert.equal(fleet.chauffeurReady?.(),false);

    assert.ok(
     doors.isAt(pickupPlan.passengerDoor,true)
    );

    assert.ok(
     pickup.canBoard(
      start,pickupPlan.passengerBoarding
     )
    );

    assert.equal(
     pickup.canBoard(
      start,{x:start.x+20,z:start.z+20}
     ),
     false
    );
   }
  );

  await t.test(
   'Camille waits for verified passenger boarding',
   ()=>{
    for(let i=0;i<100;i++){
     pickup.tick(start,.02,clear,height);
    }

    assert.equal(
     pickup.phase(),'awaiting-passenger'
    );

    assert.equal(
     pickup.confirmPassenger(
      999,start,true,true
     ),
     false
    );

    assert.equal(
     pickup.confirmPassenger(
      42,start,true,false
     ),
     false
    );

    assert.equal(
     pickup.lifecycle().passengerOnboard,false
    );

    assert.ok(
     pickup.confirmPassenger(
      42,start,true,true
     )
    );
   }
  );

  await t.test(
   'Camille closes passenger door, walks back, and reseats',
   ()=>{
    until(pickup,'done',start);

    assert.ok(driver.isSeated());
    assert.ok(doors.allClosed());

    assert.equal(
     pickup.lifecycle().phase,'awaiting-destination'
    );

    assert.equal(
     pickup.lifecycle().passengerOnboard,true
    );
   }
  );

  const occupied={
   lifecycle:pickup.lifecycle(),
   car:start,
   legs:[],
   index:0,
   progress:{
    index:0,offset:0,speed:0,
    remaining:0,status:'arrived'
   },
   boarding:pickupPlan.passengerBoarding,
   service:pickupPlan,
   visitor:pickupPlan.passengerBoarding,
   walkingDistance:0
  };

  let journey=beginChauffeurDestination(
   occupied,'airport',layout,[]
  );

  assert.ok(journey,'Airport destination unavailable.');

  await t.test(
   'Camille remains seated throughout the actual passenger route',
   ()=>{
    let distance=0;
    let steps=0;

    while(
     journey.lifecycle.phase==='driving-destination'&&
     steps++<20000
    ){
     const previous=journey.car;

     journey=stepChauffeurDispatch(
      journey,.05,[]
     );

     fleet.pose(journey.car,.05);

     const movement=Math.hypot(
      journey.car.x-previous.x,
      journey.car.z-previous.z
     );

     assert.ok(movement<.7);
     assert.ok(canDriveAt(journey.car,[],[]));
     assert.ok(driver.isSeated());
     assert.ok(doors.allClosed());

     distance+=movement;
    }

    assert.equal(
     journey.lifecycle.phase,'parked-destination'
    );

    assert.equal(journey.car.speed,0);
    assert.ok(journey.lifecycle.passengerOnboard);

    console.log(
     'Actual passenger journey:',
     distance.toFixed(1),'m;',
     steps,'steps'
    );
   }
  );

  const dropoffPlan=planChauffeurWalking(
   journey.car,journey.boarding,clear
  );

  assert.ok(dropoffPlan);

  const dropoff=createChauffeurDoorService(
   journey.lifecycle,
   dropoffPlan,
   driver,
   doors
  );

  assert.ok(dropoff);

  await t.test(
   'Camille opens the rear passenger door at the actual destination',
   ()=>{
    assert.equal(
     dropoff.canExit(journey.car),false
    );

    until(
     dropoff,'awaiting-passenger',
     journey.car
    );

    assert.equal(
     dropoff.lifecycle().phase,'awaiting-exit'
    );

    assert.ok(dropoff.canExit(journey.car));

    assert.equal(
     dropoff.canExit({
      ...journey.car,speed:2
     }),
     false
    );

    assert.ok(
     doors.isAt(dropoffPlan.passengerDoor,true)
    );

    assert.ok(
     clear(dropoffPlan.passengerBoarding)
    );
   }
  );

  await t.test(
   'Camille waits for the passenger to exit and clear the door',
   ()=>{
    assert.equal(
     dropoff.confirmPassenger(
      42,journey.car,false,false
     ),false
    );

    assert.ok(
     dropoff.confirmPassenger(
      42,journey.car,false,true
     )
    );

    for(let i=0;i<100;i++){
     dropoff.tick(
      journey.car,.02,()=>false,height
     );
    }

    assert.equal(
     dropoff.phase(),'closing-passenger'
    );

    assert.ok(
     doors.isAt(dropoffPlan.passengerDoor,true)
    );

    assert.equal(
     dropoff.lifecycle().passengerOnboard,false
    );
   }
  );

  await t.test(
   'Camille completes drop-off and returns to the sealed driver cabin',
   ()=>{
    until(dropoff,'done',journey.car);

    assert.equal(
     dropoff.lifecycle().phase,'complete'
    );

    assert.equal(
     dropoff.lifecycle().passengerOnboard,false
    );

    assert.ok(driver.isSeated());
    assert.ok(doors.allClosed());

    assert.equal(fleet.chauffeurReady?.(),true);

    console.log(
     'PASS: Complete physical chauffeur journey.'
    );
   }
  );

 }finally{
  fleet?.dispose();

  Module._load=originalLoad;
  globalThis.fetch=originalFetch;

  if(originalExtension)
   require.extensions['.ts']=originalExtension;
  else
   delete require.extensions['.ts'];
 }
});
