import "server-only";

import type {
  Pool,
  PoolConnection
} from "mysql2/promise";

import {
  resolveValidationPoolConfig
} from "./skipper-validation-pool-config";

import {
  verifyApplicationDatabaseConnection
} from "./skipper-validation-connection-guard";

type Environment =
  Readonly<Record<string, string | undefined>>;

export function createValidationPoolAcquirer(
  pool: Pick<Pool, "getConnection">,
  env: Environment = process.env
) {
  const unavailable = () =>
    new Error("General validation connection unavailable.");

  resolveValidationPoolConfig(env);

  const binding = Object.freeze({
    databaseUrl: env.DATABASE_URL,
    validationMode: env.SKIPPER_CAMPAIGN_VALIDATION_MODE,
    campaignUrl: env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL,
    deploymentEnvironment: env.VERCEL_ENV
  });

  function assertCurrent(): void {
    if (
      env.DATABASE_URL !== binding.databaseUrl ||
      env.SKIPPER_CAMPAIGN_VALIDATION_MODE !==
        binding.validationMode ||
      env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL !==
        binding.campaignUrl ||
      env.VERCEL_ENV !== binding.deploymentEnvironment
    ) {
      throw unavailable();
    }

    resolveValidationPoolConfig(env);
  }

  return async function acquire():
    Promise<PoolConnection> {

    let connection: PoolConnection | undefined;
    let verificationOwnsCleanup = false;
    let expired = false;

    let timer:
      ReturnType<typeof setTimeout> | undefined;

    function discard(conn: PoolConnection): void {
      try {
        conn.destroy();
      } catch {
        // Never disclose driver cleanup errors.
      }
    }

    try {
      assertCurrent();

      const pending = pool.getConnection().then(conn => {
        if (expired) {
          discard(conn);
          throw unavailable();
        }

        return conn;
      });

      const deadline = new Promise<never>(
        (_, reject) => {
          timer = setTimeout(() => {
            expired = true;
            reject(unavailable());
          }, 7000);
        }
      );

      connection = await Promise.race([
        pending,
        deadline
      ]);

      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }

      assertCurrent();

      verificationOwnsCleanup = true;

      await verifyApplicationDatabaseConnection(
        connection,
        env
      );

      verificationOwnsCleanup = false;

      assertCurrent();

      return connection;

    } catch {
      expired = true;

      if (connection && !verificationOwnsCleanup) {
        discard(connection);
      }

      throw unavailable();

    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  };
}
