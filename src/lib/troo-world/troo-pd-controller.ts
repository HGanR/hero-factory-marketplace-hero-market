import {
  planPreciseManeuver,
  startAutoDrive,
} from './verse-autopilot';

import {
  parkingBayForSector,
  isPatrolVehicleParked,
} from './troo-pd-parking';

import {TROO_PD_SECTORS} from './troo-pd-config';

type PatrolManeuverStage =
  'road' | 'alignment' | 'entry' |
  'parked' | 'departure';

import type {Point, Rect} from './district-layout';
import type {VerseLayout} from './verse-layout';

import {
  canDriveAt,
  vehicleBoardingPoint,
  vehicleExit,
  walkingSolidsWithVehicle,
  type VehicleState,
} from './verse-vehicle';

import {canWalkVerse} from './verse-navigation';

import {
  createPatrolLifecycle,
  stepPatrolLifecycle,
  type PatrolLifecycle,
} from './troo-pd-lifecycle';

import {
  createPatrolWalking,
  beginPatrolWalk,
  advancePatrolWalk,
  type PatrolWalkingState,
} from './troo-pd-walking';

import {
  createPatrolDriving,
  beginPatrolLeg,
  advancePatrolDriving,
  completePatrolLeg,
  type PatrolDrivingState,
} from './troo-pd-driving';

import {TROO_PD_POLICY} from './troo-pd-config';

import {
  planSidewalkPatrol,
  clearSidewalkSegment,
} from './troo-pd-sidewalk';

export const TROO_PD_INITIAL_SPAWN = {
  x: 2.2,
  z: 2,
  yaw: 0,
  speed: 0,
  steer: 0,
} as const satisfies VehicleState;

export type PatrolController = Readonly<{
  lifecycle: PatrolLifecycle;
  walking: PatrolWalkingState;
  driving: PatrolDrivingState;
  retryElapsed: number;
  maneuverStage: PatrolManeuverStage;
}>;

const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.z - b.z);

export function createPatrolController(
  layout: VerseLayout,
  obstacles: readonly Rect[] = [],
): PatrolController | null {
  const car = {...TROO_PD_INITIAL_SPAWN};

  if (!canDriveAt(car, [], obstacles)) return null;

  const exit = vehicleExit(car, layout, obstacles);

  if (!exit) return null;

  return {
    lifecycle: createPatrolLifecycle(),
    walking: createPatrolWalking(exit),
    driving: createPatrolDriving(car),
    retryElapsed: 0,
    maneuverStage: 'road',
  };
}

