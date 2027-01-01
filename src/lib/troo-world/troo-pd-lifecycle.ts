import {
  TROO_PD_POLICY,
  type PatrolPhase,
} from './troo-pd-config';

export type PatrolLifecycle = Readonly<{
  phase: PatrolPhase;
  elapsed: number;
  occupied: boolean;
  completedStops: number;
  resumePhase: PatrolPhase | null;
}>;

export type PatrolObservation = Readonly<{
  ready?: boolean;
  footRouteComplete?: boolean;
  atVehicle?: boolean;
  boardingSafe?: boolean;
  vehicleStopped?: boolean;
  destinationReached?: boolean;
  parkingSafe?: boolean;
  exitSafe?: boolean;
  obstructed?: boolean;
}>;

export function createPatrolLifecycle(): PatrolLifecycle {
  return {
    phase: 'initializing',
    elapsed: 0,
    occupied: false,
    completedStops: 0,
    resumePhase: null,
  };
}

function transition(
  state: PatrolLifecycle,
  phase: PatrolPhase,
  patch: Partial<PatrolLifecycle> = {},
): PatrolLifecycle {
  return {
    ...state,
    phase,
    elapsed: 0,
    resumePhase: null,
    ...patch,
  };
}

export function stepPatrolLifecycle(
  state: PatrolLifecycle,
  observation: PatrolObservation,
  delta: number,
): PatrolLifecycle {
  if (!Number.isFinite(delta) || delta <= 0) {
    return state;
  }

  if (state.phase === 'off-duty') return state;

  const dt = Math.min(
    delta,
    TROO_PD_POLICY.maximumDeltaSeconds,
  );

  const next = {
    ...state,
    elapsed: state.elapsed + dt,
  };

  if (
    observation.obstructed &&
    state.phase !== 'blocked'
  ) {
    return transition(state, 'blocked', {
      resumePhase: state.phase,
    });
  }

  switch (state.phase) {
    case 'initializing':
      return observation.ready
        ? transition(next, 'foot-patrol')
        : next;

    case 'foot-patrol':
      return (
        next.elapsed >= TROO_PD_POLICY.footPatrolSeconds &&
        observation.footRouteComplete
      )
        ? transition(next, 'approaching-vehicle')
        : next;

    case 'approaching-vehicle':
      return (
        observation.atVehicle &&
        observation.vehicleStopped &&
        observation.boardingSafe
      )
        ? transition(next, 'boarding')
        : next;

    case 'boarding':
      if (
        !observation.atVehicle ||
        !observation.vehicleStopped ||
        !observation.boardingSafe
      ) {
        return transition(next, 'approaching-vehicle');
      }

      return next.elapsed >= TROO_PD_POLICY.boardingSeconds
        ? transition(next, 'vehicle-patrol', {
            occupied: true,
          })
        : next;

    case 'vehicle-patrol':
      return (
        observation.destinationReached &&
        observation.vehicleStopped
      )
        ? transition(next, 'parking')
        : next;

    case 'parking':
      return (
        observation.vehicleStopped &&
        observation.parkingSafe &&
        observation.exitSafe
      )
        ? transition(next, 'exiting')
        : next;

    case 'exiting':
      if (
        !observation.vehicleStopped ||
        !observation.parkingSafe ||
        !observation.exitSafe
      ) {
        return transition(next, 'parking');
      }

      return next.elapsed >= TROO_PD_POLICY.exitingSeconds
        ? transition(next, 'foot-patrol', {
            occupied: false,
            completedStops: state.completedStops + 1,
          })
        : next;

    case 'blocked':
      return (
        !observation.obstructed &&
        state.resumePhase &&
        next.elapsed >= TROO_PD_POLICY.blockedRetrySeconds
      )
        ? transition(next, state.resumePhase)
        : next;

    default:
      return state;
  }
}
