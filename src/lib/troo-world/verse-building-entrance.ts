import {RADIUS,type Point} from './district-layout';
import {
  baseAsset,
  findPlacement,
  transformPoint,
  type VerseLayout
} from './verse-layout';
import {
  TROO_ID_TERMINAL,
  TROO_ID_RECEPTION_CORRIDOR
} from './verse-service-terminal';

export function trooIdDoorway(layout:VerseLayout){
  const placement=findPlacement(layout,'sovereign');
  const asset=baseAsset('sovereign');

  if(!asset||!placement?.enabled||
     (placement.scale??1)!==1)return null;

  const z=TROO_ID_TERMINAL.entrance.z;

  const threshold=transformPoint({
    x:asset.bounds.minX-RADIUS-.08,z
  },placement);

  const inwardPoint=transformPoint({
    x:asset.bounds.minX-RADIUS+.92,z
  },placement);

  const inward={
    x:inwardPoint.x-threshold.x,
    z:inwardPoint.z-threshold.z
  };

  const exit=transformPoint(
    TROO_ID_TERMINAL.exit,placement
  );

  const halfWidth=Math.min(
    z-TROO_ID_RECEPTION_CORRIDOR.minZ,
    TROO_ID_RECEPTION_CORRIDOR.maxZ-z
  )-RADIUS;

  return {threshold,inward,exit,halfWidth};
}

export function crossesTrooIdEntrance(
  before:Point,
  after:Point,
  layout:VerseLayout
):boolean{
  if(![before.x,before.z,after.x,after.z]
    .every(Number.isFinite))return false;

  const doorway=trooIdDoorway(layout);
  if(!doorway)return false;

  const {threshold,inward,halfWidth}=doorway;

  const distance=(p:Point)=>
    (p.x-threshold.x)*inward.x+
    (p.z-threshold.z)*inward.z;

  const a=distance(before);
  const b=distance(after);

  if(a>=0||b<0||b-a<=0)return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>0.5)return false;

  const t=-a/(b-a);

  const crossing={
    x:before.x+(after.x-before.x)*t,
    z:before.z+(after.z-before.z)*t
  };

  const lateral=
    -(crossing.x-threshold.x)*inward.z+
     (crossing.z-threshold.z)*inward.x;

  return Math.abs(lateral)<=halfWidth;
}

/** Detect outward pedestrian movement at the reception exit. */
export function crossesTrooIdExit(
  before:Point,
  after:Point,
  layout:VerseLayout
):boolean{
  if(![before.x,before.z,after.x,after.z]
    .every(Number.isFinite))return false;

  const doorway=trooIdDoorway(layout);
  const placement=findPlacement(layout,'sovereign');

  if(!doorway||!placement)return false;

  const threshold=transformPoint({
    x:TROO_ID_RECEPTION_CORRIDOR.minX+RADIUS+.08,
    z:TROO_ID_TERMINAL.entrance.z
  },placement);

  const {inward,halfWidth}=doorway;

  const distance=(p:Point)=>
    (p.x-threshold.x)*inward.x+
    (p.z-threshold.z)*inward.z;

  const a=distance(before);
  const b=distance(after);

  if(a<=0||b>0||b>=a)return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>.5)return false;

  const t=a/(a-b);

  const crossing={
    x:before.x+(after.x-before.x)*t,
    z:before.z+(after.z-before.z)*t
  };

  const lateral=
    -(crossing.x-threshold.x)*inward.z+
     (crossing.z-threshold.z)*inward.x;

  return Math.abs(lateral)<=halfWidth;
}

/** Resolve an exterior pedestrian position without bypassing collisions. */
export function resolveTrooIdReturn(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
):({x:number;z:number;yaw:number}|null){
  const doorway=trooIdDoorway(layout);
  if(!doorway)return null;

  const {exit,inward,threshold}=doorway;

  if(![exit.x,exit.z,inward.x,inward.z]
    .every(Number.isFinite))return null;

  for(const distance of [0,.5,1,1.5,2,3]){
    for(const lateral of [0,-.5,.5,-1,1]){
      const candidate={
        x:exit.x-inward.x*distance-inward.z*lateral,
        z:exit.z-inward.z*distance+inward.x*lateral
      };

      const outside=
        (candidate.x-threshold.x)*inward.x+
        (candidate.z-threshold.z)*inward.z;

      if(outside>=-.1)continue;
      if(!canOccupy(candidate))continue;

      return {
        ...candidate,
        yaw:Math.atan2(inward.x,inward.z)
      };
    }
  }

  return null;
}
