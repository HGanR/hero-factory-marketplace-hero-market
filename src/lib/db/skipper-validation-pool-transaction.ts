import "server-only";

import type {
  PoolConnection
} from "mysql2/promise";

import {
  resolveValidationPoolConfig
} from "./skipper-validation-pool-config";

type Environment =
  Readonly<Record<string, string | undefined>>;

type WithConnection = <T>(
  run: (connection: PoolConnection) => Promise<T>
) => Promise<T>;

export function createValidationPoolTransaction(
  withConnection: WithConnection,
  env: Environment = process.env
) {
  resolveValidationPoolConfig(env);

  const binding = Object.freeze({
    databaseUrl: env.DATABASE_URL,
    validationMode: env.SKIPPER_CAMPAIGN_VALIDATION_MODE,
    campaignUrl: env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL,
    deploymentEnvironment: env.VERCEL_ENV
  });

  const unavailable = () =>
    new Error("General validation transaction unavailable.");

  const review = () =>
    new Error(
      "General validation transaction outcome requires review."
    );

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

  return async function transaction<T>(
    run: (connection: PoolConnection) => Promise<T>
  ): Promise<T> {
    assertCurrent();

    return withConnection(async connection => {
      assertCurrent();

      try {
        await connection.beginTransaction();
      } catch {
        // The outer lifecycle discards the session.
        throw unavailable();
      }

      let result: T;

      try {
        assertCurrent();

        result = await run(connection);

        assertCurrent();

      } catch (error) {
        try {
          await connection.rollback();
        } catch {
          // Rollback failure leaves the outcome uncertain.
          throw review();
        }

        throw error;
      }

      try {
        await connection.commit();

      } catch {
        // A failed commit response does not prove rollback.
        // Never retry the transaction automatically.
        throw review();
      }

      try {
        assertCurrent();
      } catch {
        // Commit may already have succeeded.
        throw review();
      }

      return result;
    });
  };
}
