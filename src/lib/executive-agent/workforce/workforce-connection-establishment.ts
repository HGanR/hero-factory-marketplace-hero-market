import "server-only";

export const WORKFORCE_CONNECTION_TIMEOUT_MS = 10000;

function unavailable(): Error {
  return new Error(
    "Workforce connection establishment unavailable."
  );
}

/**
 * Bounds connection establishment without assuming
 * that a Promise deadline cancels the underlying
 * connection attempt.
 *
 * The trusted disposal callback must preserve any
 * connection already owned by another operation.
 */
export function establishWorkforceConnection<T>(
  connect: () => Promise<T>,
  disposeLate: (connection: T) => void,
  timeoutMs = WORKFORCE_CONNECTION_TIMEOUT_MS
): Promise<T> {

  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > WORKFORCE_CONNECTION_TIMEOUT_MS
  ) {
    return Promise.reject(unavailable());
  }

  return new Promise<T>((resolve, reject) => {
    let state:
      "pending" |
      "accepted" |
      "expired" |
      "rejected" = "pending";

    const expiresAt =
      performance.now() + timeoutMs;

    const timer = setTimeout(() => {
      if (state !== "pending") {
        return;
      }

      state = "expired";
      reject(unavailable());
    }, timeoutMs);

    function dispose(connection: T): void {
      try {
        disposeLate(connection);
      } catch {
        // Never expose late cleanup errors.
      }
    }

    Promise.resolve()
      .then(connect)
      .then(
        connection => {
          if (
            state === "expired" ||
            (
              state === "pending" &&
              performance.now() >= expiresAt
            )
          ) {
            state = "expired";
            clearTimeout(timer);

            reject(unavailable());
            dispose(connection);
            return;
          }

          if (state !== "pending") {
            return;
          }

          state = "accepted";
          clearTimeout(timer);
          resolve(connection);
        },

        () => {
          if (state !== "pending") {
            return;
          }

          state = "rejected";
          clearTimeout(timer);
          reject(unavailable());
        }
      );
  });
}
