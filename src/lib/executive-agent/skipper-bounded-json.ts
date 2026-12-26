import "server-only";

export async function readSkipperBoundedJson(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
  options?: Readonly<{
    allowHttpError?: boolean;
  }>
): Promise<unknown> {
  signal?.throwIfAborted();

  if (
    (!response.ok && options?.allowHttpError !== true) ||
    !response.body
  ) {
    throw new Error("Provider response unavailable.");
  }

  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new Error("Invalid response limit.");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let complete = false;

  try {
    while (true) {
      signal?.throwIfAborted();

      const { done, value } = await reader.read();

      signal?.throwIfAborted();

      if (done) {
        complete = true;
        break;
      }

      total += value.byteLength;

      if (total > maxBytes) {
        throw new Error("Provider response exceeds limit.");
      }

      chunks.push(value);
    }

    return JSON.parse(
      Buffer.concat(chunks, total).toString("utf8")
    );
  } finally {
    if (!complete) {
      void reader.cancel().catch(() => {});
    }

    reader.releaseLock();
  }
}
