import "server-only";

export const VALIDATION_OPERATION_TIMEOUT_MS = 15000;

export class ValidationOperationDeadlineError extends Error {
  constructor() {
    super(
      "General validation operation outcome requires review."
    );

    this.name = "ValidationOperationDeadlineError";
  }
}

export async function withValidationOperationDeadline<T>(
  run: () => Promise<T>,
  invalidate: () => void,
  timeoutMs = VALIDATION_OPERATION_TIMEOUT_MS
): Promise<T> {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > VALIDATION_OPERATION_TIMEOUT_MS
  ) {
    throw new Error(
      "General validation operation deadline rejected."
    );
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        invalidate();
      } catch {
        // Cleanup failure must not suppress the deadline.
      }

      reject(new ValidationOperationDeadlineError());
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      Promise.resolve().then(run),
      deadline
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
