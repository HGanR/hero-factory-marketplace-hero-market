import "server-only";

import type { Connection } from "mysql2/promise";

import {
  resolveGeneralValidationConfig
} from "../executive-agent/skipper-general-validation-config";

import {
  GENERAL_VALIDATION_IDENTITY_QUERY,
  GENERAL_VALIDATION_TLS_QUERY,
  verifyGeneralValidationIdentity
} from "../executive-agent/skipper-general-validation-identity";

type Environment = Readonly<
  Record<string, string | undefined>
>;

export function generalValidationRequested(
  env: Environment = process.env
): boolean {
  return (
    env.SKIPPER_CAMPAIGN_VALIDATION_MODE !== undefined ||
    env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL !== undefined
  );
}

export async function verifyApplicationDatabaseConnection(
  connection: Connection,
  env: Environment = process.env
): Promise<void> {
  if (!generalValidationRequested(env)) {
    return;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  let destroyed = false;

  const unavailable = () =>
    new Error("General validation connection unavailable.");

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;

    try {
      connection.destroy();
    } catch {
      // Never disclose driver cleanup errors.
    }
  };

  try {
    resolveGeneralValidationConfig(env);

    const originalUrl = env.DATABASE_URL;

    const assertCurrent = () => {
      if (
        destroyed ||
        env.DATABASE_URL !== originalUrl
      ) {
        throw unavailable();
      }

      resolveGeneralValidationConfig(env);
    };

    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        destroy();
        reject(unavailable());
      }, 10000);
    });

    const inspect = async () => {
      assertCurrent();

      const [identityRows] = await connection.query(
        GENERAL_VALIDATION_IDENTITY_QUERY
      );

      assertCurrent();

      const [tlsRows] = await connection.query(
        GENERAL_VALIDATION_TLS_QUERY
      );

      assertCurrent();

      verifyGeneralValidationIdentity(
        identityRows,
        tlsRows
      );
    };

    await Promise.race([
      inspect(),
      deadline
    ]);

    assertCurrent();
  } catch {
    destroy();
    throw unavailable();
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
