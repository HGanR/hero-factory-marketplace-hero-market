import "server-only";

/**
 * Accept only safe integer numbers or canonical
 * unsigned decimal strings from database storage.
 *
 * Invalid evidence returns NaN and must fail
 * existing integer and range validation.
 */
export function parseSkipperDatabaseInteger(
  value: unknown
): number {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) &&
      value >= 0 &&
      !Object.is(value, -0)
      ? value
      : Number.NaN;
  }

  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 16 ||
    /[^0-9]/.test(value) ||
    (value.length > 1 && value[0] === "0")
  ) {
    return Number.NaN;
  }

  const parsed = Number(value);

  return Number.isSafeInteger(parsed) &&
    parsed >= 0
    ? parsed
    : Number.NaN;
}
