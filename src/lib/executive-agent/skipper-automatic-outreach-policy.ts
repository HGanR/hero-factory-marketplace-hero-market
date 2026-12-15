/** Pure eligibility policy. Not an approval record or transmission capability.
 * All evidence must be resolved server-side, never from customer request fields.
 */
export type AutomaticOutreachEvidence = {
  memberId: number;
  recipientEmail: string;
  registeredEmail: string;
  memberExists: boolean;
  consentRecorded: boolean;
  suppressed: boolean;
  existingInitialOutreach: boolean;
  dueAt: Date;
  now: Date;
};

export function evaluateAutomaticRegistrationOutreach(
  evidence: AutomaticOutreachEvidence,
  config: { enabled: boolean; pilotRecipient: string },
): { eligible: boolean; reason: string } {
  const deny = (reason: string) => ({ eligible: false, reason });
  if (!config.enabled) return deny("disabled");
  const recipient = evidence.recipientEmail.trim().toLowerCase();
  const pilot = config.pilotRecipient.trim().toLowerCase();
  if (!pilot || recipient !== pilot) return deny("outside_pilot");
  if (!Number.isSafeInteger(evidence.memberId) || evidence.memberId <= 0 || evidence.memberExists !== true) return deny("member_unavailable");
  if (!recipient || recipient !== evidence.registeredEmail.trim().toLowerCase()) return deny("recipient_mismatch");
  if (evidence.consentRecorded !== true || evidence.suppressed !== false) return deny("consent_or_suppression");
  if (evidence.existingInitialOutreach !== false) return deny("duplicate_or_unknown");
  if (!Number.isFinite(evidence.dueAt.getTime()) || !Number.isFinite(evidence.now.getTime()) || evidence.dueAt > evidence.now) return deny("not_due");
  return { eligible: true, reason: "eligible_for_authorization_review" };
}
