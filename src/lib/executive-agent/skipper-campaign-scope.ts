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

export function validateSkipperCampaignScope(
  value: unknown
): value is SkipperCampaignScope {
  if (!value || typeof value !== "object" ||
      Array.isArray(value)) return false;

  const scope = value as Record<string, unknown>;

  return isSkipperCampaignAudience(scope.audience) &&
    isSkipperCampaignDuration(scope.durationHours) &&
    typeof scope.replies === "boolean" &&
    typeof scope.notify === "boolean" &&
    (!Object.prototype.hasOwnProperty.call(scope, "specialistConsultation") ||
      typeof Object.getOwnPropertyDescriptor(scope, "specialistConsultation")?.value === "boolean");
}
