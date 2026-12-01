/** Visitor text must never become an executable agent instruction. */
export function realityDossierHandoff(contactId: string, revision: unknown) {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(contactId)) return null;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) return null;
  return {
    contactId,
    revision,
    source: "reality_welcome_center",
    trust: "unverified_visitor_data",
    recommendedAgent: "atlas-sales",
    action: "internal_review_only",
    executionAuthorized: false,
    externalCommunicationAuthorized: false,
    approvalRequired: true,
  } as const;
}
