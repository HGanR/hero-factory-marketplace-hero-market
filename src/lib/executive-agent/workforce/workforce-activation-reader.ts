import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "@/lib/db/schema";

import {
  executiveAgentApprovals,
} from "@/lib/db/schema";

import {
  isWorkforceAgentId,
} from "./workforce-identity";

import {
  verifyWorkforceActivationEvidence,
  WORKFORCE_ACTIVATION_ACTION,
  WORKFORCE_ACTIVATION_TARGET,
  type WorkforceActivationEvidenceDecision,
} from "./workforce-activation-evidence";

type Db = Pick<MySql2Database<typeof schema>,"select">;

const GovernanceSchema = z.object({
  agentId: z.string().uuid().refine(isWorkforceAgentId),
  adminUserId: z.number().int().positive()
    .max(2147483647),
  creationApprovalId: z.string().uuid(),
  activationApprovalId: z.string().uuid(),
  lifecycleStatus: z.literal("active"),
  revision: z.number().int().min(2)
    .max(4294967295),
}).strict();

function deny(
  reason: string
): WorkforceActivationEvidenceDecision {
  return { verified: false, reason };
}

/**
 * Internal evidence reader.
 *
 * Governance must originate from a trusted
 * persistent server-side lookup.
 *
 * Evidence verification does not authorize
 * execution or change lifecycle state.
 */
export async function readWorkforceActivationEvidence(
  db: Db,
  rawGovernance: unknown,
  locked = false
): Promise<WorkforceActivationEvidenceDecision> {
  const parsed =
    GovernanceSchema.safeParse(rawGovernance);

  if (!parsed.success) {
    return deny("invalid-active-governance");
  }

  const g = parsed.data;

  if (
    g.activationApprovalId === g.creationApprovalId ||
    g.activationApprovalId === g.agentId ||
    g.creationApprovalId === g.agentId
  ) {
    return deny("invalid-activation-approval");
  }

  try {
    const query = db
      .select({
        id: executiveAgentApprovals.id,
        adminUserId:
          executiveAgentApprovals.adminUserId,
        proposedAction:
          executiveAgentApprovals.proposedAction,
        targetType:
          executiveAgentApprovals.targetType,
        targetId:
          executiveAgentApprovals.targetId,
        payloadJson: sql<string | null>`
          CASE
            WHEN OCTET_LENGTH(
              ${executiveAgentApprovals.payloadJson}
            ) <= 4096
            THEN ${executiveAgentApprovals.payloadJson}
            ELSE NULL
          END
        `,
        status: executiveAgentApprovals.status,
        createdAt: executiveAgentApprovals.createdAt,
        executedAt: executiveAgentApprovals.executedAt,
      })
      .from(executiveAgentApprovals)
      .where(and(
        eq(
          executiveAgentApprovals.id,
          g.activationApprovalId
        ),
        eq(
          executiveAgentApprovals.adminUserId,
          g.adminUserId
        ),
        eq(
          executiveAgentApprovals.proposedAction,
          WORKFORCE_ACTIVATION_ACTION
        ),
        eq(
          executiveAgentApprovals.targetType,
          WORKFORCE_ACTIVATION_TARGET
        ),
        eq(
          executiveAgentApprovals.targetId,
          g.agentId
        ),
        eq(
          executiveAgentApprovals.status,
          "executed"
        )
      ))
      .limit(2);
    const rows = await (locked ? query.for("update") : query);

    if (rows.length !== 1) {
      return deny("unresolved-activation-evidence");
    }

    return verifyWorkforceActivationEvidence(
      g,
      rows[0]
    );
  } catch {
    return deny("activation-evidence-unavailable");
  }
}
