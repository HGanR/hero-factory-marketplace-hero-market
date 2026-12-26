import type { AgentIntelligenceRecord } from "../agent-intelligence-bus";
import type { WorkforceAgent } from "./workforce-registry";

type DeskSlot = { routeKey: string; displayName: string; domainLabel: string };
export type NetworkNode =
  | { source: "desk"; key: string; name: string; domain: string; status: string; intelligence: AgentIntelligenceRecord | null }
  | { source: "registry"; key: string; name: string; status: string; agent: WorkforceAgent };

const executiveKeys = new Set(["skipper", "executive_admin"]);
function isExecutive(name: string) {
  return /^(?:skipper|executive[ _-]+admin(?:istration)?)$/i.test(name.trim());
}

/** View composition only: a configured desk slot is not an owned agent or
 * proof of execution. Never join distinct identities by display name. */
export function buildWorkforceNetworkView(
  slots: readonly DeskSlot[],
  metrics: readonly AgentIntelligenceRecord[],
  ownedAgents: readonly WorkforceAgent[] | null,
): NetworkNode[] {
  const nodes: NetworkNode[] = [];
  const seen = new Set<string>();
  for (const slot of slots) {
    if (executiveKeys.has(slot.routeKey) || isExecutive(slot.displayName) || seen.has(slot.routeKey)) continue;
    seen.add(slot.routeKey);
    const record = metrics.find(row => row.agentKey === slot.routeKey && row.source !== "not_configured") ?? null;
    nodes.push({source:"desk",key:"desk:"+slot.routeKey,name:slot.displayName,domain:slot.domainLabel,status:record?.status ?? "unknown",intelligence:record});
  }
  for (const agent of ownedAgents ?? []) {
    if (isExecutive(agent.name) || agent.runtimeType?.trim().toLowerCase() === "executive_admin") continue;
    nodes.push({source:"registry",key:"registry:"+agent.id,name:agent.name,status:agent.status,agent});
  }
  return nodes;
}
