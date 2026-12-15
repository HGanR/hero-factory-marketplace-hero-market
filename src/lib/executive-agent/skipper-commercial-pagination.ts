import "server-only";

export type SkipperPaginationCheckpoint = {
  nextPageToken: string | null;
  pagesProcessed: number;
  messagesProcessed: number;
};

type PaginationDependencies = {
  signal: AbortSignal;

  assertOwnership: () => Promise<void>;

  synchronize: (
    pageToken: string | undefined,
    signal: AbortSignal
  ) => Promise<{
    processed: number;
    nextPageToken: string | null;
  }>;

  persist: (
    checkpoint: SkipperPaginationCheckpoint
  ) => Promise<void>;
};

function validToken(value: unknown): boolean {
  return value === null || (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 2048 &&
    !/[\x00-\x1f\x7f]/.test(value)
  );
}

function validCount(value: number): boolean {
  return Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 4294967295;
}

/**
 * Process exactly one mailbox page per invocation.
 * Existing mailbox cooldown remains enforced.
 * The persistent adapter must fence checkpoint writes
 * against current scheduler ownership.
 */
export async function advanceSkipperCommercialPagination(
  checkpoint: SkipperPaginationCheckpoint,
  deps: PaginationDependencies
) {
  if (
    !validToken(checkpoint.nextPageToken) ||
    !validCount(checkpoint.pagesProcessed) ||
    !validCount(checkpoint.messagesProcessed)
  ) {
    throw new Error("Invalid synchronization checkpoint.");
  }

  deps.signal.throwIfAborted();

  await deps.assertOwnership();

  deps.signal.throwIfAborted();

  const page = await deps.synchronize(
    checkpoint.nextPageToken ?? undefined,
    deps.signal
  );

  deps.signal.throwIfAborted();

  if (
    !validToken(page.nextPageToken) ||
    !validCount(page.processed) ||
    page.processed > 5
  ) {
    throw new Error("Invalid mailbox page.");
  }

  if (
    page.nextPageToken !== null &&
    page.nextPageToken === checkpoint.nextPageToken
  ) {
    throw new Error("Mailbox pagination did not advance.");
  }

  const next = {
    nextPageToken: page.nextPageToken,
    pagesProcessed: checkpoint.pagesProcessed + 1,
    messagesProcessed:
      checkpoint.messagesProcessed + page.processed,
  };

  if (
    !validCount(next.pagesProcessed) ||
    !validCount(next.messagesProcessed)
  ) {
    throw new Error("Synchronization counter overflow.");
  }

  await deps.assertOwnership();

  deps.signal.throwIfAborted();

  await deps.persist(next);

  deps.signal.throwIfAborted();

  return {
    processed: page.processed,
    nextPageToken: next.nextPageToken,
    complete: next.nextPageToken === null,
    checkpoint: next,
  };
}
