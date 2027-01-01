const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {clipForMotion,defaultAvatar,walkingMotion,MAX_WALKING_AVATAR_BYTES}=require('../../src/lib/troo-world/verse-avatar-motion.ts');
const read=p=>fs.readFileSync(p,'utf8');
test('only a single available finalized character is automatically selected',()=>{
 const saint={id:'saint',name:'Saint',byteLength:5670000};
 assert.equal(defaultAvatar([saint]),'saint');
 assert.equal(defaultAvatar([]),'');
 assert.equal(defaultAvatar([saint,{...saint,id:'other'}]),'');
 assert.equal(defaultAvatar([{...saint,byteLength:MAX_WALKING_AVATAR_BYTES+1}]),'');
});
test('locomotion prefers named clips and does not assume unrelated animations are walking',()=>{
 const names=['Wave','Idle','Walking','Run'];
 assert.equal(clipForMotion(names,'idle'),1);
 assert.equal(clipForMotion(names,'walk'),2);
 assert.equal(clipForMotion(names,'run'),3);
 assert.equal(clipForMotion(['Idle','Walk'],'run'),1);
 assert.equal(clipForMotion(['Wave'],'walk'),-1);
 assert.equal(clipForMotion(['Walk'],'idle'),-1);
});
test('only successful pedestrian displacement activates locomotion and heading follows travel',()=>{
 assert.deepEqual(walkingMotion({x:0,z:0},{x:0,z:0},1,true),{heading:1,motion:'idle'});
 assert.equal(walkingMotion({x:0,z:0},{x:0,z:-1},0,false).motion,'walk');
 assert.equal(walkingMotion({x:0,z:0},{x:0,z:-1},0,true).motion,'run');
 assert.ok(Math.abs(walkingMotion({x:0,z:0},{x:1,z:0},0,false).heading+Math.PI/2)<.000001);
});
test('catalog is private, owner-only and never exposes stored Blob paths',()=>{
 const route=read('src/app/api/troo-world/avatar-catalog/route.ts');
 assert.match(route,/getAuthedUserId\(\)/);
 assert.match(route,/activeAccount\(userId\)/);
 assert.match(route,/productGrants\(userId\)/);
 assert.match(route,/c\.userId=a\.userId WHERE a\.userId=/);
 assert.match(route,/private, no-store/);
 assert.doesNotMatch(route,/blobPath|export async function (POST|PUT|DELETE)|ensureAgentTables/);
});
test('third-person scene uses the same private verified GLB endpoint and disposes on mode or character changes',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 const model=read('src/components/city-v2/district/verse-player-avatar.ts');
 const page=read('src/app/troo-verse/page.tsx');
 assert.match(model,/\/api\/app\/agents\/.*\/character\/model/);
 assert.match(model,/inspectCharacterGlb\(bytes\)/);
 assert.match(model,/new THREE\.AnimationMixer/);
 assert.match(w,/syncAvatar\(!inFlight&&!inVehicle&&!entering&&modeRef.current==='third'/);
 assert.match(w,/avatarAbort\?\.abort\(\);avatar\?\.dispose\(\)/);
 assert.match(w,/walkingMotion\(before,position,yaw,pedestrianRunning\)/);
 assert.match(page,/canEdit=\{false\}/);
});
test('restored private character model verifies byte length and digest before streaming',()=>{
 const route=read('src/app/api/app/agents/[id]/character/model/route.ts');
 assert.match(route,/c\.userId=\$\{userId\}/);
 assert.match(route,/offset!==bytes.length/);
 assert.match(route,/digest\("hex"\)!==row.sha256/);
 assert.ok(route.indexOf('digest("hex")!==row.sha256')<route.indexOf('new ReadableStream'));
 assert.match(route,/new Response\(stream/);
});

test('avatar catalog effect dependencies are initialized before first render',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 const effect=w.indexOf('},[mode,travelOpen,avatarOpen,avatarCatalogRevision]);');
 assert.ok(effect>=0,'avatar catalog dependencies must exist');
 for(const declaration of ['[mode,setMode]=useState','[travelOpen,setTravelOpen]=useState','[avatarOpen,setAvatarOpen]=useState','[avatarCatalogRevision,setAvatarCatalogRevision]=useState']){
  const start=w.indexOf(declaration);
  assert.ok(start>=0&&start<effect,declaration+' must precede eager effect dependency evaluation');
 }
});

