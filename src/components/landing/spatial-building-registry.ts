export type SpatialBuilding = {
  service: string;
  modelUrl: string;
  optimized: boolean;
  enabled: boolean;
};

export const SPATIAL_BUILDINGS: Record<number, SpatialBuilding> = {
  0: {
    service: "Digital Trust",
    modelUrl: "/models/world-assets/TROO_CENTER_V6.glb",
    optimized: false,
    enabled: false,
  },
  2: {
    service: "Smart Trust OS",
    modelUrl: "/models/world-assets/SMART_TRUST_HQ_V5.glb",
    optimized: false,
    enabled: true,
  },
  4: {
    service: "AI Agent Studio",
    modelUrl: "/models/world-assets/TROO_AI_STUDIOS_V7.glb",
    optimized: false,
    enabled: false,
  },
  6: {
    service: "NFT Studio & Digital Assets",
    modelUrl: "/models/world-assets/NFT_STUDIO_V4.glb",
    optimized: false,
    enabled: true,
  },
};

export function getSpatialBuilding(
  index: number
): SpatialBuilding | undefined {
  const building = SPATIAL_BUILDINGS[index];

  return building?.enabled ? building : undefined;
}
