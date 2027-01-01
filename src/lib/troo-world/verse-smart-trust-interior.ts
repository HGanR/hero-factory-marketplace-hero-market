import {
  RADIUS,
  type Point
} from './district-layout';

import {
  SMART_TRUST_ENTRANCE
} from './verse-smart-trust-entrance';

/**
 * Conservative reception navigation in the
 * canonical V2 building coordinate system.
 *
 * Final floor and doorway clearance require
 * geometry and browser validation.
 */
export const SMART_TRUST_WORKSTATION=Object.freeze({
  centerX:70.28,
  centerZ:-63,
  depth:.84,
  width:2.65,
  height:1.04,
  pedestrianClearance:.08
});

export const SMART_TRUST_RECEPTION=Object.freeze({
  minX:65,
  maxX:SMART_TRUST_WORKSTATION.centerX-
    SMART_TRUST_WORKSTATION.depth/2-
    SMART_TRUST_WORKSTATION.pedestrianClearance,
  minZ:-65,
  maxZ:-61,
  floorHeight:SMART_TRUST_ENTRANCE.floorHeight,
  eyeHeight:1.69,
  walkingSpeed:2.4,
  maximumStep:.12,
  spawnX:67,
  spawnZ:-63,
  spawnYaw:-Math.PI/2,
  exitX:65.55
});

export function smartTrustReceptionSpawn(){
  const r=SMART_TRUST_RECEPTION;

  return {
    x:r.spawnX,
    z:r.spawnZ,
    yaw:r.spawnYaw,
    floorHeight:r.floorHeight,
    cameraHeight:r.floorHeight+r.eyeHeight
  };
}

export function withinSmartTrustReception(
  point:Point,
  clearance=RADIUS
):boolean{
  if(![
    point.x,
    point.z,
    clearance
  ].every(Number.isFinite))return false;

  if(clearance<0)return false;

  const r=SMART_TRUST_RECEPTION;

  return (
    point.x>=r.minX+clearance&&
    point.x<=r.maxX-clearance&&
    point.z>=r.minZ+clearance&&
    point.z<=r.maxZ-clearance
  );
}

export function moveSmartTrustReception(
  before:Point,
  dx:number,
  dz:number
):Point{
  if(!withinSmartTrustReception(before))
    return {...before};

  if(![dx,dz].every(Number.isFinite))
    return {...before};

  const distance=Math.hypot(dx,dz);

  if(distance>SMART_TRUST_RECEPTION.maximumStep){
    const scale=
      SMART_TRUST_RECEPTION.maximumStep/distance;

    dx*=scale;
    dz*=scale;
  }

  const next={...before};

  const nextX={
    x:before.x+dx,
    z:before.z
  };

  if(withinSmartTrustReception(nextX))
    next.x=nextX.x;

  const nextZ={
    x:next.x,
    z:before.z+dz
  };

  if(withinSmartTrustReception(nextZ))
    next.z=nextZ.z;

  return next;
}

export function crossesSmartTrustReceptionExit(
  before:Point,
  after:Point
):boolean{
  if(
    !withinSmartTrustReception(before)||
    !withinSmartTrustReception(after)
  )return false;

  const r=SMART_TRUST_RECEPTION;

  if(
    before.x<=r.exitX||
    after.x>r.exitX||
    after.x>=before.x
  )return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>r.maximumStep+1e-8)return false;

  const t=
    (before.x-r.exitX)/
    (before.x-after.x);

  const crossingZ=
    before.z+(after.z-before.z)*t;

  return Math.abs(crossingZ-r.spawnZ)
    <=1.5-RADIUS;
}


export function withinSmartTrustWorkstationReach(
  point:Point
):boolean{
  if(!withinSmartTrustReception(point))return false;

  const front=SMART_TRUST_WORKSTATION.centerX-
    SMART_TRUST_WORKSTATION.depth/2;

  return Math.hypot(
    point.x-front,
    point.z-SMART_TRUST_WORKSTATION.centerZ
  )<=2.1;
}
