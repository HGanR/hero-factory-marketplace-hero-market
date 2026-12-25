import "server-only";

import { and, desc, eq, isNull } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { executiveAgentApprovals } from "@/lib/db/schema";

export type ExecutiveApprovalStatus = "pending" | "approved" | "rejected" | "executed" | "failed";

export async function insertExecutiveApproval(
  db: MySql2Database<typeof schema>,
  row: {
    id: string;
    adminUserId: number;
    proposedAction: string;
    targetType?: string | null;
    targetId?: string | null;
    payloadJson: string;
  }
): Promise<void> {
  await db.insert(executiveAgentApprovals).values({
    id: row.id,
    adminUserId: row.adminUserId,
    proposedAction: row.proposedAction,
    targetType: row.targetType ?? null,
    targetId: row.targetId ?? null,
    payloadJson: row.payloadJson,
    status: "pending",
  });
}

export async function listExecutiveApprovals(
  db: MySql2Database<typeof schema>,
  opts: { adminUserId: number; status?: ExecutiveApprovalStatus; limit?: number }
) {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const filters = [eq(executiveAgentApprovals.adminUserId, opts.adminUserId)];
  if (opts.status != null) {
    filters.push(eq(executiveAgentApprovals.status, opts.status));
  }
  return db
    .select()
    .from(executiveAgentApprovals)
    .where(and(...filters))
    .orderBy(desc(executiveAgentApprovals.createdAt))
    .limit(limit);
}

export async function getExecutiveApprovalById(
  db: MySql2Database<typeof schema>,
  id: string,
  adminUserId: number
) {
  const [row] = await db
    .select()
    .from(executiveAgentApprovals)
    .where(and(eq(executiveAgentApprovals.id, id), eq(executiveAgentApprovals.adminUserId, adminUserId)))
    .limit(1);
  return row ?? null;
}

export async function setExecutiveApprovalStatus(
  db: MySql2Database<typeof schema>,
  id: string,
  adminUserId: number,
  status: ExecutiveApprovalStatus,
  opts?: { executedAt?: Date | null }
): Promise<void> {
  if (
    !Number.isSafeInteger(adminUserId) ||
    adminUserId <= 0 ||
    typeof id !== "string" ||
    !id.trim()
  ) {
    throw new Error("Invalid approval completion identity.");
  }

  if (status !== "executed" && status !== "failed") {
    throw new Error("Invalid terminal approval transition.");
  }

  const executedAt = opts?.executedAt === undefined
    ? new Date()
    : opts.executedAt;

  if (
    !(executedAt instanceof Date) ||
    !Number.isFinite(executedAt.getTime())
  ) {
    throw new Error("Invalid approval completion timestamp.");
  }

  const [result] = await db
    .update(executiveAgentApprovals)
    .set({ status, executedAt })
    .where(and(
      eq(executiveAgentApprovals.id, id),
      eq(executiveAgentApprovals.adminUserId, adminUserId),
      eq(executiveAgentApprovals.status, "approved"),
      isNull(executiveAgentApprovals.executedAt)
    ));

  if (result.affectedRows !== 1) {
    throw new Error("Approval completion conflict. Do not retry execution.");
  }
}

/** Retired compatibility function. Never grants execution authority. */
export async function claimExecutiveApproval(
  db: MySql2Database<typeof schema>, id: string, adminUserId: number
): Promise<boolean> {
  void db;
  void id;
  void adminUserId;
  return false;
}
export async function transitionPendingExecutiveApproval(
  db: MySql2Database<typeof schema>, id: string, adminUserId: number, status: "approved" | "rejected"
): Promise<boolean> {
  if (
    status !== "rejected" ||
    !Number.isSafeInteger(adminUserId) ||
    adminUserId <= 0 ||
    typeof id !== "string" ||
    !id.trim()
  ) {
    return false;
  }

  const [result] = await db.update(executiveAgentApprovals).set({status: "rejected"})
    .where(and(eq(executiveAgentApprovals.id,id),eq(executiveAgentApprovals.adminUserId,adminUserId),eq(executiveAgentApprovals.status,"pending"),isNull(executiveAgentApprovals.executedAt)));
  return result.affectedRows === 1;
}