test('provider size metadata cannot reject an otherwise integrity-verified stream',()=>{
 const route=read('src/app/api/app/agents/[id]/character/model/route.ts');
 assert.match(route,/Number\.isSafeInteger\(expectedBytes\)/);
 assert.match(route,/expectedBytes>MAX_CHARACTER_BYTES/);
 assert.match(route,/get\(row\.blobPath,\{access:"private",token,useCache:false\}\)/);
 assert.match(route,/if\(blob\.blob\.size!==expectedBytes\)console\.warn/);
 assert.match(route,/new Uint8Array\(expectedBytes\)/);
 assert.match(route,/offset\+value\.byteLength>bytes\.length/);
 assert.ok(route.indexOf('Number.isSafeInteger(expectedBytes)')<route.indexOf('await get(row.blobPath'));
});

test('SUV retains its authentic cabin and adds opaque interior trim to hinged doors',()=>{
 const fleet=read('src/components/city-v2/district/vehicle-fleet.ts');
 assert.match(fleet,/doorNames=\/\^\(DoorPanel\|RearDoorPanel\|DoorR1\|DoorR2\)/);
 assert.match(fleet,/liner\.side=THREE\.DoubleSide/);
 assert.match(fleet,/doorTrim\(frontHinge,1,-\.53,-\.045\)/);
 assert.match(fleet,/doorTrim\(rearHinge,1,-\.52,-\.045\)/);
 assert.match(fleet,/SUV opaque inner door liner/);
 assert.match(fleet,/SUV interior door handle/);
 assert.match(fleet,/cockpitWheel\.rotation\.z=state\.steer\*1\.6/);
});
test('driver pose uses the selected private character and restores the normal walking rig',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 const avatar=read('src/components/city-v2/district/verse-player-avatar.ts');
 const driver=read('src/components/city-v2/district/verse-driver-pose.ts');
 assert.match(w,/avatar\.drive\(vehicle\.x,vehicle\.z,vehicle\.yaw,vehicle\.steer,cockpitRef\.current\)/);
 assert.match(driver,/root\.position\.add\(car\(\.4,\.82,\.14\)\.sub\(world\(hips\)\)\)/);
 assert.match(driver,/const angle=steer\*1\.6/);
 assert.match(avatar,/driver\.restore\(\);driving=false/);
 assert.match(driver,/if\(!supported\|\|!hips\|\|!head\)return false/);
 assert.match(w,/chooseMode\(modeRef\.current==='third'\?'third':'first'\)/);
});
test('proximity and occupied vehicle actions delegate to the existing guarded entry and exit paths',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 const page=read('src/app/troo-verse/page.tsx');
 assert.match(w,/nearSUV=.*canEnterVehicle\(view,car,true\)/);
 assert.match(w,/nearAircraft=.*nearTarget==='helicopter'/);
 assert.match(w,/quickVehicle=driving\?'exit-suv':flying\?'exit-helicopter'/);
 assert.match(w,/quickVehicle==='enter-suv'\)enterCar\.current\(\)/);
 assert.match(w,/quickVehicle==='enter-helicopter'\)enterHeli\.current\(\)/);
 assert.match(w,/quickVehicle==='exit-suv'\)leaveCar\.current\(\)/);
 assert.match(w,/else leaveHeli\.current\(\)/);
 assert.match(w,/if\(!await confirmOperation\(\)\)/);
 assert.match(w,/const spot=garageScene&&garageContains\(vehicle\)\?garageExitPoint\(vehicle,p=>canWalkVerse\(p,walkSolids\(\)\)\):vehicleExit\(vehicle,layout,memberRoadObstacles\(\)\)/);
 assert.match(w,/const spot=helicopterExit\(helicopter,terrain.solids,terrain\)/);
 assert.match(w,/aria-label="Directional pad"/);
 assert.match(w,/aria-label="Graphics settings"/);
 assert.doesNotMatch(page,/Return to TROO Town|<header/);
 assert.match(page,/canEdit=\{false\}/);
});


