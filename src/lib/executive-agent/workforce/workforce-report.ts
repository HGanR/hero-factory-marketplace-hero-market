import type {
  ExecutiveWorkforceIntelligence,
} from "./workforce-intelligence-reader";

const MAX_NAMES = 12;
const MAX_NAME_LENGTH = 120;

function safeLabel(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/[<>{}`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH) || "Unnamed record";
}

function count(value: number | null | undefined): string {
  return value == null ? "unknown" : String(value);
}

function names(values: readonly string[]): string {
  if (!values.length) return "none recorded";

  const visible = values
    .slice(0, MAX_NAMES)
    .map(safeLabel)
    .join(", ");

  const remaining = values.length - MAX_NAMES;

  return remaining > 0
    ? `${visible}, and ${remaining} more`
    : visible;
}

export function formatWorkforceReport(
  data: ExecutiveWorkforceIntelligence,
  prompt = ""
): string {
  const p = prompt.toLowerCase();
  const { workforce, town } = data;
  const summary = workforce.summary;
  const agents = workforce.agents;

  const assets = new Map(
    workforce.visualAssets.map(asset => [
      asset.agentId,
      asset,
    ])
  );

  const parts: string[] = [
    "Owner-scoped workforce report.",
    `Registered AI agents: ${count(summary.totalAgents)}.`,
    `Agents with building bindings: ${count(summary.assignedAgents)}.`,
    `Agents without building bindings: ${count(summary.unassignedAgents)}.`,
    `Unresolved building bindings: ${count(summary.unresolvedBindings)}.`,
  ];

  if (workforce.bindingSourceStatus !== "available") {
    parts.push(
      "Building binding information is unavailable; assignment coverage cannot be confirmed."
    );
  }

  const townFocus =
    /\b(troo\s*town|true\s*town|buildings?|studios?|stadium|coverage|npcs?)\b/.test(p);

  const assetFocus =
    /\b(glbs?|avatars?|portraits?|characters?|animations?|profile images?|profile pictures?)\b/.test(p);

  const assignmentFocus =
    /\b(assign(?:ed|ment|ments)?|unassigned|bindings?|coverage)\b/.test(p);

  const generalReport =
    !p.trim() || /\b(report|overview|workforce)\b/.test(p);

  if (!townFocus || generalReport) {
    parts.push(
      `Registered agent names: ${names(agents.map(a => a.name))}.`
    );
  }

  if (assignmentFocus || generalReport) {
    if (workforce.bindingSourceStatus === "available") {
      parts.push(
        `Agents without recorded bindings: ${names(
          agents
            .filter(a => a.assignmentStatus === "unassigned")
            .map(a => a.name)
        )}.`
      );

      const assigned = agents.filter(
        a => a.assignmentStatus === "assigned"
      );

      parts.push(
        `Agents with recorded bindings: ${names(
          assigned.map(a =>
            `${a.name} (${a.assignments.length} bindings)`
          )
        )}.`
      );
    }
  }

  if (assetFocus || generalReport) {
    for (const kind of ["profile", "character"] as const) {
      const label = kind === "profile"
        ? "Profile image metadata"
        : "GLB character metadata";

      const available = agents.filter(
        a => assets.get(a.id)?.[kind].status === "available"
      );

      const missing = agents.filter(
        a => assets.get(a.id)?.[kind].status === "missing"
      );

      const unknown = agents.filter(
        a => {
          const status = assets.get(a.id)?.[kind].status;
          return status !== "available" && status !== "missing";
        }
      );

      parts.push(
        `${label}: ${available.length} available, ` +
        `${missing.length} missing, ${unknown.length} unknown.`
      );

      if (missing.length) {
        parts.push(
          `${label} missing for: ${names(missing.map(a => a.name))}.`
        );
      }

      if (unknown.length) {
        parts.push(
          `${label} unverified for: ${names(unknown.map(a => a.name))}.`
        );
      }
    }

    parts.push(
      "Asset metadata does not establish that an image or GLB renders successfully."
    );
  }

  if (townFocus || generalReport || assignmentFocus) {
    if (data.townSourceStatus === "environment-restricted") {
      parts.push(
        "Troo Town assignment intelligence is restricted in this environment."
      );
    } else if (!town) {
      parts.push(
        "Troo Town intelligence is unavailable."
      );
    } else {
      parts.push(
        `Troo Town recorded assignments: ${count(town.summary.recordedAssignments)}.`,
        `Visible buildings without assignment records: ${count(town.summary.buildingsWithoutAssignmentRecord)}.`,
        `Verified property-chat eligible assignments: ${count(town.summary.propertyChatEligibleAssignments)}.`
      );

      if (
        town.sources.placements === "available" &&
        town.sources.assignments === "available"
      ) {
        parts.push(
          `Buildings without recorded assignments: ${names(
            town.buildings
              .filter(b => b.assignmentStatus === "no-record")
              .map(b => b.name)
          )}.`
        );
      }

      const resolved = town.assignments.filter(
        a => a.npc !== null
      );

      if (resolved.length) {
        parts.push(
          `Resolved NPC assignments: ${names(
            resolved.map(a =>
              `${a.buildingName ?? a.buildingId}: ` +
              `${a.npc!.name} (${a.npc!.title ?? a.npc!.role}; ` +
              `${a.publicationStatus})`
            )
          )}.`
        );
      }

      if (town.sources.assignments === "available") {
        const unresolved = town.assignments.filter(
          a => a.agentStatus === "unresolved" ||
               a.agentStatus === "unknown" ||
               a.agentStatus === "unsupported-source"
        );

        parts.push(
          `Assignments requiring identity verification: ${unresolved.length}.`
        );
      }

      parts.push(
        "NPC identities are owner-scoped; unresolved assignments do not establish that a building has no agent."
      );
    }
  }

  if (/\bservices?\b/.test(p)) {
    parts.push(
      "A complete building service catalog has not yet been connected to this report."
    );
  }

  parts.push(
    "This report is advisory and does not authorize operational changes."
  );

  return parts.join("\n");
}
