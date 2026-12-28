import "server-only";

const DATABASE = "skipper_validation";

const ACCOUNT =
  "3NgLFcqZxAxMK2Q.skipper_app@%";

export const GENERAL_VALIDATION_IDENTITY_QUERY =
  "SELECT DATABASE() AS db, CURRENT_USER() AS account";

export const GENERAL_VALIDATION_TLS_QUERY =
  "SHOW SESSION STATUS LIKE 'Ssl_cipher'";

function unavailable(): Error {
  return new Error(
    "General validation database identity rejected."
  );
}

function singleRecord(
  rows: unknown
): Record<string, unknown> {
  if (
    !Array.isArray(rows) ||
    rows.length !== 1 ||
    !rows[0] ||
    typeof rows[0] !== "object" ||
    Array.isArray(rows[0])
  ) {
    throw unavailable();
  }

  return rows[0] as Record<string, unknown>;
}

export function verifyGeneralValidationIdentity(
  identityRows: unknown,
  tlsRows: unknown
) {
  const identity = singleRecord(identityRows);
  const tls = singleRecord(tlsRows);

  if (
    !Object.hasOwn(identity, "db") ||
    !Object.hasOwn(identity, "account") ||
    identity.db !== DATABASE ||
    identity.account !== ACCOUNT
  ) {
    throw unavailable();
  }

  if (
    !Object.hasOwn(tls, "Variable_name") ||
    !Object.hasOwn(tls, "Value") ||
    tls.Variable_name !== "Ssl_cipher" ||
    typeof tls.Value !== "string" ||
    tls.Value.length === 0 ||
    tls.Value.length > 128 ||
    /[^A-Za-z0-9_-]/.test(tls.Value)
  ) {
    throw unavailable();
  }

  return Object.freeze({
    database: DATABASE,
    account: ACCOUNT,
    tlsVerified: true as const,
  });
}
