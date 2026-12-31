export const ENTERPRISE_NAME_MIN_LENGTH = 2;
export const ENTERPRISE_NAME_MAX_LENGTH = 160;

export type EnterpriseNameResult =
  | { ok: true; name: string }
  | { ok: false; error: 'INVALID_ENTERPRISE_NAME' };

export function validateEnterpriseName(
  value: unknown
): EnterpriseNameResult {
  if (typeof value !== 'string') {
    return { ok: false, error: 'INVALID_ENTERPRISE_NAME' };
  }

  // Reject control characters and invisible direction overrides.
  if (/[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(value)) {
    return { ok: false, error: 'INVALID_ENTERPRISE_NAME' };
  }

  const name = value.normalize('NFC').trim();

  if (
    name.length < ENTERPRISE_NAME_MIN_LENGTH ||
    name.length > ENTERPRISE_NAME_MAX_LENGTH ||
    !/[\p{L}\p{N}]/u.test(name)
  ) {
    return { ok: false, error: 'INVALID_ENTERPRISE_NAME' };
  }

  return { ok: true, name };
}

export function validateEnterpriseRequest(
  value: unknown
): EnterpriseNameResult {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return { ok: false, error: 'INVALID_ENTERPRISE_NAME' };
  }

  const keys = Object.keys(value);

  // Ownership and workspace identifiers must be server-derived.
  if (keys.length !== 1 || keys[0] !== 'name') {
    return { ok: false, error: 'INVALID_ENTERPRISE_NAME' };
  }

  return validateEnterpriseName(
    (value as Record<string, unknown>).name
  );
}
