import type {Rect} from './district-layout';
import type {VerseLayout} from './verse-layout';
import {
  canDriveAt,
  vehicleExit,
  type VehicleState,
} from './verse-vehicle';
import {routeToPin} from './verse-gps';
import {parkingBayForSector} from './troo-pd-parking';
import {
  planAutoDrive,
  startAutoDrive,
  stepAutoDrive,
  type AutoPlan,
  type AutoProgress,
} from './verse-autopilot';
import {
  TROO_PD_SECTORS,
  TROO_PD_POLICY,
} from './troo-pd-config';

export type PatrolDrivingState = Readonly<{
  car: VehicleState;
  sectorIndex: number;
  completedSectors: number;
  completedCycles: number;
  plan: AutoPlan | null;
  progress: AutoProgress | null;
  status: 'idle' | 'driving' | 'arrived' | 'blocked';
}>;

export function createPatrolDriving(
  car: VehicleState,
): PatrolDrivingState {
  return {
    car: {...car, speed: 0, steer: 0},
    sectorIndex: 0,
    completedSectors: 0,
    completedCycles: 0,
    plan: null,
    progress: null,
    status: 'idle',
  };
}

function stopPatrol(
  state: PatrolDrivingState,
): PatrolDrivingState {
  return {
    ...state,
    car: {...state.car, speed: 0, steer: 0},
    plan: null,
    progress: null,
    status: 'blocked',
  };
}

export function beginPatrolLeg(
  state: PatrolDrivingState,
  layout: VerseLayout,
  obstacles: readonly Rect[] = [],
): PatrolDrivingState {
  if (
    state.status === 'driving' ||
    state.status === 'arrived' ||
    Math.abs(state.car.speed) > .01
  ) return state;

  const sector = TROO_PD_SECTORS[state.sectorIndex];

  if (!sector) return stopPatrol(state);

  const bay = parkingBayForSector(sector.id);

  if (!bay) return stopPatrol(state);

  const approach = {
    x: bay.streetCenter.x - Math.sin(bay.yaw)*12,
    z: bay.streetCenter.z - Math.cos(bay.yaw)*12,
  };

  const route = routeToPin(state.car, approach, layout);

  if (!route) return stopPatrol(state);

  const plan = planAutoDrive(
    state.car, route, layout, obstacles,
  );

  if (!plan) return stopPatrol(state);

  return {
    ...state,
    plan,
    progress: startAutoDrive(plan),
    status: 'driving',
  };
}

export function advancePatrolDriving(
  state: PatrolDrivingState,
  layout: VerseLayout,
  delta: number,
  obstacles: readonly Rect[] = [],
): PatrolDrivingState {
  if (
    state.status !== 'driving' ||
    !state.plan ||
    !state.progress ||
    !Number.isFinite(delta) ||
    delta <= 0
  ) return state;

  const dt = Math.min(
    delta,
    TROO_PD_POLICY.maximumDeltaSeconds,
  );

  const next = stepAutoDrive(
    state.car,
    state.plan,
    state.progress,
    dt,
    obstacles,
  );

  if (
    next.state.status === 'blocked' ||
    !canDriveAt(next.car, [], obstacles)
  ) return stopPatrol(state);

  if (next.state.status === 'arrived') {
    if (
      Math.abs(next.car.speed) > .01 ||
      !vehicleExit(next.car, layout, obstacles)
    ) {
      return stopPatrol({...state, car: next.car});
    }

    return {
      ...state,
      car: next.car,
      progress: next.state,
      status: 'arrived',
    };
  }

  return {
    ...state,
    car: next.car,
    progress: next.state,
  };
}

export function completePatrolLeg(
  state: PatrolDrivingState,
): PatrolDrivingState {
  if (
    state.status !== 'arrived' ||
    Math.abs(state.car.speed) > .01
  ) return state;

  const sectorIndex =
    (state.sectorIndex + 1) % TROO_PD_SECTORS.length;

  return {
    ...state,
    sectorIndex,
    completedSectors: state.completedSectors + 1,
    completedCycles:
      state.completedCycles + (sectorIndex === 0 ? 1 : 0),
    plan: null,
    progress: null,
    status: 'idle',
  };
}
