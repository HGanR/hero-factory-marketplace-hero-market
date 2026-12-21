import {fromInteriorLocal,type InteriorFrame} from './stadium-navigation';
import type {Point3} from './town-collision';

/** V1 reception floor top is .41; front door is +Z and the plaza ends at +10.95. */
export function sovereignIDEntry(frame:InteriorFrame){
 return {position:fromInteriorLocal([0,2.11,5],frame),lookAt:fromInteriorLocal([0,2.11,.6],frame)};
}
export function sovereignIDExterior(frame:InteriorFrame):{position:Point3;lookAt:Point3}{
 const sx=Math.sin(frame.rotationY),cz=Math.cos(frame.rotationY);
 // Clear the rotated model's conservative outdoor collision volume, not only its facade.
 const halfX=frame.scale*(15*Math.abs(cz)+10.95*Math.abs(sx));
 const halfZ=frame.scale*(15*Math.abs(sx)+10.95*Math.abs(cz));
 const edge=Math.min(Math.abs(sx)>1e-8?halfX/Math.abs(sx):Infinity,Math.abs(cz)>1e-8?halfZ/Math.abs(cz):Infinity);
 const distance=Math.max(10.95*frame.scale,edge)+1.5;
 const targetDistance=Math.max(6,distance);
 const y=frame.position[1]+2;
 return {
  position:[frame.position[0]+sx*distance,y,frame.position[2]+cz*distance],
  lookAt:[frame.position[0]+sx*(distance-targetDistance),y-targetDistance*.06,frame.position[2]+cz*(distance-targetDistance)],
 };
}
