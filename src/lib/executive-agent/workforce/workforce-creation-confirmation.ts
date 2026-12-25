import { z } from "zod";

import {
  validateWorkforceCreationApproval,
} from "./workforce-creation-approval";

import {
  WORKFORCE_CREATION_ACTION,
  WORKFORCE_CREATION_TARGET,
} from "./workforce-creation-proposal";

export const WorkforceCreationConfirmationSchema =
  z.object({
    approvalId: z.string().uuid(),
    proposedAction: z.literal(WORKFORCE_CREATION_ACTION),
    targetType: z.literal(WORKFORCE_CREATION_TARGET),
    targetId: z.null(),
    payloadJson: z.string().min(1).max(100000),
    confirmed: z.literal(true),
  }).strict();

export function validateWorkforceCreationConfirmation(
  adminUserId: unknown,
  approval: {
    id: unknown;
    adminUserId: unknown;
    proposedAction: unknown;
    targetType: unknown;
    targetId: unknown;
    payloadJson: unknown;
    status: unknown;
  },
  rawConfirmation: unknown
) {
  const validated =
    validateWorkforceCreationApproval(
      adminUserId,
      approval
    );

  if (!validated.ok || approval.status !== "pending") {
    return {
      ok: false as const,
      reason: "INVALID_APPROVAL",
    };
  }

  const confirmation =
    WorkforceCreationConfirmationSchema.safeParse(
      rawConfirmation
    );

  if (!confirmation.success) {
    return {
      ok: false as const,
      reason: "CONFIRMATION_REQUIRED",
    };
  }

  const reviewed = confirmation.data;

  if (
    reviewed.approvalId !== approval.id ||
    reviewed.proposedAction !== approval.proposedAction ||
    reviewed.targetType !== approval.targetType ||
    reviewed.targetId !== approval.targetId ||
    reviewed.payloadJson !== approval.payloadJson
  ) {
    return {
      ok: false as const,
      reason: "APPROVAL_CHANGED",
    };
  }

  return {
    ok: true as const,
    approvalId: validated.approvalId,
    adminUserId: validated.adminUserId,
    payload: validated.payload,
  };
}
