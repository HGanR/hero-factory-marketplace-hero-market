/**
 * Allowlisted public showroom entrances. Keep unverified models out of this
 * registry until their walkable interiors and placement transforms are tested.
 */
const STUDIO_MODELS = {
  "sovereign-id": "/models/world-assets/TROO_ID_STUDIO_V1.glb",
  "recording-studio": "/models/world-assets/troo_town_recording_studio.glb",
  "ai-agent-studio": "/models/world-assets/TROO-Studio-V9-Materials.glb",
} as const;

export type StudioDestination = keyof typeof STUDIO_MODELS;
export type LandingDestination = StudioDestination | "stadium" | "executive-office";

export function parseLandingDestination(value: string | null): LandingDestination | null {
  return value === "sovereign-id" || value === "recording-studio" || value === "ai-agent-studio" || value === "stadium" || value === "executive-office"
    ? value
    : null;
}

export function landingDestinationForService(service: string): LandingDestination | null {
  switch (service) {
    case "Sovereign ID": return "sovereign-id";
    case "Recording Studio": return "recording-studio";
    case "AI Agent Studio": return "ai-agent-studio";
    case "Hosting & Virtual Events": return "stadium";
    default: return null;
  }
}

export function landingTownHref(service: string): string | null {
  const destination = landingDestinationForService(service);
  return destination ? `/troo-town?destination=${destination}` : null;
}

/** Primary Explanation Card action: enter an approved showroom directly. */
export function landingExplanationHref(service: string, fallback: string): string {
  return service === "Recording Studio" || service === "Hosting & Virtual Events"
    ? landingTownHref(service) ?? fallback
    : fallback;
}

/** Resolve the actual saved placement, not hardcoded world-space coordinates. */
export function findLandingStudioPlacement<T extends { glbUrl: string }>(
  destination: StudioDestination,
  placements: readonly T[],
): T | null {
  const candidates = placements.filter(p => p.glbUrl.split(/[?#]/)[0] === STUDIO_MODELS[destination]);
  // An ambiguous or absent placement must not send a visitor into the wrong building.
  return candidates.length === 1 ? candidates[0] : null;
}

