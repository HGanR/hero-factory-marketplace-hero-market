import { z } from "zod";

/** Public input is visitor-reported only. No approval, qualification or booking status is accepted. */
export const welcomeDossierInput = z.object({
  sessionId: z.string().regex(/^[a-zA-Z0-9-]{8,80}$/),
  displayName: z.string().trim().min(1).max(120).optional(),
  email: z.string().email().max(320).optional(),
  businessStatus: z.enum(["has_business", "planning", "neither"]).optional(),
  businessState: z.string().max(60).nullable().optional(),
  businessNeeds: z.string().trim().min(1).max(2000).optional(),
  briefingConfirmed: z.literal(true).optional(),
}).strict().refine(input => !input.briefingConfirmed || !!input.businessNeeds, { message: "Confirmed briefing requires business needs" });

export type WelcomeDossierInput = z.infer<typeof welcomeDossierInput>;

export function buildWelcomeDossier(previous: Partial<WelcomeDossierInput> & { revision?: number; updatedAt?: string }, input: WelcomeDossierInput) {
  const changed = Object.entries(input).some(([key, value]) => previous[key as keyof WelcomeDossierInput] !== value);
  const priorRevision = Number.isSafeInteger(previous.revision) && Number(previous.revision) > 0 ? Number(previous.revision) : 0;
  const revision = priorRevision === 0 || changed ? priorRevision + 1 : priorRevision;
  return {
    ...previous,
    ...input,
    briefingConfirmed: input.briefingConfirmed === true ? true : input.businessNeeds !== undefined ? undefined : previous.briefingConfirmed,
    source: "reality_welcome_center" as const,
    evidence: "visitor_reported" as const,
    qualification: "pending_review" as const,
    revision,
    updatedAt: !changed && priorRevision > 0 && previous.updatedAt ? previous.updatedAt : new Date().toISOString(),
    recommendedAgent: "atlas-sales" as const,
    recommendedAction: "Review visitor needs and prepare an internal consultation strategy",
  };
}
