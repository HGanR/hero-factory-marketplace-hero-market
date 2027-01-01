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

import {
  stadiumEntry,
  stadiumLocalFloor,
  constrainStadiumMotion,
  INTERIOR_EYE_HEIGHT,
  type InteriorFrame
} from './stadium-navigation';

export const VERSE_STADIUM_ACCESS=Object.freeze({
  buildingId:'stadium',
  exteriorHalfWidth:1.05,
  exteriorClearance:.40,
  interiorExitZ:62.5,
  interiorExitHalfWidth:2.5,
  eyeHeight:INTERIOR_EYE_HEIGHT,
  walkingSpeed:2.4,
  maximumStep:.12
});

function publicFrame():InteriorFrame{
  return {
    position:[0,0,0],
    scale:1,
    rotationY:0,
    eyeHeight:INTERIOR_EYE_HEIGHT,

    // Architectural preview is never an event
    // admission or permission to use the stage.
    stageAccess:false
  };
}

export function verseStadiumDoorway(
  layout:VerseLayout
){

  const asset=baseAsset('stadium');
  const placement=findPlacement(layout,'stadium');

  if(!asset||
     !placement?.enabled||
     (placement.scale??1)!==1)return null;

  const x=asset.x;

  const z=asset.bounds.maxZ+
    RADIUS+
    VERSE_STADIUM_ACCESS.exteriorClearance;

  const threshold=transformPoint({x,z},placement);

  const inside=transformPoint(
    {x,z:z-1},placement
  );

  return {
    threshold,
    inward:{
      x:inside.x-threshold.x,
      z:inside.z-threshold.z
    },
    exit:transformPoint(
      {x,z:z+1},placement
    ),
    halfWidth:
      VERSE_STADIUM_ACCESS.exteriorHalfWidth-RADIUS
  };
}

export function crossesVerseStadiumEntrance(
  before:Point,
  after:Point,
  layout:VerseLayout
):boolean{

  if(![
    before.x,before.z,after.x,after.z
  ].every(Number.isFinite))return false;

  const door=verseStadiumDoorway(layout);

  if(!door)return false;

  const {threshold,inward,halfWidth}=door;

  const signed=(p:Point)=>
    (p.x-threshold.x)*inward.x+
    (p.z-threshold.z)*inward.z;

  const a=signed(before);
  const b=signed(after);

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

export function verseStadiumExteriorPosition(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean,
  returning:boolean
):({x:number;z:number;yaw:number}|null){

  const door=verseStadiumDoorway(layout);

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
        yaw:returning
          ?Math.atan2(inward.x,inward.z)
          :Math.atan2(-inward.x,-inward.z)
      };
    }
  }

  return null;
}

export function verseStadiumArrival(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
){
  return verseStadiumExteriorPosition(
    layout,canOccupy,false
  );
}

export function resolveVerseStadiumReturn(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
){
  return verseStadiumExteriorPosition(
    layout,canOccupy,true
  );
}

export function stadiumPublicSpawn(){

  const {position}=stadiumEntry(publicFrame());

  return {
    x:position[0],
    z:position[2],
    yaw:0,
    floorHeight:position[1]-INTERIOR_EYE_HEIGHT,
    cameraHeight:position[1]
  };
}

export function stadiumPublicFloor(
  x:number,z:number
){
  return stadiumLocalFloor(x,z,false);
}

export function withinStadiumPublic(
  point:Point
):boolean{

  if(![
    point.x,point.z
  ].every(Number.isFinite))return false;

  const y=stadiumPublicFloor(
    point.x,point.z
  )+INTERIOR_EYE_HEIGHT;

  const result=constrainStadiumMotion(
    [point.x,y,point.z],
    [point.x,y,point.z],
    publicFrame()
  );

  return Math.hypot(
    result[0]-point.x,
    result[2]-point.z
  )<1e-6;
}

export function moveStadiumPublic(
  before:Point,
  dx:number,
  dz:number
):Point{

  if(!withinStadiumPublic(before)||
     ![dx,dz].every(Number.isFinite))
    return {...before};

  const distance=Math.hypot(dx,dz);

  if(distance>VERSE_STADIUM_ACCESS.maximumStep){

    const scale=
      VERSE_STADIUM_ACCESS.maximumStep/distance;

    dx*=scale;
    dz*=scale;
  }

  const y=stadiumPublicFloor(
    before.x,before.z
  )+INTERIOR_EYE_HEIGHT;

  const result=constrainStadiumMotion(
    [before.x,y,before.z],
    [before.x+dx,y,before.z+dz],
    publicFrame()
  );

  return {
    x:result[0],
    z:result[2]
  };
}

export function crossesStadiumPublicExit(
  before:Point,
  after:Point
):boolean{

  if(!withinStadiumPublic(before)||
     !withinStadiumPublic(after))return false;

  const exit=VERSE_STADIUM_ACCESS.interiorExitZ;

  if(
    before.z>=exit||
    after.z<exit||
    after.z<=before.z
  )return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>VERSE_STADIUM_ACCESS.maximumStep+1e-8)
    return false;

  const t=(exit-before.z)/
    (after.z-before.z);

  const x=before.x+
    (after.x-before.x)*t;

  return Math.abs(x)<=
    VERSE_STADIUM_ACCESS.interiorExitHalfWidth;
}
