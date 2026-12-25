import "server-only";

import { z } from "zod";

import {
  buildWorkforceAgentInsert,
} from "./workforce-agent-persistence";

import {
  buildInitialWorkforceGovernance,
} from "./workforce-governance-lifecycle";

import {
  assertGovernedCreationIdentity,
} from "./workforce-creation-identity";

export const WORKFORCE_AGENT_INSERT_SQL = `
INSERT INTO skipper_validation.ai_agents (
  id,
  userId,
  name,
  description,
  systemPrompt,
  agentRuntimeType,
  status,
  toolsJson
) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)
`.trim();

export const WORKFORCE_GOVERNANCE_INSERT_SQL = `
INSERT INTO skipper_validation.skipper_workforce_governance (
  agentId,
  adminUserId,
  creationApprovalId,
  lifecycleStatus,
  revision,
  activationApprovalId
) VALUES (?, ?, ?, 'draft', 1, NULL)
`.trim();

const ContextSchema = z.object({
  agentId: z.string().uuid().refine(value => {
    try {
      assertGovernedCreationIdentity(value);
      return true;
    } catch {
      return false;
    }
  }),

  adminUserId: z.number()
    .int()
    .min(1)
    .max(2147483647),

  approvalId: z.string().uuid(),
}).strict();

export type WorkforceCreationStatements =
  Readonly<{
    agentId: string;
    adminUserId: number;
    approvalId: string;

    statements: readonly [
      Readonly<{
        operation: "insert-agent";
        sql: typeof WORKFORCE_AGENT_INSERT_SQL;
        parameters: readonly [
          string,
          number,
          string,
          string,
          string,
          string,
          string
        ];
        expectedAffectedRows: 1;
      }>,
      Readonly<{
        operation: "insert-governance";
        sql: typeof WORKFORCE_GOVERNANCE_INSERT_SQL;
        parameters: readonly [
          string,
          number,
          string
        ];
        expectedAffectedRows: 1;
      }>
    ];

    lifecycleStatus: "draft";
    revision: 1;
    transactionRequired: true;
    mutationAuthorized: false;
    operationalAuthority: false;
    activationRequiresSeparateApproval: true;
  }>;

/**
 * Pure preparation of two fixed persistence statements.
 *
 * No database access, SQL execution, approval claim,
 * authentication or mutation authority.
 *
 * Consumers must independently authenticate and
 * authorize the exact creation request.
 */
export function prepareWorkforceCreationStatements(
  rawContext: unknown,
  rawPayload: unknown
): WorkforceCreationStatements {

  try {
    const context = ContextSchema.parse(rawContext);

    const agent = buildWorkforceAgentInsert(
      {
        agentId: context.agentId,
        adminUserId: context.adminUserId,
      },
      rawPayload
    );

    const governance = buildInitialWorkforceGovernance({
      agentId: context.agentId,
      adminUserId: context.adminUserId,
      creationApprovalId: context.approvalId,
    });

    const agentStatement = Object.freeze({
      operation: "insert-agent" as const,
      sql: WORKFORCE_AGENT_INSERT_SQL,

      parameters: Object.freeze([
        agent.id,
        agent.userId,
        agent.name,
        agent.description,
        agent.systemPrompt,
        agent.agentRuntimeType,
        agent.toolsJson,
      ] as const),

      expectedAffectedRows: 1 as const,
    });

    const governanceStatement = Object.freeze({
      operation: "insert-governance" as const,
      sql: WORKFORCE_GOVERNANCE_INSERT_SQL,

      parameters: Object.freeze([
        governance.agentId,
        governance.adminUserId,
        governance.creationApprovalId,
      ] as const),

      expectedAffectedRows: 1 as const,
    });

    return Object.freeze({
      agentId: context.agentId,
      adminUserId: context.adminUserId,
      approvalId: context.approvalId,

      statements: Object.freeze([
        agentStatement,
        governanceStatement,
      ] as const),

      lifecycleStatus: "draft" as const,
      revision: 1 as const,
      transactionRequired: true as const,
      mutationAuthorized: false as const,
      operationalAuthority: false as const,
      activationRequiresSeparateApproval: true as const,
    });

  } catch {
    throw new Error(
      "Workforce creation persistence preparation denied."
    );
  }
}
