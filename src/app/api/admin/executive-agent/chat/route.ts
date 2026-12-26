import { handleSkipperConversationTurn, recoverSkipperCorrespondenceContext } from "@/lib/executive-agent/skipper-conversation-service";
import { NextRequest, NextResponse } from "next/server";
import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import { getSchemaDb as getDb } from "@/lib/db";
import { ExecutiveChatBodySchema } from "@/lib/executive-agent/executive-agent-chat-request";
import { runExecutiveOrchestrator } from "@/lib/executive-agent/executive-agent-orchestrator";
import { insertExecutiveQuestionHistory, listExecutiveQuestionHistory } from "@/lib/executive-agent/executive-question-history-store";
import { z } from "zod";
import {
  evaluateWorkforceDryRun,
} from "@/lib/executive-agent/workforce/workforce-dry-run";


export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const adminUserId = await getExecutiveAdminUserId(req);
  if (adminUserId == null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const json = await req.json();
    const body = ExecutiveChatBodySchema.parse(json);

    // Workforce design validation must not invoke the
    // general orchestrator or persist question history.
    const workforceDryRun = evaluateWorkforceDryRun(body);

    if (workforceDryRun !== null) {
      return NextResponse.json(workforceDryRun, {
        headers: {
          "Cache-Control": "private, no-store",
        },
      });
    }

    const db = await getDb();
    const context = body.correspondenceContextId
      ? recoverSkipperCorrespondenceContext(
          (await listExecutiveQuestionHistory(db, adminUserId, 1).catch(() => []))[0],
          body.correspondenceContextId,
        )
      : null;
    const conversation = await handleSkipperConversationTurn({
      context, contextRequested: !!body.correspondenceContextId,
      prompt: body.prompt, adminUserId, dryRun: body.dryRun === true,
      sameOrigin: req.headers.get("origin") === req.nextUrl.origin, signal: req.signal,
    });
    const result = conversation ?? await runExecutiveOrchestrator(db, {
      adminUserId,
      prompt: body.prompt,
      mode: body.mode,
      selectedClientId: body.selectedClientId ?? null,
      selectedCampaignId: body.selectedCampaignId ?? null,
      requestedTool: body.requestedTool ?? null,
      dryRun: body.dryRun,
      selectedAgents: body.selectedAgents ?? null,
      selectedTimeRange: body.selectedTimeRange ?? null,
      dashboardMode: body.dashboardMode ?? null,
      source: "chat",
    });
    let historyId: string | undefined;
    try {
      historyId = await insertExecutiveQuestionHistory(db, {
        adminUserId,
        source: "chat",
        question: body.prompt,
        answer: result.answer,
        selectedAgents: body.selectedAgents ?? null,
        selectedTimeRange: body.selectedTimeRange ?? null,
        dashboardMode: body.dashboardMode ?? null,
        plannerMeta: result.plannerMeta,
      });
    } catch {
      /* non-fatal */
    }
    return NextResponse.json({
      ...result,
      ...(historyId && result.plannerMeta.voiceOperationalData?.correspondencePlan ? {correspondenceContextId: historyId} : {}),
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return NextResponse.json({ error: "INVALID_REQUEST", issues: e.flatten() }, { status: 400 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: "ORCHESTRATOR_FAILED", message: msg }, { status: 500 });
  }
}
