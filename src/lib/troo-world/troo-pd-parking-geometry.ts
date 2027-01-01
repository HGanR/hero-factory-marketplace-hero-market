import type {Point, Rect} from './district-layout';
import type {PatrolSectorId} from './troo-pd-config';

export type PatrolParkingBay = Readonly<{
  id: string;
  sector: PatrolSectorId;
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  exit: Point;
  streetCenter: Point;
}>;

export const TROO_PD_PARKING_BAYS:
  readonly PatrolParkingBay[] = [
  {
    id: 'PD-N01',
    sector: 'north',
    x: -9,
    z: -84,
    w: 5.2,
    d: 16,
    yaw: 0,
    exit: {x: -12.6, z: -84},
    streetCenter: {x: 0, z: -84},
  },
  {
    id: 'PD-E01',
    sector: 'east',
    x: 184,
    z: 90.4,
    w: 16,
    d: 5.2,
    yaw: Math.PI / 2,
    exit: {x: 184, z: 86.8},
    streetCenter: {x: 184, z: 98},
  },
  {
    id: 'PD-S01',
    sector: 'south',
    x: -9,
    z: 200,
    w: 5.2,
    d: 16,
    yaw: 0,
    exit: {x: -12.6, z: 200},
    streetCenter: {x: 0, z: 200},
  },
  {
    id: 'PD-W01',
    sector: 'west',
    x: -184,
    z: 90.4,
    w: 16,
    d: 5.2,
    yaw: Math.PI / 2,
    exit: {x: -184, z: 86.8},
    streetCenter: {x: -184, z: 98},
  },
];

export function parkingBounds(
  bay: PatrolParkingBay,
): Rect {
  return {
    minX: bay.x - bay.w / 2,
    maxX: bay.x + bay.w / 2,
    minZ: bay.z - bay.d / 2,
    maxZ: bay.z + bay.d / 2,
  };
}
