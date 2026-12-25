/**
 * Internal single-use execution authority.
 *
 * A successful persisted claim is required before authority
 * is issued. Authority is bound to the original database
 * instance, administrator, approval identity and payload.
 *
 * This module does not authenticate HTTP requests.
 * Callers must authenticate and apply policy before claiming.
 */

export type ExecutionApproval = {
  id: string;
  adminUserId: number;
  proposedAction: string;
  targetType: string | null;
  targetId: string | null;
  payloadJson: string;
  status: string;
  executedAt: Date | null;
};

export type ExecutionAuthority = Readonly<{
  approvalId: string;
}>;

type AuthorityRecord = {
  database: object;
  adminUserId: number;
  approval: Readonly<ExecutionApproval>;
};

function validOwner(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function createExecutionAuthorityBoundary() {
  const issued = new WeakMap<
    ExecutionAuthority,
    AuthorityRecord
  >();

  async function claim(input: {
    database: object;
    adminUserId: number;
    approvalId: string;
    readApproval: () => Promise<ExecutionApproval | null>;
    claimPending: (
      approval: Readonly<ExecutionApproval>
    ) => Promise<boolean>;
  }): Promise<ExecutionAuthority | null> {
    if (
      !validOwner(input.adminUserId) ||
      !input.approvalId.trim() ||
      input.approvalId === "legacy-inline"
    ) return null;

    const row = await input.readApproval();

    if (
      !row ||
      row.id !== input.approvalId ||
      row.adminUserId !== input.adminUserId ||
      row.status !== "pending" ||
      row.executedAt !== null
    ) return null;

    const approval = Object.freeze({ ...row });

    if (!(await input.claimPending(approval))) {
      return null;
    }

    const authority = Object.freeze({
      approvalId: approval.id,
    });

    issued.set(authority, {
      database: input.database,
      adminUserId: input.adminUserId,
      approval,
    });

    return authority;
  }

  function consume(input: {
    database: object;
    adminUserId: number;
    authority: ExecutionAuthority;
  }): Readonly<ExecutionApproval> | null {
    const record = issued.get(input.authority);

    if (
      !record ||
      record.database !== input.database ||
      record.adminUserId !== input.adminUserId
    ) return null;

    issued.delete(input.authority);

    return Object.freeze({
      ...record.approval,
      status: "approved",
    });
  }

  return Object.freeze({ claim, consume });
}
