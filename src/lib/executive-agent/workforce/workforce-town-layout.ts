import {
  BUILDING_IDS,
  GREEN_WORLD_ID,
  validateLayout,
} from "../../troo-world/green-terrain-layout";

import {
  findLandingStudioPlacement,
  type StudioDestination,
} from "../../troo-world/landing-destination";

const BUILDING_NAMES: Record<
  typeof BUILDING_IDS[number],
  string
> = {
  "nexus-tower": "Nexus Tower",
  "meridian-tower": "Meridian Tower",
  "troothhertz-tower": "TroothHertz Tower",
  "stadium-elyseum": "Stadium Elyseum",
  "veritas-school": "Veritas School",
};

const STUDIO_SERVICES: readonly {
  destination: StudioDestination;
  title: string;
}[] = [
  {
    destination: "sovereign-id",
    title: "Sovereign ID",
  },
  {
    destination: "recording-studio",
    title: "Recording Studio",
  },
  {
    destination: "ai-agent-studio",
    title: "AI Agent Studio",
  },
];

export type TownPlacement = {
  worldId: string;
  buildingId: string;
  name: string;
  kind: "permanent-building" | "imported-model";
  classification:
    | "confirmed-building"
    | "verified-studio"
    | "unclassified";
  visible: boolean;
  serviceDestinations: string[];
};

export function resolveWorkforceTownLayout(
  snapshot: {
    revision: number;
    layout: unknown;
  } | null
) {
  if (snapshot === null) {
    return {
      worldId: GREEN_WORLD_ID,
      sourceStatus: "missing" as const,
      revision: null,
      placements: [] as TownPlacement[],
      summary: {
        visibleBuildings: null,
        importedModels: null,
        verifiedStudios: null,
        unclassifiedImports: null,
      },
    };
  }

  if (
    !Number.isSafeInteger(snapshot.revision) ||
    snapshot.revision < 0
  ) {
    throw new Error("Invalid town snapshot revision");
  }

  const layout = validateLayout(snapshot.layout);

  const placements: TownPlacement[] =
    BUILDING_IDS.map(id => ({
      worldId: GREEN_WORLD_ID,
      buildingId: id,
      name: BUILDING_NAMES[id],
      kind: "permanent-building",
      classification: "confirmed-building",
      visible: layout.buildings[id].visible,
      serviceDestinations:
        id === "stadium-elyseum" &&
        layout.buildings[id].visible
          ? ["stadium"]
          : [],
    }));

  const verifiedStudios = new Map<
    string,
    { title: string; destination: string }
  >();

  for (const service of STUDIO_SERVICES) {
    const placement = findLandingStudioPlacement(
      service.destination,
      layout.imports
    );

    if (placement) {
      verifiedStudios.set(
        placement.elementKey,
        service
      );
    }
  }

  for (const placement of layout.imports) {
    const studio = verifiedStudios.get(
      placement.elementKey
    );

    placements.push({
      worldId: GREEN_WORLD_ID,
      buildingId: placement.elementKey,
      name:
        placement.businessSign ??
        studio?.title ??
        placement.elementKey,
      kind: "imported-model",
      classification:
        studio ? "verified-studio" : "unclassified",
      visible: true,
      serviceDestinations:
        studio ? [studio.destination] : [],
    });
  }

  return {
    worldId: GREEN_WORLD_ID,
    sourceStatus: "available" as const,
    revision: snapshot.revision,
    placements,
    summary: {
      visibleBuildings: placements.filter(
        p =>
          p.visible &&
          p.classification !== "unclassified"
      ).length,
      importedModels: layout.imports.length,
      verifiedStudios: verifiedStudios.size,
      unclassifiedImports: placements.filter(
        p => p.classification === "unclassified"
      ).length,
    },
  };
}
