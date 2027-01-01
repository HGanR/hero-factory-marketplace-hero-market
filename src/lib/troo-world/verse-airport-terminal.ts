import {
  RADIUS,
  type Point,
  type Rect
} from './district-layout';

import {
  AIRPORT_PEDESTRIAN_SOLIDS
} from './verse-expansion';

import {
  findPlacement,
  transformPoint,
  type VerseLayout
} from './verse-layout';

/**
 * Airport terminal dimensions calibrated against
 * expansion-detail/airport.glb, mesh_5.
 *
 * Coordinates are in the original airport base frame.
 */
export const VERSE_AIRPORT_TERMINAL=Object.freeze({
  buildingId:'airport',
  minX:-44.1,
  maxX:44.1,
  minZ:-141.155,
  maxZ:-127.435,
  baseHeight:.05,
  floorHeight:.12,
  roofHeight:5.93,
  wallThickness:.24,
  doorHalfWidth:1.8,
  doorHeight:3.2,
  exteriorClearance:.40,
  spawnX:0,
  spawnZ:-129.4,
  spawnYaw:0,
  exitZ:-128.35,
  eyeHeight:1.69,
  walkingSpeed:2.8,
  maximumStep:.12
});

export const AIRPORT_CONCOURSE:Readonly<Rect>=
  Object.freeze({
    minX:-43.8,
    maxX:43.8,
    minZ:-140.8,
    maxZ:-127.7
  });

/**
 * Reserved furniture footprints.
 * The interior renderer must use these same dimensions.
 */
export const AIRPORT_TERMINAL_FURNITURE=
  Object.freeze([
    {
      minX:-32,maxX:-20,
      minZ:-137,maxZ:-135
    },
    {
      minX:-15,maxX:-7,
      minZ:-137,maxZ:-135
    },
    {
      minX:7,maxX:15,
      minZ:-137,maxZ:-135
    },
    {
      minX:20,maxX:32,
      minZ:-137,maxZ:-135
    }
  ] as const);

export const AIRPORT_DEPARTURE_DISPLAY=
  Object.freeze({
    x:0,
    y:2.9,
    z:-140.3,
    width:7.2,
    height:2.4,
    interactionX:0,
    interactionZ:-138.5,
    interactionRadius:2.2
  });

function finitePoint(p:Point){
  return Number.isFinite(p.x)&&
    Number.isFinite(p.z);
}

export function airportTerminalDoorway(
  layout:VerseLayout
){
  const placement=findPlacement(layout,'airport');

  if(
    !placement?.enabled||
    (placement.scale??1)!==1||
    ![placement.x,placement.z].every(Number.isFinite)||
    ![0,90,180,270].includes(placement.rotation)
  )return null;

  const z=
    AIRPORT_PEDESTRIAN_SOLIDS[0].maxZ+
    RADIUS+
    VERSE_AIRPORT_TERMINAL.exteriorClearance;

  const threshold=transformPoint(
    {x:0,z},placement
  );

  const inside=transformPoint(
    {x:0,z:z-1},placement
  );

  const exit=transformPoint(
    {x:0,z:z+1},placement
  );

  return {
    threshold,
    exit,
    inward:{
      x:inside.x-threshold.x,
      z:inside.z-threshold.z
    },
    halfWidth:
      VERSE_AIRPORT_TERMINAL.doorHalfWidth-RADIUS
  };
}

export function crossesAirportTerminalEntrance(
  before:Point,
  after:Point,
  layout:VerseLayout
){
  if(!finitePoint(before)||!finitePoint(after))
    return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>.5)return false;

  const door=airportTerminalDoorway(layout);

  if(!door)return false;

  const {threshold,inward,halfWidth}=door;

  const distance=(p:Point)=>
    (p.x-threshold.x)*inward.x+
    (p.z-threshold.z)*inward.z;

  const a=distance(before);
  const b=distance(after);

  if(a>=0||b<0||b<=a)return false;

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

