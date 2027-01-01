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

export const NFT_ENTRANCE=Object.freeze({
  buildingId:'nft',
  centerZ:-65,
  sampledHalfWidth:1,
  exteriorClearance:.40
});

export const NFT_GALLERY=Object.freeze({
  minX:148.16,
  maxX:155.55,
  minZ:-66.15,
  maxZ:-59.85,
  floorHeight:.375,
  eyeHeight:1.69,
  walkingSpeed:2.4,
  maximumStep:.12,
  spawnX:149,
  spawnZ:-65,
  spawnYaw:-Math.PI/2,
  exitX:148.75,
  raisedStartX:149.65,
  raisedCenterZ:-63,
  raisedHalfWidth:.35
});

export function nftDoorway(layout:VerseLayout){

  const asset=baseAsset('nft');
  const placement=findPlacement(layout,'nft');

  if(!asset||
     !placement?.enabled||
     (placement.scale??1)!==1)return null;

  const x=asset.bounds.minX-
    RADIUS-NFT_ENTRANCE.exteriorClearance;

  const z=NFT_ENTRANCE.centerZ;

  const threshold=transformPoint({x,z},placement);

  const inside=transformPoint(
    {x:x+1,z},placement
  );

  return {
    threshold,
    inward:{
      x:inside.x-threshold.x,
      z:inside.z-threshold.z
    },
    exit:transformPoint({x:x-1,z},placement),
    halfWidth:NFT_ENTRANCE.sampledHalfWidth-RADIUS
  };
}

export function crossesNftEntrance(
  before:Point,
  after:Point,
  layout:VerseLayout
):boolean{

  if(![
    before.x,before.z,after.x,after.z
  ].every(Number.isFinite))return false;

  const door=nftDoorway(layout);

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

export function resolveNftReturn(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
):({x:number;z:number;yaw:number}|null){

  const door=nftDoorway(layout);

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

export function nftGallerySpawn(){

  const r=NFT_GALLERY;

  return {
    x:r.spawnX,
    z:r.spawnZ,
    yaw:r.spawnYaw,
    floorHeight:r.floorHeight,
    cameraHeight:r.floorHeight+r.eyeHeight
  };
}

export function withinNftGallery(
  point:Point,
  clearance=RADIUS
):boolean{

  if(![
    point.x,point.z,clearance
  ].every(Number.isFinite))return false;

  if(clearance<0)return false;

  const r=NFT_GALLERY;

  if(
    point.x<r.minX+clearance||
    point.x>r.maxX-clearance||
    point.z<r.minZ+clearance||
    point.z>r.maxZ-clearance
  )return false;

  // Preserve the raised central artwork section.
  // Both gallery wings connect through the
  // unobstructed western passage.

  if(
    point.x>r.raisedStartX-clearance&&
    Math.abs(point.z-r.raisedCenterZ)<
      r.raisedHalfWidth+clearance
  )return false;

  return true;
}

export function moveNftGallery(
  before:Point,
  dx:number,
  dz:number
):Point{

  if(!withinNftGallery(before))
    return {...before};

  if(![dx,dz].every(Number.isFinite))
    return {...before};

  const distance=Math.hypot(dx,dz);

  if(distance>NFT_GALLERY.maximumStep){

    const scale=NFT_GALLERY.maximumStep/distance;

    dx*=scale;
    dz*=scale;
  }

  const next={...before};

  const acrossX={
    x:before.x+dx,z:before.z
  };

  if(withinNftGallery(acrossX))
    next.x=acrossX.x;

  const acrossZ={
    x:next.x,z:before.z+dz
  };

  if(withinNftGallery(acrossZ))
    next.z=acrossZ.z;

  return next;
}

export function crossesNftGalleryExit(
  before:Point,
  after:Point
):boolean{

  if(!withinNftGallery(before)||
     !withinNftGallery(after))return false;

  const r=NFT_GALLERY;

  if(
    before.x<=r.exitX||
    after.x>r.exitX||
    after.x>=before.x
  )return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>r.maximumStep+1e-8)return false;

  const t=(before.x-r.exitX)/
    (before.x-after.x);

  const z=before.z+
    (after.z-before.z)*t;

  return Math.abs(z-NFT_ENTRANCE.centerZ)
    <=NFT_ENTRANCE.sampledHalfWidth-RADIUS;
}


export function nftArrival(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
):({x:number;z:number;yaw:number}|null){

  const door=nftDoorway(layout);

  if(!door)return null;

  const {threshold,inward,halfWidth}=door;

  for(const distance of [1.5,2,2.5,1,3]){
    for(const lateral of [0,-.25,.25]){

      if(Math.abs(lateral)>halfWidth)continue;

      const point={
        x:threshold.x-inward.x*distance-
          inward.z*lateral,
        z:threshold.z-inward.z*distance+
          inward.x*lateral
      };

      if(!canOccupy(point))continue;

      return {
        ...point,
        yaw:Math.atan2(-inward.x,-inward.z)
      };
    }
  }

  return null;
}


export const NFT_DISPLAY=Object.freeze({
  centerX:152,
  centerZ:-63,
  halfWidth:.92,
  halfDepth:.105,
  reach:2.3
});

export function nftDisplayService(
  point:Point
):'studio'|'marketplace'|null{

  if(!withinNftGallery(point))return null;

  if(Math.hypot(
    point.x-NFT_DISPLAY.centerX,
    point.z-NFT_DISPLAY.centerZ
  )>NFT_DISPLAY.reach)return null;

  return point.z<NFT_DISPLAY.centerZ
    ?'studio':'marketplace';
}