test('dedicated avatar selector is available independently of Travel',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 assert.ok(w.includes('aria-label="Choose your Agency avatar"'));
 assert.ok(w.includes("showPanel('avatar')"));
 assert.ok(w.includes('!travelOpen&&!avatarOpen'));
 assert.ok(w.includes('Refresh characters'));
 assert.ok(w.includes("if(e.target.value)chooseMode('third')"));
 assert.ok(w.includes("avatarOpen?'right-2 top-14'"));
});

test('dashboard world card contains both TROO Town and TROO-VERSE',()=>{
 const w=read('src/components/dashboard/DashboardMissionControl.tsx');
 const town=w.indexOf('href="/troo-town"');
 const verse=w.indexOf('href="/troo-verse"');
 const agency=w.indexOf('href="/app/agents"');
 assert.ok(town>=0 && verse>town && agency>verse);
 assert.ok(w.includes('TROO-VERSE'));
});


test('pedestrian controller drives avatar animation and elevation',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 assert.ok(w.includes('stepPedestrianMotion(pedestrian,'));
 assert.ok(w.includes('WALK_SPEED*step.speedMultiplier*dt'));
 assert.ok(w.includes('walkingElevation(position)+pedestrian.height'));
 assert.ok(w.includes("pedestrianAirborne?'jump':motion"));
 assert.ok(w.includes('p=>walkingElevation(p)+pedestrian.height'));
 assert.ok(w.includes("runHeld:keys.has('r')||runRequest.current"));
 assert.ok(w.includes("shiftHeld:keys.has('shift')"));
 assert.ok(w.includes("jumpHeld:keys.has(' ')||jumpRequest.current"));
});

test('airborne visitor cannot enter buildings or board vehicles',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 assert.ok(w.includes('interiorOpenRef.current||pedestrianAirborneRef.current'));
 assert.ok(w.includes('enterCar.current=()=>{if(pedestrianAirborne||'));
 assert.ok(w.includes('enterHeli.current=()=>{if(pedestrianAirborne||'));
 assert.equal((w.match(/!walkingRoof&&!pedestrianAirborne&&/g)||[]).length,6);

 // Native Recording Studio adds a sixth protected entrance.
 const recording=w.match(/const crossedRecording=([\s\S]*?);/);
 assert.ok(recording,'Recording Studio doorway must be connected');
 assert.ok(recording[1].includes('!walkingRoof&&!pedestrianAirborne&&'));
 assert.ok(recording[1].includes('!firstFrame'));
 assert.ok(recording[1].includes('!interiorOpenRef.current'));
 assert.ok(recording[1].includes('!watchActiveRef.current'));
 assert.ok(recording[1].includes('crossesRecordingEntrance(position,next,layout)'));
});

test('mobile sprint and dedicated jump controls remain connected',()=>{
 const w=read('src/components/city-v2/district/DistrictWalkthrough.tsx');
 assert.ok(w.includes("touchMovement.current.has('arrowup')"));
 assert.ok(w.includes("touchMovement.current.has('arrowdown')"));
 assert.ok(w.includes('touchMovement.current.delete(key)'));
 assert.ok(w.includes('aria-label="Jump"'));
 assert.ok(w.includes('jumpRequest.current=true;wake.current()'));
});
