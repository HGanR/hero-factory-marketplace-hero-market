import { assertGovernedCreationIdentity } from "./workforce-creation-identity";
import { z } from "zod";

export const WorkforceLifecycleStatusSchema = z.enum([
  "draft",
  "training",
  "examination",
  "ready",
  "active",
  "suspended",
  "retired",
]);

export type WorkforceLifecycleStatus = z.infer<
  typeof WorkforceLifecycleStatusSchema
>;

const InitialGovernanceSchema = z.object({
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
  creationApprovalId: z.string().uuid(),
}).strict().refine(
  value => value.agentId !== value.creationApprovalId,
  "Agent and approval identities must be distinct."
);

export function buildInitialWorkforceGovernance(
  raw: unknown
) {
  const input = InitialGovernanceSchema.parse(raw);

  return {
    ...input,
    lifecycleStatus: "draft" as const,
    revision: 1,
    activationApprovalId: null,
  };
}

const transitions: Readonly<
  Record<
    WorkforceLifecycleStatus,
    readonly WorkforceLifecycleStatus[]
  >
> = {
  draft: ["training", "retired"],
  training: ["examination", "retired"],
  examination: ["training", "ready", "retired"],
  ready: ["training", "active", "retired"],
  active: ["suspended"],
  suspended: ["training", "retired"],
  retired: [],
};

/**
 * Structural transition eligibility only.
 * This function does not grant execution authority.
 */
export function isWorkforceTransitionEligible(
  from: unknown,
  to: unknown
): boolean {
  const current =
    WorkforceLifecycleStatusSchema.safeParse(from);
  const next =
    WorkforceLifecycleStatusSchema.safeParse(to);

  if (!current.success || !next.success) {
    return false;
  }

  return transitions[current.data].includes(next.data);
}
