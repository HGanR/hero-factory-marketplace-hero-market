// Pure presentation policy. Does not authorize outreach or account deletion.
export const SKIPPER_RESPONSE_WINDOW_MS = 72 * 60 * 60 * 1000;

export type CorrespondenceReviewInput = {
  pendingAccount: boolean;
  confirmedSentAtMs: number | null;
  replyState: "none" | "received" | "unknown";
  deliveryUncertain: boolean;
  nowMs: number;
};

export function classifyCorrespondenceReview(input: CorrespondenceReviewInput) {
  if (!input.pendingAccount) return "not_pending" as const;
  if (input.replyState === "received") return "response_received" as const;
  if (input.deliveryUncertain || input.replyState === "unknown") return "reconcile" as const;
  if (input.confirmedSentAtMs === null) return "awaiting_contact" as const;
  if (!Number.isFinite(input.confirmedSentAtMs) || !Number.isFinite(input.nowMs) ||
      input.confirmedSentAtMs > input.nowMs) return "reconcile" as const;
  return input.nowMs - input.confirmedSentAtMs >= SKIPPER_RESPONSE_WINDOW_MS
    ? "manual_review" as const : "awaiting_response" as const;
}
