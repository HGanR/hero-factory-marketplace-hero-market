import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { executiveAgentApprovals } from "@/lib/db/schema";

import {
  createExecutionAuthorityBoundary,
  type ExecutionApproval,
  type ExecutionAuthority,
} from "./executive-execution-authority";

type Db = MySql2Database<typeof schema>;

const boundary = createExecutionAuthorityBoundary();

export async function claimPersistedExecutionAuthority(
  db: Db,
  input: {
    adminUserId: number;
    reviewedApproval: Readonly<ExecutionApproval>;
  }
): Promise<ExecutionAuthority | null> {
  const reviewed = Object.freeze({
    ...input.reviewedApproval,
  });

  if (
    reviewed.adminUserId !== input.adminUserId ||
    reviewed.status !== "pending" ||
    reviewed.executedAt !== null
  ) return null;

  return boundary.claim({
    database: db,
    adminUserId: input.adminUserId,
    approvalId: reviewed.id,

    readApproval: async () => {
      const [row] = await db
        .select()
        .from(executiveAgentApprovals)
        .where(and(
          eq(executiveAgentApprovals.id, reviewed.id),
          eq(
            executiveAgentApprovals.adminUserId,
            input.adminUserId
          )
        ))
        .limit(1);

      if (
        !row ||
        row.id !== reviewed.id ||
        row.adminUserId !== reviewed.adminUserId ||
        row.proposedAction !== reviewed.proposedAction ||
        row.targetType !== reviewed.targetType ||
        row.targetId !== reviewed.targetId ||
        row.payloadJson !== reviewed.payloadJson ||
        row.status !== "pending" ||
        row.executedAt !== null
      ) return null;

      return row;
    },

    claimPending: async approval => {
      const [result] = await db
        .update(executiveAgentApprovals)
        .set({ status: "approved" })
        .where(and(
          eq(executiveAgentApprovals.id, approval.id),
          eq(
            executiveAgentApprovals.adminUserId,
            input.adminUserId
          ),
          eq(executiveAgentApprovals.status, "pending"),
          isNull(executiveAgentApprovals.executedAt),

          sql`BINARY ${executiveAgentApprovals.proposedAction}
              = BINARY ${approval.proposedAction}`,

          sql`BINARY ${executiveAgentApprovals.targetType}
              <=> BINARY ${approval.targetType}`,

          sql`BINARY ${executiveAgentApprovals.targetId}
              <=> BINARY ${approval.targetId}`,

          sql`BINARY ${executiveAgentApprovals.payloadJson}
              = BINARY ${approval.payloadJson}`
        ));

      return result.affectedRows === 1;
    },
  });
}

export function consumePersistedExecutionAuthority(
  db: Db,
  adminUserId: number,
  authority: ExecutionAuthority
): Readonly<ExecutionApproval> | null {
  return boundary.consume({
    database: db,
    adminUserId,
    authority,
  });
}
