import * as THREE from 'three';
import type {VehicleState} from '../../../lib/troo-world/verse-vehicle';
import type {Point} from '../../../lib/troo-world/district-layout';
import {
 imperialServicePoint,type ChauffeurWalk
} from '../../../lib/troo-world/verse-chauffeur-walking';
import type {ImperialDoorController} from './troo-imperial-doors';
import type {CamilleCharacter} from './verse-chauffeur-character';
import {drivingRig} from './verse-driver-pose';

type BonePose={
 bone:THREE.Bone;
 position:THREE.Vector3;
 quaternion:THREE.Quaternion;
 scale:THREE.Vector3;
};

type Frame={
 point:THREE.Vector3;
 blend:number;
 yaw:number;
};

type Clearance=(point:Point)=>boolean;

type TransferStatus='idle'|'moving'|'arrived'|'blocked';

type Transfer={
 direction:'exit'|'entry';
 car:VehicleState;
 frames:Frame[];
 seated:BonePose[];
 standing:BonePose[];
 index:number;
 offset:number;
};

const finite=(state:VehicleState)=>
 [state.x,state.z,state.yaw,state.speed,state.steer]
  .every(Number.isFinite);

const stopped=(state:VehicleState)=>
 finite(state)&&Math.abs(state.speed)<.25;

const yawDelta=(a:number,b:number)=>
 Math.atan2(Math.sin(b-a),Math.cos(b-a));

function clearSegment(
 from:THREE.Vector3,
 to:THREE.Vector3,
 clear:Clearance
){
 const length=from.distanceTo(to);
 const samples=Math.max(1,Math.ceil(length/.06));

 for(let i=0;i<=samples;i++){
  const p=from.clone().lerp(to,i/samples);
  if(!clear({x:p.x,z:p.z}))return false;
 }

 return true;
}

