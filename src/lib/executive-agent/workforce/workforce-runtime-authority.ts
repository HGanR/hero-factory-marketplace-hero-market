import { z } from "zod";

const IdentitySchema = z.object({
  agentId: z.string().min(1).max(36),
  adminUserId: z.number().int().positive()
    .max(2147483647),
}).strict();

const GovernanceSchema = z.object({
  agentId: z.string().uuid(),
  adminUserId: z.number().int().positive()
    .max(2147483647),
  creationApprovalId: z.string().uuid(),
  activationApprovalId: z.string().uuid().nullable(),
  lifecycleStatus: z.enum([
    "draft",
    "training",
    "examination",
    "ready",
    "active",
    "suspended",
    "retired",
  ]),
  revision: z.number().int().positive(),
});

export type WorkforceGovernanceLookup =
  | { kind: "legacy-confirmed" }
  | { kind: "unavailable" }
  | { kind: "governed"; record: unknown };

export type WorkforceRuntimeDecision =
  | {
      decision: "defer-to-existing-policy";
      reason: "legacy-agent";
    }
  | {
      decision: "allow-governed-lifecycle";
      reason: "approved-active-lifecycle";
    }
  | {
      decision: "deny";
      reason: string;
    };

/**
 * Additional lifecycle restriction only.
 *
 * Does not replace existing authentication, ownership,
 * tool permissions, or building assignment checks.
 *
 * Lookup results must originate from a trusted server
 * reader, never a client request.
 */
export function evaluateWorkforceRuntimeAuthority(
  rawIdentity: unknown,
  lookup: WorkforceGovernanceLookup
): WorkforceRuntimeDecision {
  const identity = IdentitySchema.safeParse(rawIdentity);

  if (!identity.success) {
    return {
      decision: "deny",
      reason: "invalid-identity",
    };
  }

  if (!lookup || lookup.kind === "unavailable") {
    return {
      decision: "deny",
      reason: "governance-unavailable",
    };
  }

  if (lookup.kind === "legacy-confirmed") {
    return {
      decision: "defer-to-existing-policy",
      reason: "legacy-agent",
    };
  }

  if (lookup.kind !== "governed") {
    return {
      decision: "deny",
      reason: "unknown-governance-source",
    };
  }

  const parsed = GovernanceSchema.safeParse(
    lookup.record
  );

  if (!parsed.success) {
    return {
      decision: "deny",
      reason: "invalid-governance",
    };
  }

  const row = parsed.data;

  if (
    row.agentId !== identity.data.agentId ||
    row.adminUserId !== identity.data.adminUserId
  ) {
    return {
      decision: "deny",
      reason: "governance-identity-mismatch",
    };
  }

  if (row.lifecycleStatus !== "active") {
    return {
      decision: "deny",
      reason: "inactive-lifecycle",
    };
  }

  if (
    !row.activationApprovalId ||
    row.activationApprovalId ===
      row.creationApprovalId ||
    row.activationApprovalId === row.agentId ||
    row.creationApprovalId === row.agentId
  ) {
    return {
      decision: "deny",
      reason: "invalid-activation-approval",
    };
  }

  return {
    decision: "allow-governed-lifecycle",
    reason: "approved-active-lifecycle",
  };
}
