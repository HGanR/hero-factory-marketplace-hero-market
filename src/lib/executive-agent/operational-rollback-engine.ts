import "server-only";

import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "@/lib/db/schema";
import type { RollbackStrategy } from "@/lib/executive-agent/executive-automation-types";
import { buildRollbackStrategy } from "@/lib/executive-agent/reversible-operational-actions";

type Db = MySql2Database<typeof schema>;

export type RollbackExecutionInput = {
  adminUserId: number;
  proposedAction: string;
  payloadJson: string;
  executionAuditId: string;
  rationale: string;
};

export type RollbackExecutionResult = {
  ok: boolean;
  message: string;
  partial: boolean;
  rollbackStrategy: RollbackStrategy;
};

/**
 * Temporary fail-closed containment.
 *
 * Operational rollback requires independently persisted
 * authorization, replay protection, original execution
 * provenance and conditional task-state mutation.
 *
 * Until those boundaries are implemented and validated,
 * this engine must not read or modify operational records.
 */
export async function executeOperationalRollback(
  db: Db,
  input: RollbackExecutionInput
): Promise<RollbackExecutionResult> {
  void db;

  const strategy = buildRollbackStrategy(input.proposedAction);

  return {
    ok: false,
    message: "Operational rollback is temporarily disabled pending governed rollback authorization. No operational records were changed.",
    partial: false,
    rollbackStrategy: strategy,
  };
}
