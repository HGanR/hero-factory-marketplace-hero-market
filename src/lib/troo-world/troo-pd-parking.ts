import type {Rect} from './district-layout';

import {
  vehicleFootprint,
  type VehicleState,
} from './verse-vehicle';

import type {
  PatrolSectorId,
} from './troo-pd-config';

import {
  TROO_PD_PARKING_BAYS,
  parkingBounds,
  type PatrolParkingBay,
} from './troo-pd-parking-geometry';

export {
  TROO_PD_PARKING_BAYS,
  parkingBounds,
  type PatrolParkingBay,
} from './troo-pd-parking-geometry';

export function parkingBayForSector(
  sector: PatrolSectorId,
): PatrolParkingBay | null {
  return TROO_PD_PARKING_BAYS.find(
    bay => bay.sector === sector,
  ) ?? null;
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}

export function parkingBayAvailable(
  bay: PatrolParkingBay,
  obstacles: readonly Rect[],
): boolean {
  const bounds = parkingBounds(bay);

  return !obstacles.some(r => {
    if (
      ![r.minX, r.maxX, r.minZ, r.maxZ]
        .every(Number.isFinite) ||
      r.minX > r.maxX ||
      r.minZ > r.maxZ
    ) return true;

    return overlaps(bounds, r);
  });
}

export function isPatrolVehicleParked(
  car: VehicleState,
  bay: PatrolParkingBay,
  obstacles: readonly Rect[] = [],
): boolean {
  if (
    ![car.x, car.z, car.yaw, car.speed, car.steer]
      .every(Number.isFinite) ||
    Math.abs(car.speed) >= .01 ||
    !parkingBayAvailable(bay, obstacles)
  ) return false;

  const alignment = Math.abs(
    Math.sin(car.yaw - bay.yaw),
  );

  if (alignment > .15) return false;

  const bounds = parkingBounds(bay);
  const body = vehicleFootprint(car);
  const margin = .25;

  return (
    body.minX >= bounds.minX + margin &&
    body.maxX <= bounds.maxX - margin &&
    body.minZ >= bounds.minZ + margin &&
    body.maxZ <= bounds.maxZ - margin
  );
}
