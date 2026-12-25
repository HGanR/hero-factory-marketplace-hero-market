import { assertGovernedCreationIdentity } from "./workforce-creation-identity";
import { z } from "zod";

import {
  buildWorkforceAgentInsert,
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-agent-persistence";

import {
  buildInitialWorkforceGovernance,
} from "./workforce-governance-lifecycle";

const CreationContextSchema = z.object({
  agentId: z.string().uuid().refine(value => {
    try {
      assertGovernedCreationIdentity(value);
      return true;
    } catch {
      return false;
    }
  }, "Invalid governed workforce identity."),
  adminUserId: z.number().int().positive()
    .max(2147483647),
  approvalId: z.string().uuid(),
}).strict();

type AgentInsert =
  ReturnType<typeof buildWorkforceAgentInsert>;

type GovernanceInsert =
  ReturnType<typeof buildInitialWorkforceGovernance>;

export interface WorkforceCreationTransaction {
  insertAgent(row: AgentInsert): Promise<void>;

  insertGovernance(
    row: GovernanceInsert
  ): Promise<void>;
}

export interface WorkforceCreationStore {
  transaction<T>(
    work: (
      tx: WorkforceCreationTransaction
    ) => Promise<T>
  ): Promise<T>;
}

/**
 * Internal persistence primitive.
 *
 * Does not authenticate users or grant approval authority.
 * Must remain disconnected from operational endpoints until
 * the guarded executor and runtime enforcement are installed.
 *
 * The store must provide real transactional rollback.
 */
export async function persistWorkforceDraftAtomically(
  store: WorkforceCreationStore,
  context: unknown,
  raw: unknown
) {
  const scope = CreationContextSchema.parse(context);

  const payload =
    WorkforceAgentCreationPayloadSchema.parse(raw);

  const agent = buildWorkforceAgentInsert(
    {
      agentId: scope.agentId,
      adminUserId: scope.adminUserId,
    },
    payload
  );

  const governance = buildInitialWorkforceGovernance({
    agentId: scope.agentId,
    adminUserId: scope.adminUserId,
    creationApprovalId: scope.approvalId,
  });

  return store.transaction(async tx => {
    await tx.insertAgent(agent);

    await tx.insertGovernance(governance);

    return {
      agentId: scope.agentId,
      creationApprovalId: scope.approvalId,
      lifecycleStatus: "draft" as const,
      revision: 1,
      operationalAuthority: false as const,
      activationRequiresSeparateApproval: true as const,
    };
  });
}
