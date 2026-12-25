export type WorkforceAccountEligibility =
  | Readonly<{
      eligible: true;
      adminUserId: number;
    }>
  | Readonly<{
      eligible: false;
      reason:
        | "invalid-authenticated-identity"
        | "account-not-found"
        | "invalid-account-record"
        | "account-identity-mismatch"
        | "account-inactive"
        | "account-unapproved";
    }>;

export function isValidWorkforceAccountId(
  value: unknown
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 2147483647
  );
}

function isDatabaseBoolean(
  value: unknown
): value is boolean | 0 | 1 {
  return (
    value === true ||
    value === false ||
    value === 0 ||
    value === 1
  );
}

/**
 * Account eligibility only.
 *
 * The caller must independently authenticate an
 * Executive Administrator and supply the resulting ID.
 *
 * This result does not grant administrator privileges,
 * approval authority, or operational execution authority.
 */
export function evaluateWorkforceAccountEligibility(
  authenticatedAdminUserId: unknown,
  rows: unknown
): WorkforceAccountEligibility {
  if (
    !isValidWorkforceAccountId(
      authenticatedAdminUserId
    )
  ) {
    return {
      eligible: false,
      reason: "invalid-authenticated-identity",
    };
  }

  if (!Array.isArray(rows)) {
    return {
      eligible: false,
      reason: "invalid-account-record",
    };
  }

  if (rows.length === 0) {
    return {
      eligible: false,
      reason: "account-not-found",
    };
  }

  if (rows.length !== 1) {
    return {
      eligible: false,
      reason: "invalid-account-record",
    };
  }

  const row: unknown = rows[0];

  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row)
  ) {
    return {
      eligible: false,
      reason: "invalid-account-record",
    };
  }

  const record = row as Record<string, unknown>;

  const keys = Object.keys(record).sort();

  if (
    keys.length !== 3 ||
    keys[0] !== "id" ||
    keys[1] !== "isActive" ||
    keys[2] !== "isApproved" ||
    !isValidWorkforceAccountId(record.id) ||
    !isDatabaseBoolean(record.isActive) ||
    !isDatabaseBoolean(record.isApproved)
  ) {
    return {
      eligible: false,
      reason: "invalid-account-record",
    };
  }

  if (record.id !== authenticatedAdminUserId) {
    return {
      eligible: false,
      reason: "account-identity-mismatch",
    };
  }

  if (
    record.isActive !== true &&
    record.isActive !== 1
  ) {
    return {
      eligible: false,
      reason: "account-inactive",
    };
  }

  if (
    record.isApproved !== true &&
    record.isApproved !== 1
  ) {
    return {
      eligible: false,
      reason: "account-unapproved",
    };
  }

  return Object.freeze({
    eligible: true,
    adminUserId: authenticatedAdminUserId,
  });
}
