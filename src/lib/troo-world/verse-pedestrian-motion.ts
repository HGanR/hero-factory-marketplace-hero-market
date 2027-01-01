export const PEDESTRIAN_MOTION = Object.freeze({
  gravity: 9.81,
  jumpVelocity: 4.1,
  runMultiplier: 1.65,
  touchSprintDelay: .8,
  maximumStep: .1
});

export type PedestrianMotionState = {
  height: number;
  velocity: number;
  runToggled: boolean;
  runHeld: boolean;
  jumpHeld: boolean;
  touchSeconds: number;
};

export type PedestrianMotionInput = {
  enabled: boolean;
  canJump: boolean;
  moving: boolean;
  runHeld: boolean;
  shiftHeld: boolean;
  jumpHeld: boolean;
  touchMoving: boolean;
};

export function initialPedestrianMotion(): PedestrianMotionState {
  return {
    height: 0,
    velocity: 0,
    runToggled: false,
    runHeld: false,
    jumpHeld: false,
    touchSeconds: 0
  };
}

export function stepPedestrianMotion(
  previous: PedestrianMotionState,
  input: PedestrianMotionInput,
  elapsed: number
) {
  const dt = Number.isFinite(elapsed)
    ? Math.max(0, Math.min(elapsed, PEDESTRIAN_MOTION.maximumStep))
    : 0;

  if (!input.enabled) {
    return {
      state: {
        ...initialPedestrianMotion(),
        runHeld: input.runHeld,
        jumpHeld: input.jumpHeld
      },
      running: false,
      airborne: false,
      speedMultiplier: 1
    };
  }

  const state = {
    ...previous,
    runHeld: input.runHeld,
    jumpHeld: input.jumpHeld
  };

  if (input.runHeld && !previous.runHeld) {
    state.runToggled = !state.runToggled;
  }

  state.touchSeconds = input.moving && input.touchMoving
    ? Math.min(
        PEDESTRIAN_MOTION.touchSprintDelay,
        previous.touchSeconds + dt
      )
    : 0;

  const running = input.moving && (
    state.runToggled ||
    input.shiftHeld ||
    state.touchSeconds >= PEDESTRIAN_MOTION.touchSprintDelay - 1e-8
  );

  if (!input.canJump) {
    state.height = 0;
    state.velocity = 0;
  } else {
    const grounded =
      state.height === 0 && state.velocity === 0;

    if (grounded && input.jumpHeld && !previous.jumpHeld) {
      state.velocity = PEDESTRIAN_MOTION.jumpVelocity;
    }

    if (state.height > 0 || state.velocity > 0) {
      state.height += state.velocity * dt
        - .5 * PEDESTRIAN_MOTION.gravity * dt * dt;

      state.velocity -= PEDESTRIAN_MOTION.gravity * dt;

      if (state.height <= 0 && state.velocity <= 0) {
        state.height = 0;
        state.velocity = 0;
      }
    }
  }

  return {
    state,
    running,
    airborne: state.height > 0 || state.velocity > 0,
    speedMultiplier: running
      ? PEDESTRIAN_MOTION.runMultiplier
      : 1
  };
}
