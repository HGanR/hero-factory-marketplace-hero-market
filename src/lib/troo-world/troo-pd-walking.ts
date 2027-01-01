import type {Point, Rect} from './district-layout';
import {
  canWalkVerse,
  moveVerseWalker,
} from './verse-navigation';
import {TROO_PD_POLICY} from './troo-pd-config';

const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.z - b.z);

const finite = (p: Point) =>
  Number.isFinite(p.x) && Number.isFinite(p.z);

export type PatrolWalkingState = Readonly<{
  position: Point;
  yaw: number;
  path: readonly Point[];
  index: number;
  status: 'idle' | 'walking' | 'arrived' | 'blocked';
}>;

export function clearWalkingSegment(
  from: Point,
  to: Point,
  solids: readonly Rect[],
): boolean {
  if (!finite(from) || !finite(to)) return false;

  const length = distance(from, to);

  if (length > 1000) return false;

  const count = Math.max(1, Math.ceil(length / .1));

  for (let i = 0; i <= count; i++) {
    const t = i / count;

    if (!canWalkVerse({
      x: from.x + (to.x - from.x) * t,
      z: from.z + (to.z - from.z) * t,
    }, solids)) return false;
  }

  return true;
}

/**
 * Bounded local pedestrian pathfinding.
 * Every edge must pass the existing world collision engine.
 */
export function planPatrolWalk(
  from: Point,
  to: Point,
  solids: readonly Rect[],
): Point[] | null {
  if (!finite(from) || !finite(to)) return null;

  if (
    !canWalkVerse(from, solids) ||
    !canWalkVerse(to, solids) ||
    distance(from, to) > 60
  ) return null;

  if (clearWalkingSegment(from, to, solids)) {
    return [{...to}];
  }

  type Node = {
    p: Point;
    cost: number;
    score: number;
    parent?: Node;
  };

  const step = .75;
  const key = (p: Point) =>
    Math.round((p.x - from.x) / step) + ',' +
    Math.round((p.z - from.z) / step);

  const open: Node[] = [{
    p: {...from},
    cost: 0,
    score: distance(from, to),
  }];

  const best = new Map<string, number>([
    [key(from), 0],
  ]);

  let explored = 0;

  while (open.length && explored++ < 4000) {
    open.sort((a, b) => b.score - a.score);

    const node = open.pop()!;

    if (node.cost > (best.get(key(node.p)) ?? Infinity)) {
      continue;
    }

    if (
      distance(node.p, to) <= 3 &&
      clearWalkingSegment(node.p, to, solids)
    ) {
      const result: Point[] = [{...to}];

      let current: Node | undefined = node;

      while (current?.parent) {
        result.unshift(current.p);
        current = current.parent;
      }

      return result;
    }

    for (const dx of [-1, 0, 1]) {
      for (const dz of [-1, 0, 1]) {
        if (!dx && !dz) continue;

        const p = {
          x: node.p.x + dx * step,
          z: node.p.z + dz * step,
        };

        if (distance(from, p) > 70) continue;

        const cost = node.cost + distance(node.p, p);
        const k = key(p);

        if (cost >= (best.get(k) ?? Infinity)) continue;

        if (!clearWalkingSegment(node.p, p, solids)) {
          continue;
        }

        best.set(k, cost);

        open.push({
          p,
          cost,
          score: cost + distance(p, to),
          parent: node,
        });
      }
    }
  }

  return null;
}

export function createPatrolWalking(
  position: Point,
): PatrolWalkingState {
  return {
    position: {...position},
    yaw: 0,
    path: [],
    index: 0,
    status: 'idle',
  };
}

export function beginPatrolWalk(
  state: PatrolWalkingState,
  destination: Point,
  solids: readonly Rect[],
): PatrolWalkingState {
  const path = planPatrolWalk(
    state.position, destination, solids,
  );

  return {
    ...state,
    path: path ?? [],
    index: 0,
    status: path ? 'walking' : 'blocked',
  };
}

export function advancePatrolWalk(
  state: PatrolWalkingState,
  delta: number,
  solids: readonly Rect[],
): PatrolWalkingState {
  if (
    state.status !== 'walking' ||
    !Number.isFinite(delta) ||
    delta <= 0
  ) return state;

  const target = state.path[state.index];

  if (!target) return {...state, status: 'arrived'};

  const dt = Math.min(
    delta,
    TROO_PD_POLICY.maximumDeltaSeconds,
  );

  const remaining = distance(state.position, target);

  if (remaining < .00001) {
    const index = state.index + 1;

    return {
      ...state,
      index,
      status: index >= state.path.length
        ? 'arrived'
        : 'walking',
    };
  }

  const amount = Math.min(
    remaining,
    TROO_PD_POLICY.walkSpeed * dt,
  );

  const dx =
    (target.x - state.position.x) / remaining * amount;

  const dz =
    (target.z - state.position.z) / remaining * amount;

  const proposed = {
    x: state.position.x + dx,
    z: state.position.z + dz,
  };

  if (!clearWalkingSegment(
    state.position, proposed, solids,
  )) {
    return {...state, status: 'blocked'};
  }

  const position = moveVerseWalker(
    state.position, dx, dz, solids,
  );

  if (
    !canWalkVerse(position, solids) ||
    distance(position, proposed) > .001
  ) {
    return {...state, status: 'blocked'};
  }

  return {
    ...state,
    position,
    yaw: Math.atan2(dx, dz),
  };
}
