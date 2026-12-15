import "server-only";

import type { NextRequest } from "next/server";

import {
  requireSkipperCorrespondenceAdmin,
} from "@/lib/admin/require-skipper-correspondence-admin";

export type RecoveryAdministratorAuthorization =
  | {
      authorized: true;
      administratorId: number;
      mutationAuthorized: false;
      ownershipReleaseAllowed: false;
      transmissionAllowed: false;
      transactionalRevalidationRequired: true;
    }
  | {
      authorized: false;
      administratorId: null;
      reason:
        | "INVALID_REQUEST_METHOD"
        | "INVALID_REQUEST_ORIGIN"
        | "CROSS_SITE_REQUEST"
        | "ADMINISTRATOR_NOT_AUTHORIZED";
      mutationAuthorized: false;
      ownershipReleaseAllowed: false;
      transmissionAllowed: false;
      transactionalRevalidationRequired: true;
    };

function denied(
  reason: Extract<
    RecoveryAdministratorAuthorization,
    { authorized: false }
  >["reason"]
): RecoveryAdministratorAuthorization {
  return {
    authorized: false,
    administratorId: null,
    reason,
    mutationAuthorized: false,
    ownershipReleaseAllowed: false,
    transmissionAllowed: false,
    transactionalRevalidationRequired: true,
  };
}

function validSameOrigin(
  request: NextRequest
): boolean {
  const suppliedOrigin = request.headers.get("origin");

  if (!suppliedOrigin) return false;

  try {
    const requestUrl = new URL(request.url);
    const originUrl = new URL(suppliedOrigin);

    if (
      requestUrl.protocol !== "https:" ||
      originUrl.protocol !== "https:"
    ) return false;

    if (
      requestUrl.username ||
      requestUrl.password ||
      originUrl.username ||
      originUrl.password
    ) return false;

    if (suppliedOrigin !== originUrl.origin) {
      return false;
    }

    return originUrl.origin === requestUrl.origin;
  } catch {
    return false;
  }
}

/**
 * Initial administrative recovery authorization.
 *
 * This boundary establishes current administrator identity.
 * It does not establish historical authorization, execution
 * quiescence, provider settlement or mutation eligibility.
 *
 * No recovery operation may rely on this result alone.
 *
 * Administrator identity must be revalidated within the
 * eventual recovery transaction.
 *
 * No HTTP route or production workflow is connected here.
 */
export async function authorizeSkipperRecoveryAdministrator(
  request: NextRequest,
  signal?: AbortSignal
): Promise<RecoveryAdministratorAuthorization> {
  const cancellation = signal
    ? AbortSignal.any([request.signal, signal])
    : request.signal;

  cancellation.throwIfAborted();

  if (request.method !== "POST") {
    return denied("INVALID_REQUEST_METHOD");
  }

  if (!validSameOrigin(request)) {
    return denied("INVALID_REQUEST_ORIGIN");
  }

  const fetchSite = request.headers.get("sec-fetch-site");

  if (
    fetchSite !== null &&
    fetchSite !== "same-origin"
  ) {
    return denied("CROSS_SITE_REQUEST");
  }

  cancellation.throwIfAborted();

  const administratorId =
    await requireSkipperCorrespondenceAdmin(request);

  cancellation.throwIfAborted();

  if (
    typeof administratorId !== "number" ||
    !Number.isSafeInteger(administratorId) ||
    administratorId <= 0
  ) {
    return denied("ADMINISTRATOR_NOT_AUTHORIZED");
  }

  return {
    authorized: true,
    administratorId,
    mutationAuthorized: false,
    ownershipReleaseAllowed: false,
    transmissionAllowed: false,
    transactionalRevalidationRequired: true,
  };
}
