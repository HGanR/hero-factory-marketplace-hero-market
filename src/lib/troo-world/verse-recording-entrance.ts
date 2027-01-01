import {RADIUS,type Point} from './district-layout';
import {
 baseAsset,findPlacement,transformPoint,type VerseLayout
} from './verse-layout';

export function recordingDoorway(layout:VerseLayout){
 const asset=baseAsset('recording');
 const placement=findPlacement(layout,'recording');
 if(!asset||!placement?.enabled)return null;

 const scale=placement.scale??1;
 if(!Number.isFinite(scale)||scale<=0)return null;

 // Original studio frontage faces east at its base placement.
 const front=transformPoint({
  x:asset.bounds.maxX,z:asset.z
 },placement);

 const inside=transformPoint({
  x:asset.bounds.maxX-1,z:asset.z
 },placement);

 const length=Math.hypot(
  inside.x-front.x,inside.z-front.z
 );

 if(!Number.isFinite(length)||length<=0)return null;

 const inward={
  x:(inside.x-front.x)/length,
  z:(inside.z-front.z)/length
 };

 const threshold={
  x:front.x-inward.x*(RADIUS+.40),
  z:front.z-inward.z*(RADIUS+.40)
 };

 const halfWidth=1.2*scale-RADIUS;
 if(halfWidth<=0)return null;

 return {threshold,inward,halfWidth};
}

export function nearRecordingEntrance(
 p:Point,layout:VerseLayout
){
 if(![p.x,p.z].every(Number.isFinite))return false;
 const door=recordingDoorway(layout);
 if(!door)return false;

 const {threshold,inward,halfWidth}=door;
 const dx=p.x-threshold.x,dz=p.z-threshold.z;
 const forward=dx*inward.x+dz*inward.z;
 const lateral=-dx*inward.z+dz*inward.x;

 return forward>=-3&&forward<=.08&&
  Math.abs(lateral)<=halfWidth;
}

export function crossesRecordingEntrance(
 before:Point,after:Point,layout:VerseLayout
){
 if(![before.x,before.z,after.x,after.z]
  .every(Number.isFinite))return false;

 const door=recordingDoorway(layout);
 if(!door)return false;

 const {threshold,inward,halfWidth}=door;

 const distance=(p:Point)=>
  (p.x-threshold.x)*inward.x+
  (p.z-threshold.z)*inward.z;

 const a=distance(before),b=distance(after);

 if(a>=0||b<0||b<=a)return false;

 if(Math.hypot(
  after.x-before.x,after.z-before.z
 )>.5)return false;

 const t=-a/(b-a);
 const x=before.x+(after.x-before.x)*t;
 const z=before.z+(after.z-before.z)*t;

 const lateral=
  -(x-threshold.x)*inward.z+
   (z-threshold.z)*inward.x;

 return Math.abs(lateral)<=halfWidth;
}

function exteriorPoint(
 layout:VerseLayout,
 canOccupy:(p:Point)=>boolean,
 exiting:boolean
){
 const door=recordingDoorway(layout);
 if(!door)return null;

 const {threshold,inward,halfWidth}=door;

 for(const distance of [1.5,2,2.5,1,3]){
  for(const lateral of [0,-.4,.4,-.7,.7]){
   if(Math.abs(lateral)>halfWidth)continue;

   const p={
    x:threshold.x-inward.x*distance-inward.z*lateral,
    z:threshold.z-inward.z*distance+inward.x*lateral
   };

   if(!canOccupy(p))continue;

   return {...p,yaw:exiting
    ?Math.atan2(inward.x,inward.z)
    :Math.atan2(-inward.x,-inward.z)};
  }
 }

 return null;
}

export function recordingArrival(
 layout:VerseLayout,canOccupy:(p:Point)=>boolean
){
 return exteriorPoint(layout,canOccupy,false);
}

export function resolveRecordingReturn(
 layout:VerseLayout,canOccupy:(p:Point)=>boolean
){
 return exteriorPoint(layout,canOccupy,true);
}
