import { parseWorkforceCreationCommand } from "./workforce/workforce-creation-command";
import { WORKFORCE_CREATION_ACTION, WORKFORCE_CREATION_TARGET } from "./workforce/workforce-creation-proposal";

import { formatWorkforceReport } from "./workforce/workforce-report";
import type { ExecutiveWorkforceIntelligence } from "./workforce/workforce-intelligence-reader";
import { isWorkforceIntelligenceRequest } from "./workforce/workforce-intent";
import "server-only";

import {
  isSkipperEmailRequest,
  filterSkipperCorrespondenceActions,
} from "./skipper-outreach-routing";


import {
  resolveSkipperOutreachProposal,
} from "./skipper-outreach-proposal";


import { randomUUID } from "crypto";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { insertExecutiveAgentAuditLog } from "@/lib/executive-agent/executive-agent-audit";
import { canInvokeReadTool, defaultExecutiveReadScopes, isWriteAction, type ExecutiveAgentScope } from "@/lib/executive-agent/executive-agent-policy";
import { insertExecutiveApproval } from "@/lib/executive-agent/executive-agent-approvals-store";
import { executiveAgentApprovals } from "@/lib/db/schema";
import type { ExecutiveMemorySuggestion } from "@/lib/executive-agent/executive-memory-suggestions";
import { buildSuggestedExecutiveMemoryItems } from "@/lib/executive-agent/executive-memory-suggestions";
import { planExecutiveIntent } from "@/lib/executive-agent/executive-agent-intent-planner";
import { formatExecutiveDeskContext } from "@/lib/executive-agent/executive-orchestrator-context";
import { formatActiveSkipperPromptOverlaysForPlanner } from "@/lib/executive-agent/skipper-learning-prompt-overlays";
import { listActiveSkipperPromptOverlaysForAdmin } from "@/lib/executive-agent/skipper-learning-store";
import * as Tools from "@/lib/executive-agent/executive-agent-tools";
import {
  pendingClientsQueueToolAuditOutput,
  type PendingClientsClaudeHandoffPublic,
} from "@/lib/executive-agent/pending-clients-handoff";
import { buildTimeAwareSkipperGreeting, isSimpleExecutiveGreeting } from "@/lib/executive-agent/executive-voice-phrases";
import { composeExecutiveOrchestratorAnswer } from "@/lib/executive-agent/executive-orchestrator-answer";

export type ExecutiveOrchestratorMode = "read" | "plan" | "write_request";

export type ExecutiveOrchestratorInput = {
  adminUserId: number;
  prompt: string;
  mode: ExecutiveOrchestratorMode;
  selectedClientId?: string | null;
  selectedCampaignId?: string | null;
  requestedTool?: string | null;
  /** When true, write intents are analyzed but not persisted to approvals (dry run). */
  dryRun?: boolean;
  /** UI agent filter — affects read-tool routing only; does not grant writes. */
  selectedAgents?: string[] | null;
  /** UI time window label — audit / future tool windows only. */
  selectedTimeRange?: string | null;
  /** UI dashboard mode — biases read tools; does not grant writes. */
  dashboardMode?: string | null;
  /** Audit channel: voice turns log separately; policy unchanged. */
  source?: "chat" | "voice";
};

export type ExecutiveOrchestratorResult = {
  answer: string;
  insights: Array<{ title: string; detail: string; data?: Record<string, unknown> }>;
  recommendedActions: Array<{ title: string; description: string; actionKey?: string }>;
  todos: Array<{ title: string; clientId?: string }>;
  charts: Array<{
    title: string;
    type: "bar" | "line" | "sparkline";
    series: Array<{ label: string; value: number }>;
  }>;
  referencedClients: string[];
  referencedAgents: string[];
  requiresApproval: Array<{ id: string; title: string; proposedAction: string }>;
  /** How the intent layer combined deterministic routing with the optional LLM planner. */
  plannerMeta: {
    reasoningMode: "deterministic" | "llm" | "llm_fallback";
    confidence: number;
    proposedApprovalsCount: number;
    /** Voice-only short paths (Executive Administration); never used for write execution. */
    voiceShortCircuit?:
      | "greeting"
      | "analytics_clarification"
      | "presence_greeting"
      | "voice_acknowledgement"
      | "operational_query"
      | "operational_followup";
    pendingVoiceIntent?: { intent: string; createdAt: string; [key: string]: unknown };
    voiceUiAction?: {
      type: "play_inbox_audio";
      messageId: string;
      attachmentId: string;
      url: string;
      filename: string;
      mimeType: string;
    };
    voiceOperationalData?: Record<string, unknown>;
    operationalTool?: string;
  };
  /** Suggested operational memory — never persisted by the orchestrator. */
  suggestedMemoryItems: ExecutiveMemorySuggestion[];
};

