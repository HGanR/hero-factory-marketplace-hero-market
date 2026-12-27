export const SKIPPER_CAMPAIGN_AUDIENCES = [
  "future_enrollments",
  "pending_accounts"
] as const;

export type SkipperCampaignAudience =
  typeof SKIPPER_CAMPAIGN_AUDIENCES[number];

export function isSkipperCampaignAudience(
  value: unknown
): value is SkipperCampaignAudience {
  return value === "future_enrollments" ||
    value === "pending_accounts";
}

export function isSkipperCampaignDuration(
  value: unknown
): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= 720;
}

export type SkipperCampaignScope = {
  audience: SkipperCampaignAudience;
  durationHours: number;
  replies: boolean;
  notify: boolean;
  specialistConsultation?: boolean;
};

/**
 * Scope is an exact, immutable decision. Reject inherited, accessor,
 * non-enumerable and unknown permissions before any spread/serialization.
 */
export function snapshotSkipperCampaignScope(
  value: unknown
): Readonly<SkipperCampaignScope> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("INVALID_CAMPAIGN_SCOPE");
  }

  const keys = Reflect.ownKeys(value);
  const consultation = Object.getOwnPropertyDescriptor(value, "specialistConsultation");
  const expected = ["audience", "durationHours", "replies", "notify",
    ...(consultation ? ["specialistConsultation"] : [])];
  if (keys.length !== expected.length || keys.some(key => typeof key !== "string" || !expected.includes(key)) ||
      (!consultation && "specialistConsultation" in value)) {
    throw new Error("INVALID_CAMPAIGN_SCOPE");
  }
  function read(key: string): unknown {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
      throw new Error("INVALID_CAMPAIGN_SCOPE");
    }
    return descriptor.value;
  }

  const audience = read("audience");
  const durationHours = read("durationHours");
  const replies = read("replies");
  const notify = read("notify");
  const permission = consultation ? read("specialistConsultation") : undefined;
  if (!isSkipperCampaignAudience(audience) || !isSkipperCampaignDuration(durationHours) ||
      typeof replies !== "boolean" || typeof notify !== "boolean" ||
      (consultation && typeof permission !== "boolean")) {
    throw new Error("INVALID_CAMPAIGN_SCOPE");
  }

  return Object.freeze({
    audience, durationHours, replies, notify,
    ...(consultation ? { specialistConsultation: permission as boolean } : {})
  });
}

export function validateSkipperCampaignScope(
  value: unknown
): value is SkipperCampaignScope {
  try {
    snapshotSkipperCampaignScope(value);
    return true;
  } catch {
    return false;
  }
}

export type SkipperCampaignPermissionRecord = Readonly<
  { fingerprintVersion: 2; specialistConsultationEnabled: null } |
  { fingerprintVersion: 3; specialistConsultationEnabled: 0 | 1 }
>;

/** V2 is absence, not an inferred or explicit false V3 permission. */
export function campaignPermissionRecord(
  value: unknown
): SkipperCampaignPermissionRecord {
  const scope = snapshotSkipperCampaignScope(value);
  return !Object.prototype.hasOwnProperty.call(scope, "specialistConsultation")
    ? Object.freeze({ fingerprintVersion: 2, specialistConsultationEnabled: null })
    : Object.freeze({ fingerprintVersion: 3, specialistConsultationEnabled: scope.specialistConsultation ? 1 : 0 });
}

/** Database integer strings must be canonical; missing fields do not equal NULL. */
export function matchesStoredCampaignPermission(
  scope: unknown,
  row: Record<string, unknown>
): boolean {
  const expected = campaignPermissionRecord(scope);
  const version = Object.getOwnPropertyDescriptor(row, "fingerprintVersion");
  const permission = Object.getOwnPropertyDescriptor(row, "specialistConsultationEnabled");
  if (!version || !("value" in version) || !permission || !("value" in permission)) return false;
  return (version.value === expected.fingerprintVersion ||
      version.value === String(expected.fingerprintVersion)) &&
    (expected.specialistConsultationEnabled === null
      ? permission.value === null
      : Object.is(permission.value, expected.specialistConsultationEnabled) ||
        permission.value === String(expected.specialistConsultationEnabled));
}

/** Exact audit scope equality, including presence versus false of V3. */
export function matchesSkipperCampaignScope(left: unknown, right: unknown): boolean {
  try {
    const a = snapshotSkipperCampaignScope(left);
    const b = snapshotSkipperCampaignScope(right);
    const ap = campaignPermissionRecord(a);
    const bp = campaignPermissionRecord(b);
    return a.audience === b.audience && a.durationHours === b.durationHours &&
      a.replies === b.replies && a.notify === b.notify &&
      ap.fingerprintVersion === bp.fingerprintVersion &&
      ap.specialistConsultationEnabled === bp.specialistConsultationEnabled;
  } catch {
    return false;
  }
}