export function stepPatrolController(
  state: PatrolController,
  layout: VerseLayout,
  delta: number,
  obstacles: readonly Rect[] = [],
): PatrolController {
  if (!Number.isFinite(delta) || delta <= 0) {
    return state;
  }

  const dt = Math.min(
    delta,
    TROO_PD_POLICY.maximumDeltaSeconds,
  );

  let {
    lifecycle, walking, driving,
    retryElapsed, maneuverStage,
  } = state;

  const sector = TROO_PD_SECTORS[driving.sectorIndex];
  const bay = parkingBayForSector(sector.id);

  const approach = bay ? {
    x: bay.streetCenter.x - Math.sin(bay.yaw)*12,
    z: bay.streetCenter.z - Math.cos(bay.yaw)*12,
    yaw: bay.yaw,
  } : null;

  const block = () => {
    driving = {
      ...driving,
      car: {...driving.car, speed:0, steer:0},
      plan:null,
      progress:null,
      status:'blocked',
    };

    lifecycle = stepPatrolLifecycle(
      lifecycle, {obstructed:true}, dt,
    );
  };

  const beginManeuver = (goal:Point&{yaw:number}) => {
    const plan = planPreciseManeuver(
      driving.car, goal, layout, obstacles,
    );

    if (!plan) {
      block();
      return false;
    }

    const progress = startAutoDrive(plan);

    driving = {
      ...driving,
      plan,
      progress,
      status:progress.status === 'arrived'
        ? 'arrived' : 'driving',
    };

    return true;
  };

  const solids = [
    ...walkingSolidsWithVehicle(driving.car, layout),
    ...obstacles,
  ];

  switch (lifecycle.phase) {
    case 'initializing':
      lifecycle = stepPatrolLifecycle(lifecycle, {
        ready:
          canDriveAt(driving.car, [], obstacles) &&
          canWalkVerse(walking.position, solids),
      }, dt);
      break;

    case 'foot-patrol': {
      if (
        walking.status === 'idle' ||
        walking.status === 'blocked' ||
        (
          walking.status === 'arrived' &&
          lifecycle.elapsed < TROO_PD_POLICY.footPatrolSeconds
        )
      ) {
        const route = planSidewalkPatrol(
          walking.position, solids,
        );

        walking = {
          ...walking,
          path: route ?? [],
          index: 0,
          status: route ? 'walking' : 'blocked',
        };
      }

      if (walking.status === 'walking') {
        const target = walking.path[walking.index];

        if (
          target &&
          !clearSidewalkSegment(
            walking.position, target, solids,
          )
        ) {
          walking = {...walking, status: 'blocked'};
        } else {
          walking = advancePatrolWalk(
            walking, dt, solids,
          );
        }
      }

      lifecycle = stepPatrolLifecycle(lifecycle, {
        footRouteComplete: walking.status === 'arrived',
        obstructed:
          walking.status === 'blocked' ||
          !canWalkVerse(walking.position, solids),
      }, dt);

      if (lifecycle.phase === 'approaching-vehicle') {
        walking = {
          ...walking,
          path: [],
          index: 0,
          status: 'idle',
        };
      }

      break;
    }

    case 'approaching-vehicle': {
      const boarding = vehicleBoardingPoint(
        driving.car, layout, obstacles,
      );

      if (!boarding) {
        lifecycle = stepPatrolLifecycle(lifecycle, {
          obstructed: true,
        }, dt);
        break;
      }

      const target = walking.path.at(-1);

      if (
        walking.status === 'idle' ||
        walking.status === 'blocked' ||
        !target ||
        distance(target, boarding) > .1
      ) {
        walking = beginPatrolWalk(
          walking, boarding, solids,
        );
      }

      walking = advancePatrolWalk(
        walking, dt, solids,
      );

      lifecycle = stepPatrolLifecycle(lifecycle, {
        obstructed: walking.status === 'blocked',
        atVehicle:
          walking.status === 'arrived' &&
          distance(walking.position, boarding) < .1,
        vehicleStopped: Math.abs(driving.car.speed) < .01,
        boardingSafe: canWalkVerse(
          walking.position, solids,
        ),
      }, dt);

      break;
    }

    case 'boarding': {
      const boarding = vehicleBoardingPoint(
        driving.car, layout, obstacles,
      );

      lifecycle = stepPatrolLifecycle(lifecycle, {
        atVehicle:
          !!boarding &&
          distance(walking.position, boarding) < .1,
        vehicleStopped: Math.abs(driving.car.speed) < .01,
        boardingSafe:
          !!boarding &&
          canWalkVerse(walking.position, solids) &&
          canDriveAt(driving.car, [], obstacles),
      }, dt);

      break;
    }

    case 'vehicle-patrol': {
      if (!lifecycle.occupied) break;

      if (!bay || !approach) {
        block();
        break;
      }

      if (maneuverStage === 'parked') {
        maneuverStage = 'departure';

        driving = {
          ...driving,
          plan:null,
          progress:null,
          status:'idle',
        };
      }

      if (
        driving.status === 'idle' ||
        driving.status === 'blocked'
      ) {
        if (maneuverStage === 'road') {
          driving = beginPatrolLeg(
            driving, layout, obstacles,
          );
        } else {
          const goal = maneuverStage === 'entry'
            ? {x:bay.x,z:bay.z,yaw:bay.yaw}
            : approach;

          if (!beginManeuver(goal)) break;
        }
      }

      driving = advancePatrolDriving(
        driving, layout, dt, obstacles,
      );

      if (driving.status === 'blocked') {
        block();
        break;
      }

      if (driving.status !== 'arrived') break;

      if (maneuverStage === 'road') {
        maneuverStage = 'alignment';

        driving = {
          ...driving,
          status:'idle',
          plan:null,
          progress:null,
        };
      } else if (maneuverStage === 'alignment') {
        maneuverStage = 'entry';

        driving = {
          ...driving,
          status:'idle',
          plan:null,
          progress:null,
        };
      } else if (maneuverStage === 'entry') {
        if (!isPatrolVehicleParked(
          driving.car,bay,obstacles,
        )) {
          block();
          break;
        }

        maneuverStage = 'parked';

        lifecycle = stepPatrolLifecycle(
          lifecycle,{
            destinationReached:true,
            vehicleStopped:true,
          },dt,
        );
      } else if (maneuverStage === 'departure') {
        driving = completePatrolLeg(driving);
        maneuverStage = 'road';
      }

      break;
    }

    case 'parking': {
      const safe = !!bay &&
        isPatrolVehicleParked(
          driving.car,bay,obstacles,
        );

      const exit = safe
        ? vehicleExit(driving.car,layout,obstacles)
        : null;

      lifecycle = stepPatrolLifecycle(
        lifecycle,{
          vehicleStopped:Math.abs(driving.car.speed)<.01,
          parkingSafe:safe,
          exitSafe:!!exit && canWalkVerse(exit,solids),
        },dt,
      );

      break;
    }

    case 'exiting': {
      const safe = !!bay &&
        isPatrolVehicleParked(
          driving.car,bay,obstacles,
        );

      const exit = safe
        ? vehicleExit(driving.car,layout,obstacles)
        : null;

      lifecycle = stepPatrolLifecycle(
        lifecycle,{
          vehicleStopped:Math.abs(driving.car.speed)<.01,
          parkingSafe:safe,
          exitSafe:!!exit && canWalkVerse(exit,solids),
        },dt,
      );

      if (lifecycle.phase === 'foot-patrol' && exit) {
        walking = createPatrolWalking(exit);
      }

      break;
    }

    case 'blocked':
      lifecycle = stepPatrolLifecycle(
        lifecycle,{obstructed:false},dt,
      );

      retryElapsed = lifecycle.phase === 'blocked'
        ? retryElapsed + dt : 0;

      break;

    default:
      break;
  }

  if (lifecycle.phase !== 'blocked') {
    retryElapsed = 0;
  }

  return {
    lifecycle,
    walking,
    driving,
    retryElapsed,
    maneuverStage,
  };
}
