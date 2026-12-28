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

import {
  CAMPAIGN_VALIDATION_MODE_ENV,
  CAMPAIGN_VALIDATION_DATABASE_ENV,
  resolveCampaignValidationConfig,
} from "./skipper-campaign-validation-config";

import {
  CAMPAIGN_IDENTITY_QUERY,
  CAMPAIGN_TLS_QUERY,
  verifyCampaignDatabaseIdentity,
} from "./skipper-campaign-validation-identity";

import {
  captureCampaignDatabaseBinding,
  campaignDatabaseBindingIsCurrent,
} from "./skipper-campaign-database-binding";

export const SKIPPER_DB_CONNECT_TIMEOUT_MS = 5_000;
export const SKIPPER_DB_CLEANUP_TIMEOUT_MS = 5_000;
export const SKIPPER_DB_SESSION_TIMEOUT_MS = 5_000;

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

function databaseConnectionUnavailable(): Error {
  return new Error(
    "SKIPPER database connection unavailable."
  );
}

function initializeDatabaseBoundary<T>(
  operation: () => T
): T {
  try {
    return operation();
  } catch {
    throw databaseConnectionUnavailable();
  }
}

async function awaitDatabaseInitialization<T>(
  operation: () => Promise<T>,
  signal: AbortSignal
): Promise<T> {
  signal.throwIfAborted();

  try {
    return await awaitWithCancellation(
      operation(),
      signal
    );
  } catch {
    signal.throwIfAborted();

    throw databaseConnectionUnavailable();
  }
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

  const validationRequested =
    process.env[CAMPAIGN_VALIDATION_MODE_ENV] !== undefined ||
    process.env[CAMPAIGN_VALIDATION_DATABASE_ENV] !== undefined;

  const databaseBinding = captureCampaignDatabaseBinding();
  const originalGeneralUrl = process.env.DATABASE_URL;

  const assertDatabaseConfigurationUnchanged = () => {
    if (!campaignDatabaseBindingIsCurrent(databaseBinding)) {
      throw new Error(
        "SKIPPER database configuration changed."
      );
    }
  };

  const options = validationRequested
    ? resolveCampaignValidationConfig(process.env)
    : (() => {
        if (!originalGeneralUrl) {
          throw new Error("SKIPPER database unavailable.");
        }

        return initializeDatabaseBoundary(
          () => mysql2ConnectionOptionsFromUrl(
            originalGeneralUrl
          )
        );
      })();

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
  assertDatabaseConfigurationUnchanged();

  const core = initializeDatabaseBoundary(
    () => mysql.createConnection(connectionOptions)
  );

  let initialTransport: DestroyableTransport | undefined;
  let disposed = false;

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

  let operationCompleted = false;

  try {
    initializeDatabaseBoundary(
      () => core.on("error", () => {})
    );

    initialTransport = initializeDatabaseBoundary(
      () => activeTransport(core)
    );

    signal.addEventListener("abort", onAbort, {
      once: true,
    });

    handshakeSignal.addEventListener("abort", onAbort, {
      once: true,
    });

    handshakeSignal.throwIfAborted();

    const connection = initializeDatabaseBoundary(
      () => core.promise()
    );

    initializeDatabaseBoundary(
      () => connection.on("error", () => {})
    );

    try {
      await awaitDatabaseInitialization(
        () => connection.connect(),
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
    assertDatabaseConfigurationUnchanged();

    if (validationRequested) {

      const identitySignal = AbortSignal.any([
        signal,
        AbortSignal.timeout(SKIPPER_DB_CONNECT_TIMEOUT_MS),
      ]);

      identitySignal.addEventListener("abort", onAbort, {
        once: true,
      });

      try {
        identitySignal.throwIfAborted();

        const [identityRows] = await awaitDatabaseInitialization(
          () => connection.query(CAMPAIGN_IDENTITY_QUERY),
          identitySignal
        );

        identitySignal.throwIfAborted();
        assertDatabaseConfigurationUnchanged();

        const [tlsRows] = await awaitDatabaseInitialization(
          () => connection.query(CAMPAIGN_TLS_QUERY),
          identitySignal
        );

        identitySignal.throwIfAborted();

        verifyCampaignDatabaseIdentity(
          identityRows,
          tlsRows
        );

        assertDatabaseConfigurationUnchanged();
      } finally {
        identitySignal.removeEventListener(
          "abort",
          onAbort
        );
      }
    }

    assertDatabaseConfigurationUnchanged();

    // Keep DATETIME comparisons and authorization
    // timestamp conversions consistently in UTC.
    const sessionSignal = AbortSignal.any([
      signal,
      AbortSignal.timeout(SKIPPER_DB_SESSION_TIMEOUT_MS),
    ]);

    sessionSignal.addEventListener("abort", onAbort, {
      once: true,
    });

    try {
      sessionSignal.throwIfAborted();

      await awaitDatabaseInitialization(
        () => connection.query("SET SESSION time_zone = '+00:00'"),
        sessionSignal
      );

      sessionSignal.throwIfAborted();
      assertDatabaseConfigurationUnchanged();
    } finally {
      sessionSignal.removeEventListener("abort", onAbort);
    }

    signal.throwIfAborted();

    assertDatabaseConfigurationUnchanged();

    const db = initializeDatabaseBoundary(
      () => createSkipperDb(connection)
    );

    const result = await awaitWithCancellation(
      run(db),
      signal
    );

    assertDatabaseConfigurationUnchanged();

    signal.throwIfAborted();

    operationCompleted = true;

    return result;
  } finally {
    signal.removeEventListener("abort", onAbort);

    handshakeSignal.removeEventListener(
      "abort",
      onAbort
    );

    try {
      dispose();
    } catch {
      // Preserve the original operation failure.
      // Never propagate raw transport cleanup errors.
      if (operationCompleted) {
        throw databaseConnectionUnavailable();
      }
    }
  }
}
