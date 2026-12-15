import "server-only";

import mysql from "mysql2";
import type {
  Connection as PromiseConnection,
} from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import {
  mysql2ConnectionOptionsFromUrl,
} from "@/lib/db/mysql2-connection-options";

export const SKIPPER_DB_CONNECT_TIMEOUT_MS = 5_000;
export const SKIPPER_DB_CLEANUP_TIMEOUT_MS = 5_000;

type DestroyableTransport = {
  destroy(): unknown;
};

function activeTransport(
  connection: mysql.Connection
): DestroyableTransport {
  const transport = (
    connection as unknown as {
      stream?: DestroyableTransport;
    }
  ).stream;

  if (!transport || typeof transport.destroy !== "function") {
    throw new Error("SKIPPER database transport unavailable.");
  }

  return transport;
}

function createSkipperDb(conn: PromiseConnection) {
  return drizzle(conn, { schema, mode: "default" });
}

function awaitWithCancellation<T>(
  operation: Promise<T>,
  signal: AbortSignal
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);

    signal.addEventListener("abort", onAbort, {
      once: true,
    });

    operation.then(
      value => {
        signal.removeEventListener("abort", onAbort);

        if (signal.aborted) {
          reject(signal.reason);
        } else {
          resolve(value);
        }
      },
      error => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      }
    );

    if (signal.aborted) {
      signal.removeEventListener("abort", onAbort);
      onAbort();
    }
  });
}

export async function withSkipperCorrespondenceDb<T>(
  signal: AbortSignal,
  run: (
    db: ReturnType<typeof createSkipperDb>
  ) => Promise<T>
): Promise<T> {
  signal.throwIfAborted();

  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error("SKIPPER database unavailable.");
  }

  const options = mysql2ConnectionOptionsFromUrl(url);

  // Preserve local non-production connection compatibility.
  // Production correspondence requires authenticated TLS.
  if (
    process.env.NODE_ENV === "production" &&
    (
      typeof options === "string" ||
      !options.ssl ||
      typeof options.ssl !== "object"
    )
  ) {
    throw new Error(
      "SKIPPER production database requires verified TLS."
    );
  }

  const connectionOptions =
    typeof options === "string"
      ? {
          uri: options,
          connectTimeout: SKIPPER_DB_CONNECT_TIMEOUT_MS,
        }
      : {
          ...options,
          connectTimeout: SKIPPER_DB_CONNECT_TIMEOUT_MS,
          ...(options.ssl &&
              typeof options.ssl === "object"
            ? {
                ssl: {
                  ...options.ssl,
                  rejectUnauthorized: true,
                  verifyIdentity: true,
                },
              }
            : {}),
        };

  const handshakeSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(SKIPPER_DB_CONNECT_TIMEOUT_MS),
  ]);

  handshakeSignal.throwIfAborted();

  const core = mysql.createConnection(connectionOptions);

  let initialTransport: DestroyableTransport | undefined;
  let disposed = false;

  // Transport errors must not become unhandled emitter errors.
  core.on("error", () => {});

  const dispose = () => {
    if (disposed) return;
    disposed = true;

    try {
      activeTransport(core).destroy();
    } finally {
      try {
        initialTransport?.destroy();
      } finally {
        core.destroy();
      }
    }
  };

  const onAbort = () => {
    try {
      dispose();
    } catch {
      // Cancellation remains a failure even if disposal fails.
    }
  };

  try {
    initialTransport = activeTransport(core);

    signal.addEventListener("abort", onAbort, {
      once: true,
    });

    handshakeSignal.addEventListener("abort", onAbort, {
      once: true,
    });

    handshakeSignal.throwIfAborted();

    const connection = core.promise();

    connection.on("error", () => {});

    try {
      await awaitWithCancellation(
        connection.connect(),
        handshakeSignal
      );

      handshakeSignal.throwIfAborted();
    } finally {
      handshakeSignal.removeEventListener(
        "abort",
        onAbort
      );
    }

    signal.throwIfAborted();

    // Keep DATETIME comparisons and authorization
    // timestamp conversions consistently in UTC.
    await awaitWithCancellation(
      connection.query("SET SESSION time_zone = '+00:00'"),
      signal
    );

    signal.throwIfAborted();

    const result = await awaitWithCancellation(
      run(createSkipperDb(connection)),
      signal
    );

    signal.throwIfAborted();

    return result;
  } finally {
    signal.removeEventListener("abort", onAbort);

    handshakeSignal.removeEventListener(
      "abort",
      onAbort
    );

    dispose();
  }
}
