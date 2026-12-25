import "server-only";

import type { NextRequest } from "next/server";

import {
  getExecutiveAdminUserId,
} from "@/lib/admin/get-executive-admin-user-id";

import {
  isValidWorkforceAccountId,
} from "./workforce-account-eligibility";

import {
  readWorkforceAccountEligibility,
  type WorkforceAccountReadResult,
} from "./workforce-account-reader";

export type WorkforceAdminAuthorityResult =
  | Readonly<{
      authorized: true;
      adminUserId: number;
      scope: "workforce-request";
      operationalAuthority: false;
    }>
  | Readonly<{
      authorized: false;
      reason:
        | "administrator-authentication-required"
        | "administrator-account-ineligible"
        | "administrator-verification-unavailable";
    }>;

type AuthorityDependencies = Readonly<{
  authenticate: () => Promise<unknown>;
  readEligibility: (
    adminUserId: number
  ) => Promise<WorkforceAccountReadResult>;
}>;

/**
 * Request-level administrator eligibility only.
 *
 * Does not authorize approval execution, agent activation,
 * building assignment, or operational database writes.
 *
 * The authenticated identity must originate from
 * the existing server-side authentication boundary.
 */
export async function evaluateWorkforceAdminAuthority(
  dependencies: AuthorityDependencies
): Promise<WorkforceAdminAuthorityResult> {
  try {
    const authenticatedId =
      await dependencies.authenticate();

    if (!isValidWorkforceAccountId(authenticatedId)) {
      return {
        authorized: false,
        reason: "administrator-authentication-required",
      };
    }

    const eligibility =
      await dependencies.readEligibility(
        authenticatedId
      );

    if (eligibility.eligible !== true) {
      return {
        authorized: false,
        reason:
          eligibility.reason === "identity-source-unavailable"
            ? "administrator-verification-unavailable"
            : "administrator-account-ineligible",
      };
    }

    if (
      eligibility.adminUserId !== authenticatedId
    ) {
      return {
        authorized: false,
        reason: "administrator-account-ineligible",
      };
    }

    return Object.freeze({
      authorized: true,
      adminUserId: authenticatedId,
      scope: "workforce-request",
      operationalAuthority: false,
    });
  } catch {
    return {
      authorized: false,
      reason: "administrator-verification-unavailable",
    };
  }
}

/**
 * Server request authentication adapter.
 *
 * Never reads administrator identity from a request
 * body, query parameter, prompt or agent instruction.
 */
export async function authorizeWorkforceAdminRequest(
  request: NextRequest
): Promise<WorkforceAdminAuthorityResult> {
  return evaluateWorkforceAdminAuthority({
    authenticate: () =>
      getExecutiveAdminUserId(request),
    readEligibility:
      readWorkforceAccountEligibility,
  });
}
