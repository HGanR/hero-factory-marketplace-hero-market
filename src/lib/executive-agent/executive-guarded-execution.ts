import type {
  ExecutionApproval,
  ExecutionAuthority,
} from "./executive-execution-authority";

export type GuardedExecutionResult<T> =
  | { authorized: true; result: T }
  | {
      authorized: false;
      code: "INVALID_EXECUTION_AUTHORITY";
      message: string;
    };

export async function executeWithAuthority<T>(
  input: {
    database: object;
    adminUserId: number;
    authority: ExecutionAuthority;
  },
  ports: {
    consume: (
      database: object,
      adminUserId: number,
      authority: ExecutionAuthority
    ) => Readonly<ExecutionApproval> | null;

    execute: (
      approval: Readonly<ExecutionApproval>
    ) => Promise<T>;
  }
): Promise<GuardedExecutionResult<T>> {
  const denied = {
    authorized: false,
    code: "INVALID_EXECUTION_AUTHORITY",
    message: "Valid execution authority is required.",
  } as const;

  if (
    !Number.isSafeInteger(input.adminUserId) ||
    input.adminUserId <= 0 ||
    !input.authority ||
    typeof input.authority !== "object"
  ) return denied;

  const approval = ports.consume(
    input.database,
    input.adminUserId,
    input.authority
  );

  if (
    !approval ||
    approval.id !== input.authority.approvalId ||
    approval.adminUserId !== input.adminUserId ||
    approval.status !== "approved" ||
    approval.executedAt !== null
  ) return denied;

  const result = await ports.execute(approval);

  return {
    authorized: true,
    result,
  };
}
