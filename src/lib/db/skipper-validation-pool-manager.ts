import "server-only";

import mysql from "mysql2/promise";

import type {
  Pool,
  PoolConnection
} from "mysql2/promise";

import {
  resolveValidationPoolConfig
} from "./skipper-validation-pool-config";

import {
  createValidationPoolAcquirer
} from "./skipper-validation-pool-acquisition";

import {
  createValidationPoolLifecycle
} from "./skipper-validation-pool-lifecycle";

import {
  createValidationPoolTransaction
} from "./skipper-validation-pool-transaction";

type Environment =
  Readonly<Record<string, string | undefined>>;

type Operation<T> =
  (connection: PoolConnection) => Promise<T>;

type Manager = Readonly<{
  withConnection<T>(run: Operation<T>): Promise<T>;
  transaction<T>(run: Operation<T>): Promise<T>;
}>;

export function createValidationPoolManager(
  env: Environment = process.env
): Manager {
  let pool: Pool | undefined;
  let manager: Manager | undefined;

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

  function initialize(): Manager {
    assertCurrent();

    if (manager) return manager;

    try {
      pool = mysql.createPool(
        resolveValidationPoolConfig(env)
      );

      const acquire =
        createValidationPoolAcquirer(pool, env);

      const withConnection =
        createValidationPoolLifecycle(acquire, env);

      const transaction =
        createValidationPoolTransaction(
          withConnection,
          env
        );

      assertCurrent();

      manager = Object.freeze({
        withConnection,
        transaction
      });

      return manager;

    } catch {
      const failedPool = pool;

      pool = undefined;
      manager = undefined;

      if (failedPool) {
        try {
          void failedPool.end().catch(() => {});
        } catch {
          // Never expose driver cleanup errors.
        }
      }

      throw unavailable();
    }
  }

  return Object.freeze({
    async withConnection<T>(
      run: Operation<T>
    ): Promise<T> {
      return initialize().withConnection(run);
    },

    async transaction<T>(
      run: Operation<T>
    ): Promise<T> {
      return initialize().transaction(run);
    }
  });
}

let sharedManager: Manager | undefined;

export function getValidationPoolManager(): Manager {
  if (!sharedManager) {
    sharedManager =
      createValidationPoolManager(process.env);
  }

  return sharedManager;
}
