/** Aggregate-only registration audience view. Null means outreach evidence unavailable. */
export type RegistrationAudienceCounts = {
  generatedAt: string;
  total: number;
  today: number;
  pending: number;
  approved: number;
  verifiedEligible: number | null;
  queuedEligible: number | null;
  matchedResponses: number | null;
  contacted: number | null;
};