function enrichProposedWritePayload(
  action: string,
  payload: Record<string, unknown>,
  selectedClientId: string | null | undefined,
  selectedCampaignId: string | null | undefined,
): Record<string, unknown> {
  const out = { ...payload };
  const cid = selectedClientId?.trim() || "";
  const camp = selectedCampaignId?.trim() || "";
  if (cid && !String(out.clientId ?? "").trim()) {
    if (
      action === "createTodo" ||
      action === "assignFollowUp" ||
      action === "createSpecializedAgent" ||
      action === "updateClientStatus" ||
      action === "createSiteBuilderTask" ||
      action === "createTrustFulfillmentPacket" ||
      action === "triggerBentleyAnalysis"
    ) {
      out.clientId = cid;
    }
  }
  if (camp && !String(out.campaignId ?? "").trim()) {
    if (action === "triggerCampaignSync" || action === "triggerBentleyAnalysis") {
      out.campaignId = camp;
    }
  }
  return out;
}

async function runReadTool(
  name: keyof typeof Tools,
  ctx: Tools.ExecutiveToolContext,
  granted: Set<ExecutiveAgentScope>,
  db: MySql2Database<typeof schema>,
  adminUserId: number,
  prompt: string
): Promise<{ name: string; data: unknown } | null> {
  if (!canInvokeReadTool(name, granted)) return null;
  const auditId = randomUUID();
  const inputJson = JSON.stringify({ selectedClientId: ctx.selectedClientId, selectedCampaignId: ctx.selectedCampaignId });
  try {
    let data: unknown;
    switch (name) {
      case "getPendingAccounts":
        data = await Tools.getPendingAccounts(ctx);
        break;
      case "getPendingClientsQueue":
        data = await Tools.getPendingClientsQueue(ctx);
        break;
      case "getApprovedAccounts":
        data = await Tools.getApprovedAccounts(ctx);
        break;
      case "getActiveAccounts":
        data = await Tools.getActiveAccounts(ctx);
        break;
      case "getClientSummary":
        data = await Tools.getClientSummary(ctx);
        break;
      case "getClientTodos":
        data = await Tools.getClientTodos(ctx);
        break;
      case "getExecutiveWorkforceIntelligence":
        data = await Tools.getExecutiveWorkforceIntelligence(ctx);
        break;
      case "getAgentConversationSummary":
        data = await Tools.getAgentConversationSummary(ctx);
        break;
      case "getBentleyCampaignOutputs":
        data = await Tools.getBentleyCampaignOutputs(ctx);
        break;
      case "getBentleyExecutiveBridgeSummary":
        data = await Tools.getBentleyExecutiveBridgeSummary(ctx);
        break;
      case "getAiRevenueOsStatus":
        data = await Tools.getAiRevenueOsStatus(ctx);
        break;
      case "getSiteBuilderProjectStatus":
        data = await Tools.getSiteBuilderProjectStatus(ctx);
        break;
      case "getPlatformAnalyticsSummary":
        data = await Tools.getPlatformAnalyticsSummary(ctx);
        break;
      case "getInboxEngagementSummary":
        data = await Tools.getInboxEngagementSummary(ctx);
        break;
      case "getKnowledgeBaseSummary":
        data = await Tools.getKnowledgeBaseSummary(ctx);
        break;
      case "getClientFulfillmentOperations":
        data = await Tools.getClientFulfillmentOperations(ctx);
        break;
      case "getExecutiveFulfillmentOperationsOverview":
        data = await Tools.getExecutiveFulfillmentOperationsOverview(ctx);
        break;
      case "getExecutiveFulfillmentOperationsBriefing":
        data = await Tools.getExecutiveFulfillmentOperationsBriefing(ctx);
        break;
      case "getExecutiveFulfillmentOperationsMemoryInsights":
        data = await Tools.getExecutiveFulfillmentOperationsMemoryInsights(ctx);
        break;
      case "getExecutiveSubjectWorkspace":
        data = await Tools.getExecutiveSubjectWorkspace(ctx);
        break;
      case "getExecutiveOperationalThreads":
        data = await Tools.getExecutiveOperationalThreads(ctx);
        break;
      case "getExecutivePendingDecisions":
        data = await Tools.getExecutivePendingDecisions(ctx);
        break;
      case "getExecutiveOperationalTasks":
        data = await Tools.getExecutiveOperationalTasks(ctx);
        break;
      case "getExecutiveRevenueOsFulfillment":
        data = await Tools.getExecutiveRevenueOsFulfillment(ctx);
        break;
      case "getExecutiveSmartTrustFulfillment":
        data = await Tools.getExecutiveSmartTrustFulfillment(ctx);
        break;
      case "getExecutiveKpiOverview":
        data = await Tools.getExecutiveKpiOverview(ctx);
        break;
      case "getExecutiveKpiForecast":
        data = await Tools.getExecutiveKpiForecast(ctx);
        break;
      case "getExecutiveOperatorRegistry":
        data = await Tools.getExecutiveOperatorRegistry(ctx);
        break;
      case "getExecutiveOperatorWorkload":
        data = await Tools.getExecutiveOperatorWorkload(ctx);
        break;
      case "getExecutiveSimulationOverview":
        data = await Tools.getExecutiveSimulationOverview(ctx);
        break;
      case "runExecutiveSimulation":
        data = await Tools.runExecutiveSimulation(ctx);
        break;
      case "getExecutiveKnowledgeOverview":
        data = await Tools.getExecutiveKnowledgeOverview(ctx);
        break;
      case "getExecutiveKnowledgeClient":
        data = await Tools.getExecutiveKnowledgeClient(ctx);
        break;
      case "getExecutiveKnowledgeOperator":
        data = await Tools.getExecutiveKnowledgeOperator(ctx);
        break;
      case "getExecutivePlanningOverview":
        data = await Tools.getExecutivePlanningOverview(ctx);
        break;
      case "generateExecutivePlan":
        data = await Tools.generateExecutivePlan(ctx);
        break;
      case "getExecutiveCommandOverview":
        data = await Tools.getExecutiveCommandOverview(ctx);
        break;
      case "getExecutiveCommandIncidents":
        data = await Tools.getExecutiveCommandIncidents(ctx);
        break;
      case "getExecutiveCommandAlerts":
        data = await Tools.getExecutiveCommandAlerts(ctx);
        break;
      case "getJarvaActivityToday":
        data = await Tools.getJarvaActivityToday(ctx);
        break;
      case "getRealityActivityToday":
        data = await Tools.getRealityActivityToday(ctx);
        break;
      case "getExecutiveInboxNewMessages":
        data = await Tools.getExecutiveInboxNewMessages(ctx);
        break;
      case "playExecutiveInboxAudioAttachment":
        data = await Tools.playExecutiveInboxAudioAttachment(ctx, {
          messageId: "",
          attachmentId: "",
        });
        break;
      case "getNewRegistrationsToday":
        data = await Tools.getNewRegistrationsToday(ctx);
        break;
      case "getNewRegistrationPhoneQueue":
        data = await Tools.getNewRegistrationPhoneQueue(ctx);
        break;
      case "getNeuroSourceAnswer":
        data = await Tools.getNeuroSourceAnswer(ctx, prompt);
        break;
      default:
        return null;
    }
    const outputJson =
      name === "getPendingClientsQueue"
        ? pendingClientsQueueToolAuditOutput(
            (data as { claudeHandoff: PendingClientsClaudeHandoffPublic }).claudeHandoff,
          )
        : name === "getExecutiveWorkforceIntelligence"
          ? JSON.stringify({
              readOnly: true,
              accessScope: "authenticated-owner",
              workforceDetailsOmitted: true,
            })
          : JSON.stringify(data).slice(0, 50_000);
    await insertExecutiveAgentAuditLog(db, {
      id: auditId,
      adminUserId,
      prompt,
      toolName: name,
      actionType: "read_tool",
      targetType: "platform",
      inputJson,
      outputJson,
      approvalStatus: "not_required",
    });
    return { name, data };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await insertExecutiveAgentAuditLog(db, {
      id: auditId,
      adminUserId,
      prompt,
      toolName: name,
      actionType: "read_tool_error",
      inputJson,
      outputJson: JSON.stringify({ error: msg }).slice(0, 50_000),
      approvalStatus: "not_required",
    });
    return { name, data: { error: msg } };
  }
}

