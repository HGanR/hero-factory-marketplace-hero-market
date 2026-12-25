export const WORKFORCE_VERIFICATION_TIMEOUT_MS = 5000;

export class WorkforceVerificationTimeoutError extends Error {
  constructor() {
    super("Workforce database verification timed out.");
    this.name = "WorkforceVerificationTimeoutError";
  }
}

export async function withWorkforceVerificationDeadline<T>(
  operation: () => Promise<T>,
  timeoutMs: number = WORKFORCE_VERIFICATION_TIMEOUT_MS
): Promise<T> {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > WORKFORCE_VERIFICATION_TIMEOUT_MS
  ) {
    throw new Error(
      "Invalid workforce verification deadline."
    );
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new WorkforceVerificationTimeoutError()
        );
      }, timeoutMs);
    });

    return await Promise.race([
      deadline,
      Promise.resolve().then(operation),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
