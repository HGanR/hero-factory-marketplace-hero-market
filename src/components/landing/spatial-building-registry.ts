
export type SpatialBuilding = {
  service: string;
  modelUrl: string;
  optimized: boolean;
  enabled: boolean;
};

export const SPATIAL_BUILDINGS:
  Record<string, SpatialBuilding> = {
  "Sovereign ID": {
    service: "Sovereign ID",
    modelUrl: "/models/world-assets/TROO_ID_STUDIO_V1.glb",
    optimized: false,
    enabled: true,
  },
  "Digital Trust & Smart Trust OS": {
    "service": "Digital Trust & Smart Trust OS",
    "modelUrl": "/models/world-assets/SMART_TRUST_HQ_V5.glb",
    "optimized": false,
    "enabled": true
  },
  "AI Agent Studio": {
    "service": "AI Agent Studio",
    "modelUrl": "/models/world-assets/TROO-Studio-V9-Materials.glb",
    "optimized": false,
    "enabled": true
  },
  "Financial Readiness": {
    "service": "Financial Readiness",
    "modelUrl": "/models/world-assets/TAX_PREPARATION_CENTER_V1.glb",
    "optimized": false,
    "enabled": true
  },
  "NFT Studio & Digital Assets": {
    "service": "NFT Studio & Digital Assets",
    "modelUrl": "/models/world-assets/NFT_STUDIO_V4.glb",
    "optimized": false,
    "enabled": true
  },
  "Seal Maker Studio": {
    "service": "Seal Maker Studio",
    "modelUrl": "/models/world-assets/SEAL_MAKER_STUDIOS_V1.glb",
    "optimized": false,
    "enabled": true
  },
  "Education & Community": {
    service: "Education & Community",
    modelUrl: "procedural:veritas-education",
    optimized: false,
    enabled: true,
  },
  "Hosting & Virtual Events": {
    "service": "Hosting & Virtual Events",
    "modelUrl": "/models/world-assets/stadium-elyseum.glb",
    "optimized": false,
    "enabled": true
  },
  "Recording Studio": {
    service: "Recording Studio",
    modelUrl: "/models/world-assets/troo_town_recording_studio.glb",
    optimized: false,
    enabled: true,
  }
};

export function getSpatialBuilding(
  service: string
): SpatialBuilding | undefined {
  const building = SPATIAL_BUILDINGS[service];
  return building?.enabled ? building : undefined;
}
