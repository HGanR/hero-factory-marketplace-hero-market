import {
  CAMPAIGN_VALIDATION_SCHEMA,
  CAMPAIGN_VALIDATION_ACCOUNT,
} from "./skipper-campaign-validation-config";

export const CAMPAIGN_IDENTITY_QUERY =
  "SELECT DATABASE() AS db, CURRENT_USER() AS account";

export const CAMPAIGN_TLS_QUERY =
  "SHOW SESSION STATUS LIKE 'Ssl_cipher'";

export type VerifiedCampaignDatabaseIdentity =
  Readonly<{
    database: typeof CAMPAIGN_VALIDATION_SCHEMA;
    account: typeof CAMPAIGN_VALIDATION_ACCOUNT;
    tlsVerified: true;
  }>;

function reject(): never {
  throw new Error(
    "SKIPPER campaign database identity rejected."
  );
}

function singleRecord(
  value: unknown
): Record<string, unknown> {
  if (!Array.isArray(value) || value.length !== 1) {
    return reject();
  }

  const row: unknown = value[0];

  if (
    row === null ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) {
    return reject();
  }

  return row as Record<string, unknown>;
}

export function verifyCampaignDatabaseIdentity(
  identityRows: unknown,
  tlsRows: unknown
): VerifiedCampaignDatabaseIdentity {
  const identity = singleRecord(identityRows);
  const tls = singleRecord(tlsRows);

  if (
    !Object.hasOwn(identity, "db") ||
    !Object.hasOwn(identity, "account") ||
    identity.db !== CAMPAIGN_VALIDATION_SCHEMA ||
    identity.account !== CAMPAIGN_VALIDATION_ACCOUNT
  ) {
    return reject();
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
    return reject();
  }

  return Object.freeze({
    database: CAMPAIGN_VALIDATION_SCHEMA,
    account: CAMPAIGN_VALIDATION_ACCOUNT,
    tlsVerified: true as const,
  });
}
