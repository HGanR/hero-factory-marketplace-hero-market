import "server-only";

import { z } from "zod";

import {
  WORKFORCE_AUTH_ENVIRONMENT,
} from "./workforce-auth-config";

const principalIdSchema = z.string().regex(
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
);

const accountIdSchema = z.number()
  .int()
  .min(1)
  .max(2147483647);

const verifiedIdentitySchema = z.object({
  verified: z.literal(true),
  principalId: principalIdSchema,
  adminUserId: accountIdSchema,
  principalRevision: z.number()
    .int()
    .min(1)
    .max(4294967295),
  tokenId: principalIdSchema,
  issuedAt: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
  operationalAuthority: z.literal(false),
}).strict();

export const WorkforcePrincipalRecordSchema =
  z.object({
    principalId: principalIdSchema,
    adminUserId: accountIdSchema,
    environment: z.literal(
      WORKFORCE_AUTH_ENVIRONMENT
    ),
    status: z.enum([
      "active",
      "suspended",
      "revoked",
    ]),
    revision: z.number()
      .int()
      .min(1)
      .max(4294967295),
  }).strict();

export type WorkforcePrincipalRecord =
  z.infer<typeof WorkforcePrincipalRecordSchema>;

export type WorkforcePrincipalBindingResult =
  | Readonly<{
      bound: true;
      principalId: string;
      adminUserId: number;
      revision: number;
      scope: "workforce-request";
      operationalAuthority: false;
    }>
  | Readonly<{
      bound: false;
      reason:
        | "invalid-verified-identity"
        | "principal-not-found"
        | "invalid-principal-record"
        | "principal-identity-mismatch"
        | "principal-account-mismatch"
        | "principal-inactive"
        | "principal-revision-mismatch";
    }>;

/**
 * Structural binding validation only.
 *
 * The identity must originate from the cryptographic
 * verifier and the principal record must originate
 * from a trusted server-side registry.
 *
 * This function does not authenticate requests,
 * issue tokens or grant operational authority.
 */
export function evaluateWorkforcePrincipalBinding(
  rawIdentity: unknown,
  rawRecords: unknown
): WorkforcePrincipalBindingResult {
  const identity =
    verifiedIdentitySchema.safeParse(rawIdentity);

  if (!identity.success) {
    return {
      bound: false,
      reason: "invalid-verified-identity",
    };
  }

  const token = identity.data;
  const now = Math.floor(Date.now() / 1000);

  if (
    token.principalId === token.tokenId ||
    token.issuedAt > now ||
    token.expiresAt <= now ||
    token.expiresAt <= token.issuedAt ||
    token.expiresAt - token.issuedAt > 300
  ) {
    return {
      bound: false,
      reason: "invalid-verified-identity",
    };
  }

  if (
    Array.isArray(rawRecords) &&
    rawRecords.length === 0
  ) {
    return {
      bound: false,
      reason: "principal-not-found",
    };
  }

  if (
    !Array.isArray(rawRecords) ||
    rawRecords.length !== 1
  ) {
    return {
      bound: false,
      reason: "invalid-principal-record",
    };
  }

  const parsed =
    WorkforcePrincipalRecordSchema.safeParse(
      rawRecords[0]
    );

  if (!parsed.success) {
    return {
      bound: false,
      reason: "invalid-principal-record",
    };
  }

  const principal = parsed.data;

  if (
    principal.principalId !== token.principalId
  ) {
    return {
      bound: false,
      reason: "principal-identity-mismatch",
    };
  }

  if (
    principal.adminUserId !== token.adminUserId
  ) {
    return {
      bound: false,
      reason: "principal-account-mismatch",
    };
  }

  if (principal.status !== "active") {
    return {
      bound: false,
      reason: "principal-inactive",
    };
  }

  if (principal.revision !== token.principalRevision) {
    return {
      bound: false,
      reason: "principal-revision-mismatch",
    };
  }

  return Object.freeze({
    bound: true,
    principalId: principal.principalId,
    adminUserId: principal.adminUserId,
    revision: principal.revision,
    scope: "workforce-request",
    operationalAuthority: false,
  });
}
