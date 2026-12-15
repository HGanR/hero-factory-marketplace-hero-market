import "server-only";

import {
  withSkipperCorrespondenceDb,
} from "./skipper-correspondence-db";

const COMMERCIAL_DB_DEADLINE_MS = 10000;

export async function withSkipperCommercialDb<T>(
  run: Parameters<typeof withSkipperCorrespondenceDb<T>>[1],
  parentSignal?: AbortSignal
): Promise<T> {
  const deadline = AbortSignal.timeout(
    COMMERCIAL_DB_DEADLINE_MS
  );

  const signal = parentSignal
    ? AbortSignal.any([deadline, parentSignal])
    : deadline;

  signal.throwIfAborted();

  return withSkipperCorrespondenceDb(signal, run);
}
