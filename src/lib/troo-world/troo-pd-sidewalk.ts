import type {Point, Rect} from './district-layout';

import {
  canWalkVerse,
  onRoad,
} from './verse-navigation';

import {
  clearWalkingSegment,
} from './troo-pd-walking';

const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.z - b.z);

export function clearSidewalkSegment(
  from: Point,
  to: Point,
  solids: readonly Rect[],
): boolean {
  if (!clearWalkingSegment(from, to, solids)) {
    return false;
  }

  const length = distance(from, to);
  const count = Math.max(1, Math.ceil(length / .1));

  for (let i = 0; i <= count; i++) {
    const t = i / count;

    const p = {
      x: from.x + (to.x - from.x) * t,
      z: from.z + (to.z - from.z) * t,
    };

    if (onRoad(p)) return false;
  }

  return true;
}

/**
 * Select a bounded, collision-free pedestrian
 * observation route and return to its origin.
 */
export function planSidewalkPatrol(
  origin: Point,
  solids: readonly Rect[],
): Point[] | null {
  if (
    !Number.isFinite(origin.x) ||
    !Number.isFinite(origin.z) ||
    !canWalkVerse(origin, solids) ||
    onRoad(origin)
  ) return null;

  for (const radius of [12, 10, 8, 6, 4, 2]) {
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;

      const target = {
        x: origin.x + Math.sin(angle) * radius,
        z: origin.z + Math.cos(angle) * radius,
      };

      if (
        clearSidewalkSegment(origin, target, solids) &&
        clearSidewalkSegment(target, origin, solids)
      ) {
        return [target, {...origin}];
      }
    }
  }

  return null;
}
