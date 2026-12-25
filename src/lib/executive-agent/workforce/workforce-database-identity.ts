import {
  WORKFORCE_VALIDATION_SCHEMA,
  WORKFORCE_DATABASE_USER,
} from "./workforce-database-config";

export const WORKFORCE_DATABASE_ACCOUNT =
  `${WORKFORCE_DATABASE_USER}@%`;

export type WorkforceDatabaseIdentity = Readonly<{
  database: typeof WORKFORCE_VALIDATION_SCHEMA;
  account: string;
  tlsVerified: true;
}>;

function unavailable(): Error {
  return new Error(
    "Workforce database identity verification failed."
  );
}

function singleRecord(
  value: unknown
): Record<string, unknown> {
  if (!Array.isArray(value) || value.length !== 1) {
    throw unavailable();
  }

  const row: unknown = value[0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) {
    throw unavailable();
  }

  return row as Record<string, unknown>;
}

/**
 * Validates database-reported identity and TLS status.
 *
 * TLS certificate and hostname verification must also
 * be enforced independently by the connection factory.
 *
 * This result is not operational authorization.
 */
export function verifyWorkforceDatabaseIdentity(
  identityRows: unknown,
  tlsRows: unknown
): WorkforceDatabaseIdentity {
  const identity = singleRecord(identityRows);
  const tls = singleRecord(tlsRows);

  if (
    identity.db !== WORKFORCE_VALIDATION_SCHEMA ||
    identity.account !== WORKFORCE_DATABASE_ACCOUNT
  ) {
    throw unavailable();
  }

  if (
    tls.Variable_name !== "Ssl_cipher" ||
    typeof tls.Value !== "string" ||
    tls.Value.length < 1 ||
    tls.Value.length > 128 ||
    !/^[A-Za-z0-9_-]+$/.test(tls.Value)
  ) {
    throw unavailable();
  }

  return Object.freeze({
    database: WORKFORCE_VALIDATION_SCHEMA,
    account: WORKFORCE_DATABASE_ACCOUNT,
    tlsVerified: true,
  });
}
