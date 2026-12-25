import "server-only";

import { z } from "zod";

const WriteEvidenceSchema = z.object({
  mutationDispatched: z.boolean(),

  commitEvidence: z.enum([
    "none",
    "acknowledged",
    "definitively-rejected",
    "unknown",
  ]),

  cleanup: z.enum([
    "not-required",
    "completed",
    "failed",
    "unknown",
  ]),
}).strict();

export type WorkforceWriteStatus =
  | "not-attempted"
  | "rejected"
  | "committed"
  | "indeterminate"
  | "committed-cleanup-failed";

export type WorkforceWriteOutcome = Readonly<{
  status: WorkforceWriteStatus;
  committed: boolean | null;
  reconciliationRequired: boolean;
  automaticRetryAllowed: false;
  credentialIssuanceAuthorized: false;
  operationalAuthority: false;
}>;

function outcome(
  status: WorkforceWriteStatus,
  committed: boolean | null,
  reconciliationRequired: boolean
): WorkforceWriteOutcome {
  return Object.freeze({
    status,
    committed,
    reconciliationRequired,
    automaticRetryAllowed: false,
    credentialIssuanceAuthorized: false,
    operationalAuthority: false,
  });
}

function indeterminate(): WorkforceWriteOutcome {
  return outcome(
    "indeterminate",
    null,
    true
  );
}

/**
 * Classifies trusted internal persistence evidence.
 *
 * This is not an authentication or authorization boundary.
 *
 * Caller-provided evidence must never be accepted as proof
 * that a mutation committed.
 *
 * A successful UPDATE acknowledgment inside an open
 * transaction is not a commit acknowledgment.
 *
 * No classification permits automatic retries, credential
 * issuance, or operational execution.
 */
export function classifyWorkforceWriteOutcome(
  rawEvidence: unknown
): WorkforceWriteOutcome {
  try {
    const parsed =
      WriteEvidenceSchema.safeParse(rawEvidence);

    if (!parsed.success) {
      return indeterminate();
    }

    const evidence = parsed.data;

    if (!evidence.mutationDispatched) {
      if (evidence.commitEvidence !== "none") {
        return indeterminate();
      }

      return outcome(
        "not-attempted",
        false,
        false
      );
    }

    if (
      evidence.commitEvidence ===
      "definitively-rejected"
    ) {
      return outcome(
        "rejected",
        false,
        false
      );
    }

    if (
      evidence.commitEvidence ===
      "acknowledged"
    ) {
      if (evidence.cleanup === "completed") {
        return outcome(
          "committed",
          true,
          false
        );
      }

      return outcome(
        "committed-cleanup-failed",
        true,
        true
      );
    }

    return indeterminate();

  } catch {
    return indeterminate();
  }
}