function resolveExterior(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean,
  arriving:boolean
){
  const door=airportTerminalDoorway(layout);

  if(!door)return null;

  const {exit,inward,threshold}=door;

  for(const distance of [0,.4,.8,1.2,2,3]){
    for(const lateral of [0,-.5,.5,-1,1]){

      const point={
        x:exit.x-inward.x*distance-
          inward.z*lateral,
        z:exit.z-inward.z*distance+
          inward.x*lateral
      };

      const outside=
        (point.x-threshold.x)*inward.x+
        (point.z-threshold.z)*inward.z;

      if(outside>=-.1||!canOccupy(point))
        continue;

      return {
        ...point,
        yaw:arriving
          ?Math.atan2(-inward.x,-inward.z)
          :Math.atan2(inward.x,inward.z)
      };
    }
  }

  return null;
}

export function airportTerminalArrival(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
){
  return resolveExterior(layout,canOccupy,true);
}

export function resolveAirportTerminalReturn(
  layout:VerseLayout,
  canOccupy:(point:Point)=>boolean
){
  return resolveExterior(layout,canOccupy,false);
}

export function airportTerminalSpawn(){
  const t=VERSE_AIRPORT_TERMINAL;

  return {
    x:t.spawnX,
    z:t.spawnZ,
    yaw:t.spawnYaw,
    floorHeight:t.floorHeight,
    cameraHeight:t.floorHeight+t.eyeHeight
  };
}

export function withinAirportTerminal(
  point:Point,
  clearance=RADIUS
){
  if(
    !finitePoint(point)||
    !Number.isFinite(clearance)||
    clearance<0
  )return false;

  const b=AIRPORT_CONCOURSE;

  if(
    point.x<b.minX+clearance||
    point.x>b.maxX-clearance||
    point.z<b.minZ+clearance||
    point.z>b.maxZ-clearance
  )return false;

  return !AIRPORT_TERMINAL_FURNITURE.some(r=>
    point.x>=r.minX-clearance&&
    point.x<=r.maxX+clearance&&
    point.z>=r.minZ-clearance&&
    point.z<=r.maxZ+clearance
  );
}

export function moveAirportTerminal(
  before:Point,
  dx:number,
  dz:number
):Point{
  if(
    !withinAirportTerminal(before)||
    ![dx,dz].every(Number.isFinite)
  )return {...before};

  const distance=Math.hypot(dx,dz);
  const maximum=VERSE_AIRPORT_TERMINAL.maximumStep;

  if(distance>maximum){
    const factor=maximum/distance;
    dx*=factor;
    dz*=factor;
  }

  const next={...before};

  const horizontal={
    x:before.x+dx,
    z:before.z
  };

  if(withinAirportTerminal(horizontal))
    next.x=horizontal.x;

  const vertical={
    x:next.x,
    z:before.z+dz
  };

  if(withinAirportTerminal(vertical))
    next.z=vertical.z;

  return next;
}

export function crossesAirportTerminalExit(
  before:Point,
  after:Point
){
  if(
    !withinAirportTerminal(before)||
    !withinAirportTerminal(after)
  )return false;

  const t=VERSE_AIRPORT_TERMINAL;

  if(
    before.z>=t.exitZ||
    after.z<t.exitZ||
    after.z<=before.z
  )return false;

  if(Math.hypot(
    after.x-before.x,
    after.z-before.z
  )>t.maximumStep+1e-8)return false;

  const fraction=
    (t.exitZ-before.z)/
    (after.z-before.z);

  const crossingX=
    before.x+(after.x-before.x)*fraction;

  return Math.abs(crossingX)<=
    t.doorHalfWidth-RADIUS;
}

export function nearAirportDepartureDisplay(
  point:Point
){
  if(!withinAirportTerminal(point))
    return false;

  const display=AIRPORT_DEPARTURE_DISPLAY;

  return Math.hypot(
    point.x-display.interactionX,
    point.z-display.interactionZ
  )<=display.interactionRadius;
}
