import {
  RADIUS,
  type Point
} from './district-layout';

import {
  baseAsset,
  findPlacement,
  transformPoint,
  type VerseLayout
} from './verse-layout';

/**
 * Calibrated against expansion-lod-v2/smart-trust.glb.
 * Interior activation remains separate from this contract.
 */
export const SMART_TRUST_ENTRANCE=Object.freeze({
  buildingId:'smart-trust',
  centerZ:-63,
  sampledHalfWidth:2,
  floorHeight:.363,
  elevatorHeight:.607,
  exteriorClearance:.40
});

export function smartTrustDoorway(layout:VerseLayout){
  const asset=baseAsset('smart-trust');
  const placement=findPlacement(layout,'smart-trust');

  if(
    !asset||
    !placement?.enabled||
    (placement.scale??1)!==1
  )return null;

  const x=asset.bounds.minX-RADIUS-
    SMART_TRUST_ENTRANCE.exteriorClearance;

  const z=SMART_TRUST_ENTRANCE.centerZ;

  const threshold=transformPoint({x,z},placement);

  const inside=transformPoint(
    {x:x+1,z},placement
  );

  const inward={
    x:inside.x-threshold.x,
    z:inside.z-threshold.z
  };

  const exit=transformPoint(
    {x:x-1,z},placement
  );

  return {
    threshold,
    inward,
    exit,
    halfWidth:
      SMART_TRUST_ENTRANCE.sampledHalfWidth-RADIUS
  };
}

export function crossesSmartTrustEntrance(
  before:Point,
  after:Point,
  layout:VerseLayout
):boolean{
  if(![
    before.x,before.z,after.x,after.z
  ].every(Number.isFinite))return false;

  const door=smartTrustDoorway(layout);

  if(!door)return false;

  const {threshold,inward,halfWidth}=door;

  const distance=(p:Point)=>
    (p.x-threshold.x)*inward.x+
    (p.z-threshold.z)*inward.z;

  const a=distance(before);
  const b=distance(after);

  if(a>=0||b<0||b<=a)return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>.5)return false;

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

export function resolveSmartTrustReturn(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
):({x:number;z:number;yaw:number}|null){

  const door=smartTrustDoorway(layout);

  if(!door)return null;

  const {exit,inward,threshold}=door;

  for(const distance of [0,.5,1,1.5,2,3]){
    for(const lateral of [0,-.5,.5,-1,1]){

      const candidate={
        x:exit.x-inward.x*distance-
          inward.z*lateral,
        z:exit.z-inward.z*distance+
          inward.x*lateral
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
