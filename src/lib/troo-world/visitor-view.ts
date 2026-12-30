import type { Point3 } from './town-collision';
import type { PresencePose } from './presence-model';

export const TOWN_ARRIVAL_EYE: Point3 = [0, 2, 108];
export const TOWN_ARRIVAL_POSE: PresencePose = {
  position: [0, 0, 108], yaw: Math.PI, mode: 'standing', zone: 'world',
};

/** A view change never changes the authoritative visitor position. */
export function visitorPose(eye: Point3, yaw: number, eyeHeight: number, zone: string, previous: PresencePose): PresencePose {
  const position: Point3 = [eye[0], eye[1] - eyeHeight, eye[2]];
  return {
    position, yaw: Math.atan2(Math.sin(yaw + Math.PI), Math.cos(yaw + Math.PI)),
    mode: previous.zone === zone && Math.hypot(...position.map((v, i) => v - previous.position[i])) > .002 ? 'walking' : 'standing',
    zone,
  };
}

/** Follow behind the visitor; indoor offsets scale with the actual eye height. */
export function visitorFollowView(eye: Point3, yaw: number, pitch: number, eyeHeight: number, inside: boolean) {
  const scale = eyeHeight / (inside ? 1.7 : 2);
  const distance = (inside ? 2.8 : 4.5) * scale;
  const elevation = (inside ? .35 : 1.2) * scale;
  const ahead = (inside ? 2.2 : 3.5) * scale;
  const position: Point3 = [eye[0] + Math.sin(yaw) * distance, eye[1] + elevation, eye[2] + Math.cos(yaw) * distance];
  const target: Point3 = [eye[0] - Math.sin(yaw) * Math.cos(pitch) * ahead, eye[1] + Math.sin(pitch) * ahead, eye[2] - Math.cos(yaw) * Math.cos(pitch) * ahead];
  return { position, target, scale };
}

/** Retract along the same sightline instead of sliding the camera through a wall. */
export function retractVisitorView(eye: Point3, wanted: Point3, safe: Point3): Point3 {
  const direction = wanted.map((v, i) => v - eye[i]);
  const lengthSquared = direction.reduce((sum, v) => sum + v * v, 0);
  if (!lengthSquared) return [...eye];
  // A collision solver may slide along an obstacle. Accept only the fraction
  // lying on the original segment; if it slid, conservatively shorten further.
  let fraction = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(direction[i]) > 1e-6) fraction = Math.min(fraction, (safe[i] - eye[i]) / direction[i]);
  }
  fraction = Math.max(0, Math.min(1, fraction));
  return eye.map((v, i) => v + direction[i] * fraction) as Point3;
}
