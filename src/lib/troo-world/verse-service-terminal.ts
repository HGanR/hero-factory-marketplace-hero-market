import type {Point,Rect} from './district-layout';
import {
  findPlacement,
  transformPoint,
  transformRect,
  type VerseLayout
} from './verse-layout';

export type TerminalPoint=Point&{y:number};

export const TROO_ID_TERMINAL=Object.freeze({
  buildingId:'sovereign',
  entrance:{x:64.105,y:.68,z:0},
  counter:{x:77.195,y:2.185,z:0},
  screen:{x:76.65,y:2.85,z:0},
  approach:{x:74.5,y:.624,z:0},
  camera:{x:74.15,y:2.85,z:0},
  exit:{x:61.4,y:0,z:0},
  screenWidth:1.2,
  screenHeight:.675,
  interactionRadius:1.4
} as const);

export function trooIdTerminalPose(layout:VerseLayout){
  const placement=findPlacement(
    layout,TROO_ID_TERMINAL.buildingId
  );

  if(!placement?.enabled)return null;

  const scale=placement.scale??1;

  if(!Number.isFinite(scale)||scale<=0)return null;

  const point=(p:TerminalPoint):TerminalPoint=>({
    ...transformPoint(p,placement),
    y:p.y*scale
  });

  return {
    buildingId:TROO_ID_TERMINAL.buildingId,
    entrance:point(TROO_ID_TERMINAL.entrance),
    counter:point(TROO_ID_TERMINAL.counter),
    screen:point(TROO_ID_TERMINAL.screen),
    approach:point(TROO_ID_TERMINAL.approach),
    camera:point(TROO_ID_TERMINAL.camera),
    exit:point(TROO_ID_TERMINAL.exit),
    screenWidth:TROO_ID_TERMINAL.screenWidth*scale,
    screenHeight:TROO_ID_TERMINAL.screenHeight*scale,
    interactionRadius:TROO_ID_TERMINAL.interactionRadius*scale,
    screenYaw:-Math.PI/2+
      placement.rotation*Math.PI/180
  };
}

export function nearTrooIdTerminal(
  visitor:Point,
  layout:VerseLayout
){
  if(!Number.isFinite(visitor.x)||
     !Number.isFinite(visitor.z))return false;

  const terminal=trooIdTerminalPose(layout);

  if(!terminal)return false;

  return Math.hypot(
    visitor.x-terminal.approach.x,
    visitor.z-terminal.approach.z
  )<=terminal.interactionRadius;
}


/**
 * Proposed ground-floor reception corridor.
 * Not enabled in the live movement engine until
 * doorway geometry and floor clearance are verified.
 */
export const TROO_ID_RECEPTION_CORRIDOR:Readonly<Rect>=
  Object.freeze({
    minX:61.4,
    maxX:75.4,
    minZ:-1.6,
    maxZ:1.6
  });

export function trooIdReceptionCorridor(
  layout:VerseLayout
):Rect|null{
  const p=findPlacement(layout,'sovereign');

  if(!p?.enabled)return null;

  const scale=p.scale??1;

  // Preserve exterior-only access at uncalibrated scales.
  if(scale!==1)return null;

  return transformRect(
    TROO_ID_RECEPTION_CORRIDOR,p
  );
}

export function withinTrooIdReception(
  visitor:Point,
  layout:VerseLayout,
  clearance=.34
){
  if(!Number.isFinite(visitor.x)||
     !Number.isFinite(visitor.z)||
     !Number.isFinite(clearance)||
     clearance<0)return false;

  const r=trooIdReceptionCorridor(layout);

  return !!r&&
    visitor.x>=r.minX+clearance&&
    visitor.x<=r.maxX-clearance&&
    visitor.z>=r.minZ+clearance&&
    visitor.z<=r.maxZ-clearance;
}
