/**
 * TROO PD autonomous patrol configuration.
 * NPC assignments are independent of member vehicle permissions.
 */

export type PatrolSectorId =
  | 'north'
  | 'east'
  | 'south'
  | 'west';

export type PatrolSector = Readonly<{
  id: PatrolSectorId;
  name: string;
  x: number;
  z: number;
}>;

export const TROO_PD_SECTORS = [
  {id: 'north', name: 'North Sector', x: 0, z: -98},
  {id: 'east', name: 'East Sector', x: 197, z: 98},
  {id: 'south', name: 'South Sector', x: 0, z: 200},
  {id: 'west', name: 'West Sector', x: -197, z: 98},
] as const satisfies readonly PatrolSector[];

export const TROO_PD_VEHICLES = {
  'patrol-suv-001': {
    id: 'patrol-suv-001',
    name: 'TROO PD Patrol SUV 001',
    kind: 'suv',
    model: '/troo-verse/troo-pd/vehicles/patrol-suv-001.glb',
    npcOnly: true,
  },
  'patrol-sedan-002': {
    id: 'patrol-sedan-002',
    name: 'TROO PD Patrol Sedan 002',
    kind: 'sedan',
    model: '/troo-verse/troo-pd/vehicles/patrol-sedan-002.glb',
    npcOnly: true,
  },
} as const;

export type PatrolVehicleId = keyof typeof TROO_PD_VEHICLES;

export type PatrolOfficer = Readonly<{
  id: string;
  name: string;
  department: 'TROO PD';
  vehicleId: PatrolVehicleId;
  model: string;
  walkModel: string;
  runModel: string;
  sectors: readonly PatrolSectorId[];
  visitorInteraction: false;
}>;

export const TROO_PD_OFFICERS = [
  {
    id: 'officer-001',
    name: 'Officer 001',
    department: 'TROO PD',
    vehicleId: 'patrol-suv-001',
    model: '/troo-verse/troo-pd/officers/officer-001.glb',
    walkModel: '/troo-verse/troo-pd/officers/officer-001-walk.glb',
    runModel: '/troo-verse/troo-pd/officers/officer-001-run.glb',
    sectors: ['north', 'east', 'south', 'west'],
    visitorInteraction: false,
  },
] as const satisfies readonly PatrolOfficer[];

export type PatrolPhase =
  | 'initializing'
  | 'foot-patrol'
  | 'approaching-vehicle'
  | 'boarding'
  | 'vehicle-patrol'
  | 'parking'
  | 'exiting'
  | 'blocked'
  | 'off-duty';

export const TROO_PD_POLICY = {
  walkSpeed: 1.4,
  boardingSeconds: 1.5,
  exitingSeconds: 1.5,
  footPatrolSeconds: 45,
  blockedRetrySeconds: 5,
  maximumDeltaSeconds: 0.05,
  routineEmergencyLights: false,
  visitorInteraction: false,
} as const;
