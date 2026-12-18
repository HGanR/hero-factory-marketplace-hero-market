export const workflows = [
  "registration_outreach",
  "incoming_reply"
] as const;

export const actions = [
  "grant",
  "suspend",
  "resume",
  "revoke"
] as const;

export const executionFlagNames = [
  "automaticCorrespondence",
  "autonomousCorrespondence",
  "emailVerification",
  "scheduler",
  "outreachSend"
] as const;

export type Workflow = typeof workflows[number];
export type Action = typeof actions[number];

export type AuthorityStatus =
  | "not_authorized"
  | "active"
  | "suspended"
  | "expired"
  | "revoked";

export type Authorization = {
  authorizedBy: number;
  authorityGeneration: string;
  authorizedAfter: number;
  expiresAfter: number;
  suspendedAfter: number | null;
  revokedAfter: number | null;
};

export type AuthorityEntry = {
  workflow: Workflow;
  status: AuthorityStatus;
  authorityEligible: boolean;
  executiveOwnershipConfirmed: boolean;
  generationValidated: boolean;
  authorization: Authorization | null;
};

export type AuthoritySnapshot = {
  ok: true;
  authorizations: AuthorityEntry[];
  executionFlags: Record<
    typeof executionFlagNames[number],
    boolean
  >;
};

function record(
  value: unknown
): value is Record<string, unknown> {
  return !!value &&
    typeof value === "object" &&
    !Array.isArray(value);
}

function positiveInteger(
  value: unknown
): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0;
}

function uuid(value: unknown): value is string {
  return typeof value === "string" &&
    value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

export function parseAuthoritySnapshot(
  value: unknown
): AuthoritySnapshot | null {
  if (
    !record(value) ||
    value.ok !== true ||
    !Array.isArray(value.authorizations) ||
    value.authorizations.length !== 2 ||
    !record(value.executionFlags)
  ) return null;

  const flags = value.executionFlags;

  if (
    !executionFlagNames.every(
      name => typeof flags[name] === "boolean"
    )
  ) return null;

  const seen = new Set<string>();
  const generations = new Set<string>();

  for (const entry of value.authorizations) {
    if (
      !record(entry) ||
      !workflows.some(w => w === entry.workflow) ||
      typeof entry.workflow !== "string" ||
      seen.has(entry.workflow) ||
      typeof entry.authorityEligible !== "boolean" ||
      typeof entry.executiveOwnershipConfirmed !== "boolean" ||
      typeof entry.generationValidated !== "boolean"
    ) return null;

    seen.add(entry.workflow);

    if (entry.status === "not_authorized") {
      if (
        entry.authorization !== null ||
        entry.authorityEligible ||
        entry.executiveOwnershipConfirmed ||
        entry.generationValidated
      ) return null;

      continue;
    }

    if (
      !["active", "suspended", "expired", "revoked"]
        .some(status => status === entry.status) ||
      !entry.generationValidated ||
      !record(entry.authorization)
    ) return null;

    const a = entry.authorization;

    if (
      !positiveInteger(a.authorizedBy) ||
      a.authorizedBy > 2147483647 ||
      !uuid(a.authorityGeneration) ||
      generations.has(a.authorityGeneration) ||
      !positiveInteger(a.authorizedAfter) ||
      !positiveInteger(a.expiresAfter) ||
      a.expiresAfter <= a.authorizedAfter
    ) return null;

    generations.add(a.authorityGeneration);

    for (const timestamp of [
      a.suspendedAfter,
      a.revokedAfter
    ]) {
      if (
        timestamp !== null &&
        (
          !positiveInteger(timestamp) ||
          timestamp < a.authorizedAfter
        )
      ) return null;
    }

    if (
      (entry.status === "revoked") !==
      (a.revokedAfter !== null)
    ) return null;

    if (
      entry.status === "active" &&
      a.suspendedAfter !== null
    ) return null;

    if (
      entry.status === "suspended" &&
      a.suspendedAfter === null
    ) return null;

    if (
      entry.authorityEligible !== (
        entry.status === "active" &&
        entry.executiveOwnershipConfirmed
      )
    ) return null;
  }

  return value as unknown as AuthoritySnapshot;
}

export function availableAuthorityActions(
  entry: AuthorityEntry
): readonly Action[] {
  switch (entry.status) {
    case "not_authorized":
    case "revoked":
      return ["grant"];

    case "expired":
      return ["grant", "revoke"];

    case "active":
      return entry.executiveOwnershipConfirmed
        ? ["suspend", "revoke"]
        : ["revoke"];

    case "suspended":
      return entry.executiveOwnershipConfirmed
        ? ["resume", "revoke"]
        : ["revoke"];

    default:
      return [];
  }
}

export function buildAuthorityMutation(
  entry: AuthorityEntry,
  action: Action,
  rationale: string,
  confirmed: boolean,
  duration: string
) {
  const reason = rationale.trim();

  if (
    confirmed !== true ||
    !availableAuthorityActions(entry).includes(action) ||
    reason.length < 10 ||
    reason.length > 1000 ||
    /[\x00-\x1f\x7f]/.test(reason)
  ) return null;

  const expectedAuthorityGeneration =
    entry.authorization?.authorityGeneration ?? null;

  if (
    entry.status === "not_authorized"
      ? expectedAuthorityGeneration !== null
      : !entry.generationValidated ||
        !uuid(expectedAuthorityGeneration)
  ) return null;

  const base = {
    expectedAuthorityGeneration,
    workflow: entry.workflow,
    action,
    rationale: reason,
    humanConfirmed: true as const
  };

  if (action !== "grant") return base;

  if (
    duration.length < 1 ||
    duration.length > 3 ||
    /[^0-9]/.test(duration) ||
    !/^[1-9][0-9]{0,2}$/.test(duration)
  ) {
    return null;
  }

  const durationHours = Number(duration);

  if (
    !Number.isInteger(durationHours) ||
    durationHours < 1 ||
    durationHours > 720
  ) return null;

  return { ...base, durationHours };
}

export function parseAuthorityReceipt(
  value: unknown,
  workflow: Workflow,
  action: Action
) {
  if (
    !record(value) ||
    value.ok !== true ||
    value.workflow !== workflow ||
    value.action !== action ||
    !uuid(value.auditId) ||
    !record(value.authorization) ||
    !uuid(value.authorization.authorityGeneration)
  ) return null;

  return {
    auditId: value.auditId,
    workflow,
    action,
    authorityGeneration:
      value.authorization.authorityGeneration
  };
}

export type AuthorityMutation = NonNullable<
  ReturnType<typeof buildAuthorityMutation>
>;

export type AuthorityReceipt = NonNullable<
  ReturnType<typeof parseAuthorityReceipt>
>;

export function parseBoundAuthorityReceipt(
  value: unknown,
  mutation: AuthorityMutation
): AuthorityReceipt | null {
  const expected =
    mutation.expectedAuthorityGeneration;

  if (
    expected !== null &&
    !uuid(expected)
  ) return null;

  if (
    mutation.action !== "grant" &&
    expected === null
  ) return null;

  const receipt = parseAuthorityReceipt(
    value,
    mutation.workflow,
    mutation.action
  );

  if (
    !receipt ||
    receipt.authorityGeneration === expected
  ) return null;

  return receipt;
}
