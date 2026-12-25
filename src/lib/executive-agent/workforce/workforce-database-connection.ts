import "server-only";

import mysql from "mysql2/promise";

import {
  withWorkforceVerificationDeadline,
} from "./workforce-database-deadline";

import {
  resolveWorkforceDatabaseConfig,
  type WorkforceDatabaseConfig,
} from "./workforce-database-config";

import {
  verifyWorkforceDatabaseIdentity,
  type WorkforceDatabaseIdentity,
} from "./workforce-database-identity";

type Environment = Readonly<
  Record<string, string | undefined>
>;

export type WorkforceConnectionPort = {
  query(
    sql: string
  ): Promise<readonly [unknown, unknown]>;

  end(): Promise<void>;

  destroy(): void;
};

type ConnectionFactory<C extends WorkforceConnectionPort> =
  (config: WorkforceDatabaseConfig) => Promise<C>;

function unavailable(): Error {
  return new Error(
    "Workforce validation connection unavailable."
  );
}

async function destroySafely(
  connection: WorkforceConnectionPort
): Promise<void> {
  try {
    connection.destroy();
  } catch {
    // Never expose driver errors or credentials.
  }
}

/**
 * Internal connection lifecycle boundary.
 *
 * No connection is exposed before configuration,
 * database identity and TLS status verification.
 *
 * This function does not authorize operational writes.
 */
export async function withVerifiedWorkforceConnection<
  C extends WorkforceConnectionPort,
  T
>(
  env: Environment,
  connect: ConnectionFactory<C>,
  run: (
    connection: C,
    identity: WorkforceDatabaseIdentity
  ) => Promise<T>
): Promise<T> {
  let connection: C | undefined;

  try {
    const config =
      resolveWorkforceDatabaseConfig(env);

    connection = await connect(config);

    const verifiedConnection = connection;

    const [identityRows] =
      await withWorkforceVerificationDeadline(
        () => verifiedConnection.query(
          "SELECT DATABASE() AS db, CURRENT_USER() AS account"
        )
      );

    const [tlsRows] =
      await withWorkforceVerificationDeadline(
        () => verifiedConnection.query(
          "SHOW SESSION STATUS LIKE 'Ssl_cipher'"
        )
      );

    const identity =
      verifyWorkforceDatabaseIdentity(
        identityRows,
        tlsRows
      );

    const result = await run(
      connection,
      identity
    );

    // Graceful cleanup must not leave a workforce request
    // suspended indefinitely. A failed or timed-out close
    // enters the existing fail-closed destruction path.
    await withWorkforceVerificationDeadline(
      () => verifiedConnection.end()
    );

    connection = undefined;

    return result;

  } catch {
    if (connection) {
      await destroySafely(connection);
    }

    throw unavailable();
  }
}

/**
 * Dedicated server-only workforce connection.
 *
 * Never uses the platform connection cache,
 * getDb(), withIsolatedDb(), or DATABASE_URL
 * as a connection fallback.
 */
export async function withWorkforceDatabaseConnection<T>(
  run: (
    connection: mysql.Connection,
    identity: WorkforceDatabaseIdentity
  ) => Promise<T>
): Promise<T> {
  return withVerifiedWorkforceConnection(
    process.env,
    config => mysql.createConnection(config),
    run
  );
}
