import "server-only";

import { z } from "zod";

import {
  WorkforcePrincipalRecordSchema,
  type WorkforcePrincipalRecord,
} from "./workforce-principal-binding";

const MAX_REVISION = 4294967295;

const TransitionSchema = z.object({
  principalId: z.string().regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  ),
  adminUserId: z.number()
    .int()
    .min(1)
    .max(2147483647),
  expectedRevision: z.number()
    .int()
    .min(1)
    .max(MAX_REVISION),
  action: z.enum([
    "suspend",
    "reactivate",
    "revoke",
    "invalidate-tokens",
  ]),
}).strict();

export type WorkforcePrincipalTransitionResult =
  | Readonly<{
      eligible: true;
      previous: Readonly<WorkforcePrincipalRecord>;
      next: Readonly<WorkforcePrincipalRecord>;
      persistenceRequired: true;
      operationalAuthority: false;
    }>
  | Readonly<{
      eligible: false;
      reason:
        | "invalid-principal-record"
        | "invalid-transition-request"
        | "principal-identity-mismatch"
        | "principal-account-mismatch"
        | "principal-revision-mismatch"
        | "principal-terminally-revoked"
        | "principal-revision-exhausted"
        | "principal-transition-not-permitted";
    }>;

/**
 * Pure lifecycle transition planning.
 *
 * Does not authenticate an administrator,
 * persist a transition, issue a token,
 * or grant operational authority.
 *
 * Persistence must independently enforce
 * the exact previous record and revision.
 */
export function planWorkforcePrincipalTransition(
  rawRecord: unknown,
  rawRequest: unknown
): WorkforcePrincipalTransitionResult {
  const record =
    WorkforcePrincipalRecordSchema.safeParse(
      rawRecord
    );

  if (!record.success) {
    return {
      eligible: false,
      reason: "invalid-principal-record",
    };
  }

  const request =
    TransitionSchema.safeParse(rawRequest);

  if (!request.success) {
    return {
      eligible: false,
      reason: "invalid-transition-request",
    };
  }

  const current = record.data;
  const command = request.data;

  if (
    current.principalId !== command.principalId
  ) {
    return {
      eligible: false,
      reason: "principal-identity-mismatch",
    };
  }

  if (
    current.adminUserId !== command.adminUserId
  ) {
    return {
      eligible: false,
      reason: "principal-account-mismatch",
    };
  }

  if (
    current.revision !== command.expectedRevision
  ) {
    return {
      eligible: false,
      reason: "principal-revision-mismatch",
    };
  }

  if (current.status === "revoked") {
    return {
      eligible: false,
      reason: "principal-terminally-revoked",
    };
  }

  if (current.revision >= MAX_REVISION) {
    return {
      eligible: false,
      reason: "principal-revision-exhausted",
    };
  }

  let nextStatus:
    WorkforcePrincipalRecord["status"];

  switch (command.action) {
    case "suspend":
      if (current.status !== "active") {
        return {
          eligible: false,
          reason: "principal-transition-not-permitted",
        };
      }

      nextStatus = "suspended";
      break;

    case "reactivate":
      if (current.status !== "suspended") {
        return {
          eligible: false,
          reason: "principal-transition-not-permitted",
        };
      }

      nextStatus = "active";
      break;

    case "revoke":
      nextStatus = "revoked";
      break;

    case "invalidate-tokens":
      nextStatus = current.status;
      break;
  }

  // Reserve the final revision for terminal revocation.
  if (
    current.revision === MAX_REVISION - 1 &&
    nextStatus !== "revoked"
  ) {
    return {
      eligible: false,
      reason: "principal-revision-exhausted",
    };
  }

  return Object.freeze({
    eligible: true,
    previous: Object.freeze({ ...current }),
    next: Object.freeze({
      ...current,
      status: nextStatus,
      revision: current.revision + 1,
    }),
    persistenceRequired: true,
    operationalAuthority: false,
  });
}