export async function runExecutiveOrchestrator(
  db: MySql2Database<typeof schema>,
  input: ExecutiveOrchestratorInput
): Promise<ExecutiveOrchestratorResult> {
  const granted = new Set<ExecutiveAgentScope>(defaultExecutiveReadScopes());
  const ctx: Tools.ExecutiveToolContext = {
    db,
    adminUserId: input.adminUserId,
    selectedClientId: input.selectedClientId?.trim() || null,
    selectedCampaignId: input.selectedCampaignId?.trim() || null,
  };

  const turnAuditId = randomUUID();
  await insertExecutiveAgentAuditLog(db, {
    id: turnAuditId,
    adminUserId: input.adminUserId,
    prompt: input.prompt,
    toolName: "orchestrator.turn",
    actionType: "chat",
    inputJson: JSON.stringify({
      mode: input.mode,
      requestedTool: input.requestedTool ?? null,
      dryRun: Boolean(input.dryRun),
      selectedAgents: input.selectedAgents ?? null,
      selectedTimeRange: input.selectedTimeRange ?? null,
      dashboardMode: input.dashboardMode ?? null,
      source: input.source ?? "chat",
    }),
    outputJson: null,
    approvalStatus: "not_required",
  });

  if (isSimpleExecutiveGreeting(input.prompt)) {
    return {
      answer: buildTimeAwareSkipperGreeting(input.prompt),
      insights: [],
      recommendedActions: [],
      todos: [],
      charts: [],
      referencedClients: [],
      referencedAgents: [],
      requiresApproval: [],
      plannerMeta: {
        reasoningMode: "deterministic",
        confidence: 1,
        proposedApprovalsCount: 0,
        voiceShortCircuit: "fresh_greeting",
        greetingOnly: true,
      },
      suggestedMemoryItems: [],
    };
  }

  const insights: ExecutiveOrchestratorResult["insights"] = [];
  const charts: ExecutiveOrchestratorResult["charts"] = [];
  const recommendedActions: ExecutiveOrchestratorResult["recommendedActions"] = [];
  const todos: ExecutiveOrchestratorResult["todos"] = [];
  const requiresApproval: ExecutiveOrchestratorResult["requiresApproval"] = [];
  const referencedClients: string[] = [];
  const referencedAgents: string[] = [];

  if (input.selectedClientId?.trim()) referencedClients.push(input.selectedClientId.trim());
  for (const a of input.selectedAgents ?? []) {
    const t = String(a).trim();
    if (t) referencedAgents.push(t);
  }

  const deskContext = await formatExecutiveDeskContext(db, {
    adminUserId: input.adminUserId,
    prompt: input.prompt,
    selectedAgents: input.selectedAgents ?? null,
    dashboardMode: input.dashboardMode ?? null,
    selectedTimeRange: input.selectedTimeRange ?? null,
  });
  const basePrompt = deskContext ? `${input.prompt}\n\n--- Executive desk context (read-only) ---\n${deskContext}` : input.prompt;

  const overlayRows = await listActiveSkipperPromptOverlaysForAdmin(db, input.adminUserId, 24);
  const overlayBlock = formatActiveSkipperPromptOverlaysForPlanner(
    overlayRows.map((r) => ({ title: r.title, content: r.content })),
  );
  const promptForIntent = overlayBlock.trim() ? `${basePrompt}\n\n${overlayBlock}` : basePrompt;

  const { plan: intentPlan, reasoningMode } = await planExecutiveIntent({
    prompt: promptForIntent,
    requestedTool: input.requestedTool,
    dashboardMode: input.dashboardMode ?? null,
    selectedAgents: input.selectedAgents ?? null,
    selectedTimeRange: input.selectedTimeRange ?? null,
    selectedClientId: input.selectedClientId ?? null,
    selectedCampaignId: input.selectedCampaignId ?? null,
    granted,
  });

  const readNames = intentPlan.readTools;
  const workforceRequested =
    isWorkforceIntelligenceRequest(input.prompt) ||
    readNames.includes("getExecutiveWorkforceIntelligence");

  let groundedWorkforceReport: string | undefined =
    workforceRequested
      ? "Workforce intelligence could not be verified for this request. No workforce counts or assignments can be confirmed."
      : undefined;
  for (const toolName of readNames) {
    const r = await runReadTool(toolName as keyof typeof Tools, ctx, granted, db, input.adminUserId, input.prompt);
    if (!r) continue;
    if (r.name === "getExecutiveWorkforceIntelligence") {
      try {
        const workforceData =
          r.data as ExecutiveWorkforceIntelligence;

        if (
          workforceData?.readOnly !== true ||
          workforceData.accessScope !== "authenticated-owner" ||
          !Array.isArray(workforceData.workforce?.agents) ||
          !Array.isArray(workforceData.workforce?.visualAssets)
        ) {
          throw new Error("Invalid workforce report source");
        }

        groundedWorkforceReport = formatWorkforceReport(
          workforceData,
          input.prompt
        );
      } catch {
        groundedWorkforceReport =
          "Workforce intelligence could not be verified for this request. No workforce counts or assignments can be confirmed.";
      }

      insights.push({
        title: r.name,
        detail: groundedWorkforceReport,
      });
    } else if (r.name === "getPendingClientsQueue") {
      const handoff = (r.data as { claudeHandoff: PendingClientsClaudeHandoffPublic }).claudeHandoff;
      insights.push({
        title: r.name,
        detail: handoff.summaryLine,
        data: handoff as unknown as Record<string, unknown>,
      });
    } else {
      insights.push({
        title: r.name,
        detail: typeof r.data === "object" && r.data && "message" in (r.data as object)
          ? String((r.data as { message?: string }).message ?? JSON.stringify(r.data).slice(0, 400))
          : JSON.stringify(r.data).slice(0, 400),
        data: typeof r.data === "object" && r.data ? (r.data as Record<string, unknown>) : undefined,
      });
    }
  }

  const pending = insights.find((i) => i.title === "getPendingAccounts")?.data as
    | { pendingAllTime?: number }
    | undefined;
  const approved = insights.find((i) => i.title === "getApprovedAccounts")?.data as
    | { approvedActive?: number }
    | undefined;
  if (pending || approved) {
    charts.push({
      title: "Accounts overview",
      type: "bar",
      series: [
        { label: "Pending (all time)", value: Number(pending?.pendingAllTime ?? 0) },
        { label: "Approved active", value: Number(approved?.approvedActive ?? 0) },
      ],
    });
  }

  const emailRequested = isSkipperEmailRequest(input.prompt);

  const proposedWrites = filterSkipperCorrespondenceActions(
    input.prompt,
    intentPlan.proposedActions.filter((w) => isWriteAction(w.action)),
  );

  const correspondenceIssues: string[] = [];

  const workforceCommand =
    parseWorkforceCreationCommand(
      input.prompt,
      input.mode
    );

  // Never accept a model-generated workforce creation
  // proposal outside the explicit command boundary.
  for (let i = proposedWrites.length - 1; i >= 0; i--) {
    if (
      proposedWrites[i].action ===
      WORKFORCE_CREATION_ACTION
    ) {
      proposedWrites.splice(i, 1);
    }
  }

  if (workforceCommand.recognized) {
    // Workforce creation is always an isolated proposal.
    proposedWrites.length = 0;

    if (workforceCommand.ok) {
      proposedWrites.push({
        action: workforceCommand.proposedAction,
        payload: workforceCommand.payload,
        title: workforceCommand.title,
      });
    } else {
      correspondenceIssues.push(
        workforceCommand.message
      );
    }
  }

  if (
    !workforceCommand.recognized &&
    emailRequested &&
    proposedWrites.length !== 1
  ) {
    proposedWrites.length = 0;
    correspondenceIssues.push(
      "Unable to prepare a single correspondence proposal. Specify one registered recipient and the intended message."
    );
  }
  let dryRunWriteDetected = false;
  for (const w of proposedWrites) {
    let payload = enrichProposedWritePayload(
      w.action,
      w.payload,
      input.selectedClientId,
      input.selectedCampaignId,
    );
    if (w.action === "sendMemberOutreachEmail") {
      const resolved = await resolveSkipperOutreachProposal(
        db,
        input.prompt,
        payload,
      );

      if (!resolved.ok) {
        correspondenceIssues.push(resolved.message);
        continue;
      }

      payload = resolved.payload;
    }

    const approvalId = randomUUID();
    const title = w.title?.trim() || `Approve: ${w.action}`;
    if (!input.dryRun) {
      await insertExecutiveApproval(db, {
        id: approvalId,
        adminUserId: input.adminUserId,
        proposedAction: w.action,
        targetType:
          w.action === WORKFORCE_CREATION_ACTION
            ? WORKFORCE_CREATION_TARGET
            : "platform",
        targetId:
          w.action === WORKFORCE_CREATION_ACTION
            ? null
            : input.selectedClientId?.trim() || null,
        payloadJson:
          w.action === WORKFORCE_CREATION_ACTION
            ? JSON.stringify(payload)
            : JSON.stringify(payload).slice(0, 100_000),
      });
      await insertExecutiveAgentAuditLog(db, {
        id: randomUUID(),
        adminUserId: input.adminUserId,
        prompt: input.prompt,
        toolName: w.action,
        actionType: "write_proposal",
        targetType: "approval_queue",
        targetId: approvalId,
        inputJson: JSON.stringify(payload).slice(0, 50_000),
        outputJson: null,
        approvalStatus: "pending",
      });
      requiresApproval.push({ id: approvalId, title, proposedAction: w.action });
    } else {
      dryRunWriteDetected = true;
    }
    recommendedActions.push({
      title,
      description: "Write actions require explicit approval before any executor runs.",
      actionKey: w.action,
    });
  }

  const answer = composeExecutiveOrchestratorAnswer({
    groundedWorkforceReport,
    reasoningSummary: correspondenceIssues.length
      ? ""
      : intentPlan.reasoningSummary,
    governanceNotices: correspondenceIssues,
    insights: insights.map((i) => ({ title: i.title, detail: i.detail })),
    requiresApprovalCount: requiresApproval.length,
    dryRunWriteDetected,
  });

  const proposedApprovalsCount = input.dryRun ? proposedWrites.length : requiresApproval.length;

  const suggestedMemoryItems = buildSuggestedExecutiveMemoryItems({
    prompt: input.prompt,
    channel: input.source ?? "chat",
    selectedClientId: input.selectedClientId ?? null,
    reasoningSummary: intentPlan.reasoningSummary,
    queuedApprovalTitles: requiresApproval.map((x) => x.title),
    proposedWriteActions: proposedWrites.map((w) => w.action),
  });

  return {
    answer,
    insights,
    recommendedActions,
    todos,
    charts,
    referencedClients: [...new Set(referencedClients)],
    referencedAgents: [...new Set(referencedAgents)],
    requiresApproval,
    plannerMeta: {
      reasoningMode,
      confidence: intentPlan.confidence,
      proposedApprovalsCount,
      insightBlockCount: insights.length,
    },
    suggestedMemoryItems,
  };
}

export async function executeApprovedTodoFromPayload(
  db: MySql2Database<typeof schema>,
  adminUserId: number,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; message: string }> {
  void db;
  void adminUserId;
  void payload;

  return {
    ok: false,
    message: "Inline execution is disabled. A persisted, individually approved action is required.",
  };
}
