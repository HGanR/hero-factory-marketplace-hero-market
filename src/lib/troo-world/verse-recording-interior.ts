import type * as THREE from 'three';
import {
 studioV9Walker,
 addStudioUpperApproach
} from './studio-v9-navigation';
import {
 nearestStudioStation
} from './studio-v9-interactions';
import {
 toInteriorLocal,
 fromInteriorLocal,
 type InteriorFrame
} from './stadium-navigation';

export const RECORDING_INTERIOR_MODEL =
 '/models/world-assets/TROO-Studio-V9-Materials.glb';

export const RECORDING_INTERIOR_FRAME:InteriorFrame={
 position:[0,0,0],
 scale:1,
 rotationY:0
};

export function recordingInteriorEntry(
 frame:InteriorFrame=RECORDING_INTERIOR_FRAME
){
 return {
  position:fromInteriorLocal([0,1.72,3.8],frame),
  lookAt:fromInteriorLocal([-2.5,1.2,-2.6],frame)
 };
}

export function createRecordingInteriorNavigation(
 findModel:()=>THREE.Object3D|undefined,
 canClimb:()=>boolean,
 frame:InteriorFrame=RECORDING_INTERIOR_FRAME
){
 const walker=studioV9Walker(
  frame,
  findModel,
  ()=>canClimb()===true
 );

 return {
  floor:walker.floor,
  move:walker.move,
  prepare(model:THREE.Object3D){
   addStudioUpperApproach(model);
   model.updateWorldMatrix(true,true);
  },
  station(position:[number,number,number]){
   const local=toInteriorLocal(position,frame);
   return nearestStudioStation(
    local[0],local[1],local[2]
   );
  }
 };
}
