import { z } from "zod";

import {
  isWorkforceAgentId,
} from "./workforce-identity";

import {
  evaluateWorkforceRuntimeAuthority,
} from "./workforce-runtime-authority";

export const WORKFORCE_ACTIVATION_ACTION =
  "activateWorkforceAgent";

export const WORKFORCE_ACTIVATION_TARGET =
  "workforce_agent";

const RevisionSchema = z.number()
  .int().positive().max(4294967295);

const GovernanceSchema = z.object({
  agentId: z.string().uuid().refine(isWorkforceAgentId),
  adminUserId: z.number().int().positive()
    .max(2147483647),
  creationApprovalId: z.string().uuid(),
  activationApprovalId: z.string().uuid(),
  lifecycleStatus: z.literal("active"),
  revision: RevisionSchema.min(2),
}).strict();

export const WorkforceActivationPayloadSchema =
  z.object({
    agentId: z.string().uuid().refine(isWorkforceAgentId),
    expectedRevision: RevisionSchema.max(4294967294),
    activationRevision: RevisionSchema.min(2),
  }).strict().refine(
    value =>
      value.activationRevision ===
      value.expectedRevision + 1,
    {
      message: "Invalid activation revision sequence.",
    }
  );

const ApprovalSchema = z.object({
  id: z.string().uuid(),
  adminUserId: z.number().int().positive()
    .max(2147483647),
  proposedAction: z.literal(WORKFORCE_ACTIVATION_ACTION),
  targetType: z.literal(WORKFORCE_ACTIVATION_TARGET),
  targetId: z.string().uuid(),
  payloadJson: z.string().min(1).max(4096),
  status: z.literal("executed"),
  createdAt: z.date(),
  executedAt: z.date(),
}).strict();

export type WorkforceActivationEvidenceDecision =
  | {
      verified: true;
      reason: "activation-evidence-verified";
    }
  | {
      verified: false;
      reason: string;
    };

function deny(
  reason: string
): WorkforceActivationEvidenceDecision {
  return { verified: false, reason };
}

/**
 * Verifies evidence consistency only.
 *
 * Inputs must originate from trusted persistent
 * server-side records, never request payloads.
 *
 * This does not grant runtime authority, execute an
 * approval, or perform a lifecycle transition.
 */
export function verifyWorkforceActivationEvidence(
  rawGovernance: unknown,
  rawApproval: unknown
): WorkforceActivationEvidenceDecision {
  const governance =
    GovernanceSchema.safeParse(rawGovernance);

  if (!governance.success) {
    return deny("invalid-active-governance");
  }

  const g = governance.data;

  const lifecycle =
    evaluateWorkforceRuntimeAuthority(
      {
        agentId: g.agentId,
        adminUserId: g.adminUserId,
      },
      {
        kind: "governed",
        record: g,
      }
    );

  if (
    lifecycle.decision !== "allow-governed-lifecycle"
  ) {
    return deny("invalid-lifecycle-authority");
  }

  const approval =
    ApprovalSchema.safeParse(rawApproval);

  if (!approval.success) {
    return deny("invalid-activation-evidence");
  }

  const a = approval.data;

  if (
    a.id !== g.activationApprovalId ||
    a.adminUserId !== g.adminUserId ||
    a.targetId !== g.agentId
  ) {
    return deny("activation-evidence-mismatch");
  }

  if (
    a.executedAt.getTime() <
    a.createdAt.getTime()
  ) {
    return deny("invalid-execution-timestamp");
  }

  let decoded: unknown;

  try {
    decoded = JSON.parse(a.payloadJson);
  } catch {
    return deny("invalid-activation-payload");
  }

  const payload =
    WorkforceActivationPayloadSchema.safeParse(decoded);

  if (!payload.success) {
    return deny("invalid-activation-payload");
  }

  if (
    payload.data.agentId !== g.agentId ||
    payload.data.activationRevision !== g.revision
  ) {
    return deny("activation-revision-mismatch");
  }

  return {
    verified: true,
    reason: "activation-evidence-verified",
  };
}
