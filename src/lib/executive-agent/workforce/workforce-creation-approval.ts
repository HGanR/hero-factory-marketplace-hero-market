import { z } from "zod";

import {
  WORKFORCE_CREATION_ACTION,
  WORKFORCE_CREATION_TARGET,
} from "./workforce-creation-proposal";

import {
  WorkforceAgentCreationPayloadSchema,
} from "./workforce-agent-persistence";

const OwnerSchema = z.number()
  .int()
  .positive()
  .max(2147483647);

const ApprovalSchema = z.object({
  id: z.string().uuid(),
  adminUserId: OwnerSchema,
  proposedAction: z.literal(WORKFORCE_CREATION_ACTION),
  targetType: z.literal(WORKFORCE_CREATION_TARGET),
  targetId: z.null(),
  payloadJson: z.string().min(1).max(100000),
});

export function validateWorkforceCreationApproval(
  authenticatedOwner: unknown,
  rawApproval: unknown
) {
  const owner = OwnerSchema.safeParse(
    authenticatedOwner
  );

  const approval = ApprovalSchema.safeParse(
    rawApproval
  );

  if (
    !owner.success ||
    !approval.success ||
    approval.data.adminUserId !== owner.data
  ) {
    return {
      ok: false as const,
      message:
        "Invalid workforce creation approval envelope.",
    };
  }

  let payload: unknown;

  try {
    payload = JSON.parse(
      approval.data.payloadJson
    );
  } catch {
    return {
      ok: false as const,
      message:
        "Invalid workforce creation approval payload.",
    };
  }

  const parsed =
    WorkforceAgentCreationPayloadSchema.safeParse(
      payload
    );

  if (!parsed.success) {
    return {
      ok: false as const,
      message:
        "Invalid governed workforce design.",
    };
  }

  return {
    ok: true as const,
    approvalId: approval.data.id,
    adminUserId: owner.data,
    payload: parsed.data,
  };
}
