import "server-only";

import {
  withValidationOperationDeadline
} from "./skipper-validation-operation-deadline";

import type {
  PoolConnection
} from "mysql2/promise";

type AcquireConnection =
  () => Promise<PoolConnection>;

type Environment =
  Readonly<Record<string, string | undefined>>;

import {
  resolveValidationPoolConfig
} from "./skipper-validation-pool-config";

export function createValidationPoolLifecycle(
  acquire: AcquireConnection,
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

  return async function withConnection<T>(
    run: (connection: PoolConnection) => Promise<T>
  ): Promise<T> {
    let connection: PoolConnection | undefined;

    let disposed = false;

    function discard(): void {
      if (!connection || disposed) return;

      disposed = true;

      try {
        connection.destroy();
      } catch {
        // Never disclose driver cleanup errors.
      }
    }

    try {
      assertCurrent();

      connection = await acquire();

      assertCurrent();

    } catch {
      discard();

      throw unavailable();
    }

    const physicalConnection = connection;

    function assertLeaseActive(
      cleanup = false
    ): void {
      if (disposed) {
        throw new Error(
          "General validation connection lease unavailable."
        );
      }

      if (!cleanup) {
        assertCurrent();
      }
    }

    function guarded(
      property:
        | "query"
        | "execute"
        | "beginTransaction"
        | "commit"
        | "rollback"
    ) {
      const cleanup = property === "rollback";

      return async (...args: unknown[]) => {
        assertLeaseActive(cleanup);

        const method = Reflect.get(
          physicalConnection,
          property,
          physicalConnection
        );

        if (typeof method !== "function") {
          throw unavailable();
        }

        const result = await Reflect.apply(
          method,
          physicalConnection,
          args
        );

        // The transaction manager checks configuration
        // after initialization and before commit.
        assertLeaseActive(
          cleanup || property === "beginTransaction"
        );

        return result;
      };
    }

    const lease = Object.freeze({
      query: guarded("query"),
      execute: guarded("execute"),
      beginTransaction: guarded("beginTransaction"),
      commit: guarded("commit"),
      rollback: guarded("rollback")
    }) as unknown as PoolConnection;

    let result: T;

    try {
      result = await withValidationOperationDeadline(
        () => run(lease),
        discard
      );

    } catch (error) {
      discard();

      // Preserve the original application failure.
      throw error;
    }

    try {
      assertCurrent();

    } catch {
      discard();

      // The operation may already have committed.
      // Never retry automatically.
      throw new Error(
        "General validation operation outcome requires review."
      );
    }

    try {
      connection.release();

      disposed = true;

    } catch {
      discard();

      // Release failure does not establish rollback.
      throw new Error(
        "General validation operation outcome requires review."
      );
    }

    return result;
  };
}
