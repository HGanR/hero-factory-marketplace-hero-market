import "server-only";

export const SKIPPER_REQUEST_BODY_TIMEOUT_MS = 5000;

export class SkipperRequestBodyError extends Error {
  constructor(
    public readonly code: string,
    public readonly httpStatus: number
  ) {
    super(code);
    this.name = "SkipperRequestBodyError";
  }
}

export async function readSkipperRequestJson(
  request: Pick<Request, "body" | "signal">,
  maxBytes: number,
  timeoutMs = SKIPPER_REQUEST_BODY_TIMEOUT_MS
): Promise<unknown> {
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes <= 0 ||
    maxBytes > 65536 ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 30000
  ) {
    throw new Error("INVALID_REQUEST_READER_CONFIGURATION");
  }

  if (request.signal.aborted) {
    throw new SkipperRequestBodyError(
      "REQUEST_CANCELLED", 400
    );
  }

  if (!request.body) {
    throw new SkipperRequestBodyError(
      "INVALID_REQUEST", 400
    );
  }

  const reader = request.body.getReader();

  const decoder = new TextDecoder("utf-8", {
    fatal: true
  });

  let size = 0;
  let raw = "";
  let completed = false;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  const interruption = new Promise<never>(
    (_, reject) => {
      onAbort = () => reject(
        new SkipperRequestBodyError(
          "REQUEST_CANCELLED", 400
        )
      );

      request.signal.addEventListener(
        "abort", onAbort, { once: true }
      );

      timer = setTimeout(() => {
        reject(new SkipperRequestBodyError(
          "REQUEST_TIMEOUT", 408
        ));
      }, timeoutMs);

      if (request.signal.aborted) {
        onAbort();
      }
    }
  );

  try {
    for (;;) {
      const { done, value } = await Promise.race([
        reader.read(),
        interruption
      ]);

      if (request.signal.aborted) {
        throw new SkipperRequestBodyError(
          "REQUEST_CANCELLED", 400
        );
      }

      if (done) {
        completed = true;
        break;
      }

      size += value.byteLength;

      if (size > maxBytes) {
        throw new SkipperRequestBodyError(
          "PAYLOAD_TOO_LARGE", 413
        );
      }

      try {
        raw += decoder.decode(value, {
          stream: true
        });
      } catch {
        throw new SkipperRequestBodyError(
          "INVALID_UTF8", 400
        );
      }
    }

    try {
      raw += decoder.decode();
    } catch {
      throw new SkipperRequestBodyError(
        "INVALID_UTF8", 400
      );
    }

    try {
      return JSON.parse(raw);
    } catch {
      throw new SkipperRequestBodyError(
        "INVALID_JSON", 400
      );
    }

  } catch (error) {
    if (error instanceof SkipperRequestBodyError) {
      throw error;
    }

    throw new SkipperRequestBodyError(
      "INVALID_REQUEST", 400
    );

  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }

    if (onAbort) {
      request.signal.removeEventListener(
        "abort", onAbort
      );
    }

    if (!completed) {
      void reader.cancel().catch(() => {});
    }

    reader.releaseLock();
  }
}