export function createCamilleDriver(character:CamilleCharacter){
 if(!character.prepareSkeletalPose())
  throw Error('Camille driver rig unavailable.');

 const rig=drivingRig(
  character.model,character.root,'imperial'
 );

 if(!rig.supported)
  throw Error('Camille driver skeleton unsupported.');

 const bones:THREE.Bone[]=[];

 character.model.traverse(object=>{
  const bone=object as THREE.Bone;
  if(bone.isBone)bones.push(bone);
 });

 const root=character.root;

 const capture=():BonePose[]=>bones.map(bone=>({
  bone,
  position:bone.position.clone(),
  quaternion:bone.quaternion.clone(),
  scale:bone.scale.clone()
 }));

 function blendBones(a:BonePose[],b:BonePose[],t:number){
  for(let i=0;i<a.length;i++){
   const start=a[i],end=b[i];

   start.bone.position.lerpVectors(
    start.position,end.position,t
   );

   start.bone.quaternion.slerpQuaternions(
    start.quaternion,end.quaternion,t
   );

   start.bone.scale.lerpVectors(
    start.scale,end.scale,t
   );
  }

  root.updateWorldMatrix(true,true);
 }

 let seated=false;
 let disposed=false;
 let transfer:Transfer|null=null;
 let transferStatus:TransferStatus='idle';

 character.stand();
 root.visible=false;

 function follow(state:VehicleState){
  if(disposed||!seated||transfer||!finite(state))
   return false;

  // Retain Camille's full appearance for the rear passenger.
  return rig.pose(
   state.x,state.z,state.yaw,state.steer,false
  );
 }

 function beginTransfer(
  direction:'exit'|'entry',
  state:VehicleState,
  doors:ImperialDoorController,
  hold:Point,
  groundY:number,
  clear:Clearance
 ){
  if(disposed||transfer||!stopped(state)||
     !doors.isAt('FL',true)||
     ![hold.x,hold.z,groundY].every(Number.isFinite))
   return false;

  if(direction==='exit'&&!seated)return false;
  if(direction==='entry'&&(seated||!root.visible))return false;

  const expectedHold=imperialServicePoint(
   state,1.65,-.68
  );

  if(Math.hypot(
   hold.x-expectedHold.x,hold.z-expectedHold.z
  )>.05)return false;

  if(direction==='entry'&&Math.hypot(
   root.position.x-hold.x,
   root.position.z-hold.z
  )>.05)return false;

  const originalPosition=root.position.clone();
  const originalYaw=root.rotation.y;
  const originalBones=capture();

  // Capture the authentic seated and standing skeletal poses.
  if(!character.prepareSkeletalPose())return false;

  if(!rig.pose(
   state.x,state.z,state.yaw,state.steer,false
  ))return false;

  const seatPosition=root.position.clone();
  const seatedPose=capture();

  character.stand();

  const standingPose=capture();

  const point=(x:number,y:number,z:number)=>{
   const p=imperialServicePoint(state,x,z);
   return new THREE.Vector3(p.x,y,p.z);
  };

  let frames:Frame[]=[
   {
    point:seatPosition,
    blend:0,
    yaw:state.yaw
   },
   {
    point:point(.91,seatPosition.y,.13),
    blend:0,
    yaw:state.yaw
   },
   {
    point:point(1.32,seatPosition.y,-.05),
    blend:0,
    yaw:state.yaw
   },
   {
    point:point(1.65,groundY,-.28),
    blend:1,
    yaw:state.yaw+Math.PI
   },
   {
    point:new THREE.Vector3(hold.x,groundY,hold.z),
    blend:1,
    yaw:state.yaw+Math.PI
   }
  ];

  if(direction==='entry'){
   frames=frames.reverse().map(frame=>({
    ...frame,yaw:state.yaw
   }));
   frames[0].point=originalPosition.clone();
   frames[0].yaw=originalYaw;
  }

  const validPath=frames.slice(1).every((frame,i)=>
   clearSegment(frames[i].point,frame.point,clear)
  );

  if(!validPath){
   root.position.copy(originalPosition);
   root.rotation.y=originalYaw;

   blendBones(originalBones,originalBones,0);

   return false;
  }

  seated=false;

  transfer={
   direction,
   car:{...state},
   frames,
   seated:seatedPose,
   standing:standingPose,
   index:0,
   offset:0
  };

  transferStatus='moving';

  root.position.copy(frames[0].point);
  root.rotation.y=frames[0].yaw;

  blendBones(
   seatedPose,standingPose,frames[0].blend
  );

  root.visible=true;

  return true;
 }

 function stepTransfer(
  state:VehicleState,
  doors:ImperialDoorController,
  dt:number,
  clear:Clearance
 ):TransferStatus{

  if(!transfer||transferStatus!=='moving')
   return transferStatus;

  if(disposed||!stopped(state)||
     !doors.isAt('FL',true)||
     Math.hypot(
      state.x-transfer.car.x,
      state.z-transfer.car.z
     )>.025||
     Math.abs(yawDelta(
      transfer.car.yaw,state.yaw
     ))>.01){

   transferStatus='blocked';
   return transferStatus;
  }

  if(!Number.isFinite(dt)||dt<=0||dt>.1)
   return transferStatus;

  let budget=.75*dt;

  while(budget>1e-8&&
        transfer.index<transfer.frames.length-1){

   const a=transfer.frames[transfer.index];
   const b=transfer.frames[transfer.index+1];

   const length=a.point.distanceTo(b.point);

   if(length<1e-8){
    transfer.index++;
    transfer.offset=0;
    continue;
   }

   const step=Math.min(
    budget,length-transfer.offset
   );

   const nextOffset=transfer.offset+step;
   const t=Math.min(1,nextOffset/length);
   const next=a.point.clone().lerp(b.point,t);

   if(!clearSegment(root.position,next,clear)){
    transferStatus='blocked';
    return transferStatus;
   }

   root.position.copy(next);

   root.rotation.y=
    a.yaw+yawDelta(a.yaw,b.yaw)*t;

   blendBones(
    transfer.seated,
    transfer.standing,
    a.blend+(b.blend-a.blend)*t
   );

   transfer.offset=nextOffset;
   budget-=step;

   if(t>=1-1e-8){
    transfer.index++;
    transfer.offset=0;
   }
  }

  if(transfer.index>=transfer.frames.length-1){
   const direction=transfer.direction;

   transfer=null;
   transferStatus='arrived';

   character.prepareSkeletalPose();

   if(direction==='entry'){
    seated=true;
    follow(state);
   }else{
    seated=false;
    character.stand();
    root.visible=true;
   }
  }

  return transferStatus;
 }

 function resumeTransfer(
  state:VehicleState,
  doors:ImperialDoorController,
  clear:Clearance
 ){
  if(disposed||!transfer||
     (transferStatus!=='blocked'&&
      transferStatus!=='moving')||
     !stopped(state)||
     !doors.isAt('FL',true)||
     Math.hypot(
      state.x-transfer.car.x,
      state.z-transfer.car.z
     )>.025||
     Math.abs(yawDelta(
      transfer.car.yaw,state.yaw
     ))>.01)
   return false;

  const a=transfer.frames[transfer.index];
  const b=transfer.frames[transfer.index+1];

  if(!a||!b)return false;

  const length=a.point.distanceTo(b.point);

  const expected=length>1e-8
   ?a.point.clone().lerp(
     b.point,transfer.offset/length
    )
   :a.point.clone();

  // Never snap a displaced character back to the door.
  if(root.position.distanceTo(expected)>.025)
   return false;

  const next=length>1e-8
   ?a.point.clone().lerp(
     b.point,
     Math.min(1,(transfer.offset+.06)/length)
    )
   :b.point.clone();

  if(!clearSegment(root.position,next,clear))
   return false;

  transferStatus='moving';

  return true;
 }

 function applyWalking(
  walk:ChauffeurWalk,
  dt:number,
  groundY:number
 ){
  if(disposed||seated||transfer||
     !Number.isFinite(dt)||dt<=0||dt>.1||
     ![
      walk.position.x,walk.position.z,
      walk.heading,walk.speed,groundY
     ].every(Number.isFinite))return false;

  const distance=Math.hypot(
   root.position.x-walk.position.x,
   root.position.z-walk.position.z
  );

  // The controller cannot move the rendered character
  // farther than the validated physical walking step.
  if(distance>1.35*dt+.02||
     Math.abs(groundY-root.position.y)>.2)
   return false;

  root.position.set(
   walk.position.x,groundY,walk.position.z
  );

  root.rotation.y=walk.heading;
  root.visible=true;

  if(walk.speed>.05&&walk.status==='walking')
   character.walk(dt,walk.speed);
  else character.stand();

  root.updateWorldMatrix(true,true);

  return true;
 }

 return {
  root,
  character,

  seat(state:VehicleState){
   if(disposed||transfer||!finite(state))return false;
   if(seated)return follow(state);
   if(!stopped(state))return false;

   if(!character.prepareSkeletalPose())return false;

   seated=true;

   if(!follow(state)){
    seated=false;
    character.stand();
    root.visible=false;
    return false;
   }

   return true;
  },

  follow,
  beginTransfer,
  stepTransfer,
  resumeTransfer,
  applyWalking,

  transferStatus(){
   return transferStatus;
  },

  isSeated(){
   return seated;
  },

  hide(){
   if(disposed)return;

   seated=false;
   transfer=null;
   transferStatus='idle';

   rig.restore();
   character.prepareSkeletalPose();
   character.stand();

   root.visible=false;
  },

  dispose(){
   if(disposed)return;
   disposed=true;
   seated=false;
   transfer=null;

   character.dispose();
  }
 };
}

export type CamilleDriver=
 ReturnType<typeof createCamilleDriver>;
