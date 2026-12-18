export type AuthorityOperation =
  "refresh" | "mutation";

export type AuthorityRequestLease = Readonly<{
  operation: AuthorityOperation;
  signal: AbortSignal;
}>;

export function createAuthorityRequestOwner() {
  let current: {
    lease: AuthorityRequestLease;
    controller: AbortController;
  } | null = null;

  let disposed = false;
  let reconciliationRequired = false;

  function acquire(
    operation: AuthorityOperation
  ): AuthorityRequestLease | null {
    if (
      disposed ||
      current ||
      (
        operation !== "refresh" &&
        operation !== "mutation"
      ) ||
      (
        operation === "mutation" &&
        reconciliationRequired
      )
    ) return null;

    const controller = new AbortController();

    const lease = Object.freeze({
      operation,
      signal: controller.signal
    });

    current = { lease, controller };

    return lease;
  }

  function owns(
    lease: AuthorityRequestLease
  ): boolean {
    return (
      !disposed &&
      current?.lease === lease &&
      !lease.signal.aborted
    );
  }

  function finish(
    lease: AuthorityRequestLease
  ): boolean {
    if (!owns(lease)) return false;

    current = null;

    return true;
  }

  function markUncertain(
    lease: AuthorityRequestLease
  ): boolean {
    if (
      !owns(lease) ||
      lease.operation !== "mutation"
    ) return false;

    reconciliationRequired = true;

    return true;
  }

  function cancel(): void {
    const previous = current;

    if (!previous) return;

    if (
      previous.lease.operation === "mutation"
    ) {
      reconciliationRequired = true;
    }

    current = null;

    previous.controller.abort();
  }

  function dispose(): void {
    disposed = true;
    cancel();
  }

  function status() {
    return {
      busy: current !== null,
      operation:
        current?.lease.operation ?? null,
      reconciliationRequired,
      disposed
    };
  }

  return Object.freeze({
    acquire,
    owns,
    finish,
    markUncertain,
    cancel,
    dispose,
    status
  });
}
