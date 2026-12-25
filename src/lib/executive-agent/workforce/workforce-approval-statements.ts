import "server-only";

import { z } from "zod";

import {
  validateWorkforceCreationApproval,
} from "./workforce-creation-approval";

import {
  prepareWorkforceCreationStatements,
} from "./workforce-creation-statements";

export const WORKFORCE_APPROVAL_CLAIM_SQL = `
UPDATE skipper_validation.executive_agent_approvals
SET status = 'approved'
WHERE BINARY id = BINARY ?
  AND adminUserId = ?
  AND BINARY proposedAction = BINARY 'createWorkforceAgent'
  AND BINARY targetType = BINARY 'workforce_creation'
  AND targetId IS NULL
  AND BINARY payloadJson = BINARY ?
  AND status = 'pending'
  AND executedAt IS NULL
`.trim();

export const WORKFORCE_APPROVAL_COMPLETE_SQL = `
UPDATE skipper_validation.executive_agent_approvals
SET status = 'executed',
    executedAt = CURRENT_TIMESTAMP
WHERE BINARY id = BINARY ?
  AND adminUserId = ?
  AND BINARY proposedAction = BINARY 'createWorkforceAgent'
  AND BINARY targetType = BINARY 'workforce_creation'
  AND targetId IS NULL
  AND BINARY payloadJson = BINARY ?
  AND status = 'approved'
  AND executedAt IS NULL
`.trim();

export const WORKFORCE_CREATION_AUDIT_SQL = `
INSERT INTO skipper_validation.executive_agent_audit_logs (
  id,
  adminUserId,
  toolName,
  actionType,
  targetType,
  targetId,
  inputJson,
  outputJson,
  approvalStatus
) VALUES (
  ?, ?,
  'createWorkforceAgent',
  'write',
  'workforce_agent',
  ?, ?, ?,
  'executed'
)
`.trim();

const UUID = z.string().uuid().refine(
  value => value === value.toLowerCase()
);

const ContextSchema = z.object({
  adminUserId: z.number()
    .int()
    .min(1)
    .max(2147483647),
  agentId: UUID,
  auditId: UUID,
}).strict();

const ReviewedApprovalSchema = z.object({
  id: UUID,
  adminUserId: z.number()
    .int()
    .min(1)
    .max(2147483647),
  proposedAction: z.literal("createWorkforceAgent"),
  targetType: z.literal("workforce_creation"),
  targetId: z.null(),
  payloadJson: z.string().min(1).max(100000),
  status: z.literal("pending"),
  executedAt: z.null(),
}).strict();

function denied(): Error {
  return new Error(
    "Workforce approval persistence preparation denied."
  );
}

/**
 * Pure transactional statement preparation.
 *
 * Neither the context nor the reviewed approval
 * constitutes authenticated execution authority.
 *
 * All statements must execute on one independently
 * verified and exclusively owned transaction.
 *
 * Principal and account eligibility must be checked
 * inside that transaction before claiming approval.
 *
 * Every mutation must affect exactly one row.
 *
 * No SQL execution or authorization occurs here.
 */
export function prepareWorkforceApprovalStatements(
  rawContext: unknown,
  rawApproval: unknown
) {
  try {
    const context = ContextSchema.parse(rawContext);

    const approval =
      ReviewedApprovalSchema.parse(rawApproval);

    if (
      approval.adminUserId !== context.adminUserId ||
      new Set([
        approval.id,
        context.agentId,
        context.auditId,
      ]).size !== 3
    ) {
      throw denied();
    }

    const validated =
      validateWorkforceCreationApproval(
        context.adminUserId,
        approval
      );

    if (!validated.ok) {
      throw denied();
    }

    // Derive creation exclusively from the exact
    // reviewed approval payload.
    const creation =
      prepareWorkforceCreationStatements(
        {
          agentId: context.agentId,
          adminUserId: context.adminUserId,
          approvalId: approval.id,
        },
        validated.payload
      );

    const approvalParameters = Object.freeze([
      approval.id,
      context.adminUserId,
      approval.payloadJson,
    ] as const);

    const claim = Object.freeze({
      operation: "claim-approval" as const,
      sql: WORKFORCE_APPROVAL_CLAIM_SQL,
      parameters: approvalParameters,
      expectedAffectedRows: 1 as const,
    });

    const complete = Object.freeze({
      operation: "complete-approval" as const,
      sql: WORKFORCE_APPROVAL_COMPLETE_SQL,
      parameters: approvalParameters,
      expectedAffectedRows: 1 as const,
    });

    const audit = Object.freeze({
      operation: "insert-audit" as const,
      sql: WORKFORCE_CREATION_AUDIT_SQL,

      parameters: Object.freeze([
        context.auditId,
        context.adminUserId,
        context.agentId,

        JSON.stringify({
          approvalId: approval.id,
          agentId: context.agentId,
        }),

        JSON.stringify({
          agentId: context.agentId,
          lifecycleStatus: "draft",
          revision: 1,
          operationalAuthority: false,
          activationRequiresSeparateApproval: true,
        }),
      ] as const),

      expectedAffectedRows: 1 as const,
    });

    return Object.freeze({
      agentId: context.agentId,
      adminUserId: context.adminUserId,
      approvalId: approval.id,
      auditId: context.auditId,

      statements: Object.freeze([
        claim,
        ...creation.statements,
        complete,
        audit,
      ] as const),

      transactionRequired: true as const,
      principalRevalidationRequired: true as const,
      mutationAuthorized: false as const,
      operationalAuthority: false as const,
      credentialIssuanceAuthorized: false as const,
      activationRequiresSeparateApproval: true as const,
      automaticRetryAllowed: false as const,
    });

  } catch {
    throw denied();
  }
}
