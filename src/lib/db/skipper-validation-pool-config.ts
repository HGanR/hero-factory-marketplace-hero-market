import "server-only";

import type { PoolOptions } from "mysql2/promise";

import {
  resolveGeneralValidationConfig
} from "../executive-agent/skipper-general-validation-config";

export const VALIDATION_POOL_LIMITS = Object.freeze({
  connectionLimit: 4,
  maxIdle: 2,
  idleTimeout: 30000,
  waitForConnections: false,
  queueLimit: 16,
  resetOnRelease: true
});

export function resolveValidationPoolConfig(
  env: Readonly<Record<string, string | undefined>> =
    process.env
): PoolOptions {
  const connection =
    resolveGeneralValidationConfig(env);

  return {
    ...connection,
    ...VALIDATION_POOL_LIMITS,
    multipleStatements: false
  };
}
