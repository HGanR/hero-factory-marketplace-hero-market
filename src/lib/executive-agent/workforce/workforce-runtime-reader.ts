import "server-only";

import { eq } from "drizzle-orm";
import { z } from "zod";

import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "@/lib/db/schema";

import { aiAgents } from "@/lib/db/schema";

import {
  skipperWorkforceGovernance,
} from "./workforce-governance-schema";

import {
  evaluateWorkforceRuntimeAuthority,
  type WorkforceRuntimeDecision,
} from "./workforce-runtime-authority";

import {
  hasReservedWorkforceNamespace,
  isWorkforceAgentId,
} from "./workforce-identity";

type Db = MySql2Database<typeof schema>;

const IdentitySchema = z.object({
  agentId: z.string().min(1).max(36),
  adminUserId: z.number().int().positive()
    .max(2147483647),
}).strict();

function deny(reason: string): WorkforceRuntimeDecision {
  return {
    decision: "deny",
    reason,
  };
}

/**
 * Additional server-side lifecycle restriction.
 *
 * Caller must already have authenticated the request
 * and resolved the persistent agent owner.
 *
 * Does not replace existing access permissions.
 * No governed agent may operate until persisted
 * activation approval verification is implemented.
 */
export async function readWorkforceRuntimeAuthority(
  db: Db,
  rawIdentity: unknown
): Promise<WorkforceRuntimeDecision> {
  const parsed = IdentitySchema.safeParse(rawIdentity);

  if (!parsed.success) {
    return deny("invalid-identity");
  }

  const identity = parsed.data;

  if (
    hasReservedWorkforceNamespace(identity.agentId) &&
    !isWorkforceAgentId(identity.agentId)
  ) {
    return deny("invalid-reserved-identity");
  }

  try {
    const rows = await db
      .select({
        agentId: aiAgents.id,
        ownerId: aiAgents.userId,
        governance: {
          agentId: skipperWorkforceGovernance.agentId,
          adminUserId:
            skipperWorkforceGovernance.adminUserId,
          creationApprovalId:
            skipperWorkforceGovernance.creationApprovalId,
          activationApprovalId:
            skipperWorkforceGovernance.activationApprovalId,
          lifecycleStatus:
            skipperWorkforceGovernance.lifecycleStatus,
          revision: skipperWorkforceGovernance.revision,
        },
      })
      .from(aiAgents)
      .leftJoin(
        skipperWorkforceGovernance,
        eq(
          aiAgents.id,
          skipperWorkforceGovernance.agentId
        )
      )
      .where(eq(aiAgents.id, identity.agentId))
      .limit(2);

    if (rows.length !== 1) {
      return deny("unresolved-agent");
    }

    const row = rows[0];

    if (
      row.agentId !== identity.agentId ||
      row.ownerId !== identity.adminUserId
    ) {
      return deny("agent-identity-mismatch");
    }

    if (row.governance === null) {
      if (
        hasReservedWorkforceNamespace(row.agentId)
      ) {
        return deny(
          "reserved-identity-governance-missing"
        );
      }

      return evaluateWorkforceRuntimeAuthority(
        identity,
        { kind: "legacy-confirmed" }
      );
    }

    const decision =
      evaluateWorkforceRuntimeAuthority(
        identity,
        {
          kind: "governed",
          record: row.governance,
        }
      );

    if (
      decision.decision ===
      "allow-governed-lifecycle"
    ) {
      return deny("activation-verification-pending");
    }

    return decision;
  } catch {
    return deny("governance-unavailable");
  }
}
