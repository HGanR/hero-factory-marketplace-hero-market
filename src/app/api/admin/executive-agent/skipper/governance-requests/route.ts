import "server-only";

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { getExecutiveAdminUserId } from "@/lib/admin/get-executive-admin-user-id";
import {
  readSkipperRequestJson,
  SkipperRequestBodyError
} from "@/lib/marketplace/skipper-request-body";
import {
  createGovernanceFingerprint,
  type GovernanceFingerprintInput
} from "@/lib/executive-agent/skipper-governance-fingerprint";
import { registerGovernanceRequest } from "@/lib/executive-agent/skipper-governance-registration-owner";
import { executeRegisteredGovernanceRequest } from "@/lib/executive-agent/skipper-autonomous-governance";
import { reconcileGovernanceRequest } from "@/lib/executive-agent/skipper-governance-reconciliation-service";
import { rejectPendingGovernanceRequest } from "@/lib/executive-agent/skipper-governance-rejection-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const uuid = z.string().length(36).regex(
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
);

const decisionSchema = z.object({
  requestId: uuid,
  workflow: z.enum(["registration_outreach", "incoming_reply"]),
  action: z.enum(["grant", "suspend", "resume", "revoke"]),
  rationale: z.string().trim().min(10).max(1000).refine(
    value => !/[\x00-\x1f\x7f]/.test(value)
  ),
  humanConfirmed: z.literal(true),
  expectedAuthorityGeneration: uuid.nullable(),
  durationHours: z.number().int().min(1).max(720).optional()
}).strict().superRefine((decision, ctx) => {
  if (decision.action !== "grant" && decision.expectedAuthorityGeneration === null) {
    ctx.addIssue({ code: "custom", path: ["expectedAuthorityGeneration"], message: "Existing generation required." });
  }
  if ((decision.action === "grant") !== (decision.durationHours !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["durationHours"], message: "Duration required only for grants." });
  }
});

const bodySchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("register"), decision: decisionSchema }).strict(),
  z.object({ operation: z.literal("execute"), decision: decisionSchema }).strict(),
  z.object({ operation: z.literal("reconcile"), decision: decisionSchema }).strict(),
  z.object({
    operation: z.literal("cancel"),
    decision: decisionSchema,
    cancellationConfirmed: z.literal(true)
  }).strict()
]);

function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

/**
 * Each operation is independent. Registration never executes a decision;
 * reconciliation never retries it; cancellation never revokes authority.
 * Only a trusted session supplies administrator identity.
 */
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get("origin") !== req.nextUrl.origin) {
      return reply({ ok: false, code: "ORIGIN_REJECTED" }, 403);
    }

    const adminUserId = await getExecutiveAdminUserId(req);
    if (
      adminUserId == null ||
      !Number.isSafeInteger(adminUserId) ||
      adminUserId <= 0 ||
      adminUserId > 2147483647
    ) {
      return reply({ ok: false, code: "UNAUTHORIZED" }, 401);
    }

    const contentType = (req.headers.get("content-type") ?? "")
      .split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json") {
      return reply({ ok: false, code: "UNSUPPORTED_CONTENT_TYPE" }, 415);
    }

    const parsed = bodySchema.safeParse(await readSkipperRequestJson(req, 8192));
    if (!parsed.success) {
      return reply({ ok: false, code: "VALIDATION_ERROR" }, 400);
    }

    const command = parsed.data;
    const decision: GovernanceFingerprintInput = Object.freeze({
      ...command.decision,
      adminUserId
    });
    // Reuse the canonical server validator before dispatch.
    createGovernanceFingerprint(decision);
    req.signal.throwIfAborted();

    switch (command.operation) {
      case "register": {
        const evidence = await registerGovernanceRequest(decision, req.signal);
        req.signal.throwIfAborted();
        return reply({ ok: true, operation: command.operation, evidence });
      }
      case "execute": {
        const evidence = await executeRegisteredGovernanceRequest(decision, req.signal);
        req.signal.throwIfAborted();
        return reply({ ok: true, operation: command.operation, evidence });
      }
      case "reconcile": {
        const evidence = await reconcileGovernanceRequest(adminUserId, decision, req.signal);
        req.signal.throwIfAborted();
        return reply({ ok: true, operation: command.operation, evidence });
      }
      case "cancel": {
        const evidence = await rejectPendingGovernanceRequest(
          adminUserId, decision, command.cancellationConfirmed, req.signal
        );
        req.signal.throwIfAborted();
        return reply({ ok: true, operation: command.operation, evidence });
      }
    }
  } catch (error) {
    if (error instanceof SkipperRequestBodyError) {
      return reply({ ok: false, code: error.code }, error.httpStatus);
    }

    // A storage failure or interrupted reply is not proof of rollback.
    // Avoid leaking private database details or suggesting a retry.
    return reply({ ok: false, code: "GOVERNANCE_OUTCOME_UNCONFIRMED" }, 503);
  }
}
