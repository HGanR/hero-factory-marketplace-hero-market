import type { ExecutiveCommandPromptId } from "./executive-command-prompts";
import type { ExecutiveSubjectId } from "./executive-subject-nav";

/** The dock owns ordinary desk navigation. The command drawer owns
 * cross-desk executive oversight. The full prompt registry remains intact
 * for voice commands and the context menu in each desk. */
export const EXECUTIVE_DOCK_PROMPTS: Record<ExecutiveSubjectId, ExecutiveCommandPromptId> = {
  command_center: "command_center",
  crm_intelligence: "subject_workspace",
  ai_agents: "agent_activity",
  site_builder: "website_fulfillment",
  analytics: "analytics",
  inbox: "inbox_signals",
  tasks: "task_queue",
  trust_jarva: "trust_fulfillment",
  smart_trust: "revenue_os_smart_trust",
  revenue_os: "bentley_campaign",
  troo_town: "troo_town_desk",
  settings: "system_voice",
  new_command: "command_agent_chat",
};

export const EXECUTIVE_PRIMARY_MODULES: ExecutiveCommandPromptId[] = [
  "executive_briefing", "agent_network", "kpi_forecasting",
  "multi_agent_workflows", "operational_memory", "pending_approvals",
  "new_registrations",
];
/** Secondary oversight modules are intentionally not duplicate dock entries. */
export const EXECUTIVE_SECONDARY_MODULES: ExecutiveCommandPromptId[] = [
  "executive_posture", "operations_briefing", "operators_delegation",
  "simulation_intelligence", "planning", "incidents_governance", "automation",
  "decision_queue", "gps", "threads", "operational_thread",
  "revenue_overview", "conversations_signals",
];

/** Retain specialized access inside the relevant desk; no action or permission changes. */
export const EXECUTIVE_DESK_EXTRA_PROMPTS: Partial<Record<ExecutiveSubjectId, ExecutiveCommandPromptId[]>> = {
  crm_intelligence: ["new_registrations", "conversations_signals", "gps", "threads"],
  ai_agents: ["agent_network", "command_agent_chat"],
  revenue_os: ["revenue_overview"],
  tasks: ["decision_queue", "pending_approvals"],
  inbox: ["new_registrations"],
};

export type SkipperVoicePresence = "idle" | "listening" | "processing" | "speaking";
/** A live mic is not evidence of speech. Materialize only during an actual
 * voice interaction, including dictation, processing, and TTS playback. */
export function resolveSkipperVoicePresence(input: {
  listening: boolean;
  userSpeaking: boolean;
  dictating: boolean;
  voiceProcessing: boolean;
  outputSpeaking: boolean;
}): SkipperVoicePresence {
  if (input.outputSpeaking) return "speaking";
  if (input.voiceProcessing) return "processing";
  if (input.dictating || (input.listening && input.userSpeaking)) return "listening";
  return "idle";
}
