import "server-only";

import mysql from "mysql2/promise";

import type { Connection } from "mysql2/promise";

import {
  mysql2ConnectionOptionsFromUrl
} from "./mysql2-connection-options";

import {
  generalValidationRequested,
  verifyApplicationDatabaseConnection
} from "./skipper-validation-connection-guard";

export async function createVerifiedApplicationConnection(
  databaseUrl: string
): Promise<Connection> {
  const env = process.env;

  const validationRequested =
    generalValidationRequested(env);

  if (!validationRequested) {
    const options =
      mysql2ConnectionOptionsFromUrl(databaseUrl);

    return typeof options === "string"
      ? mysql.createConnection(options)
      : mysql.createConnection(options);
  }

  const binding = {
    databaseUrl: env.DATABASE_URL,
    validationMode: env.SKIPPER_CAMPAIGN_VALIDATION_MODE,
    campaignUrl: env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL,
    deploymentEnvironment: env.VERCEL_ENV
  };

  let connection: Connection | undefined;

  let verificationOwnsCleanup = false;

  const unavailable = () =>
    new Error("General validation connection unavailable.");

  const assertCurrent = () => {
    if (
      env.DATABASE_URL !== binding.databaseUrl ||
      env.SKIPPER_CAMPAIGN_VALIDATION_MODE !==
        binding.validationMode ||
      env.SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL !==
        binding.campaignUrl ||
      env.VERCEL_ENV !== binding.deploymentEnvironment ||
      !generalValidationRequested(env)
    ) {
      throw unavailable();
    }
  };

  try {
    assertCurrent();

    const options =
      mysql2ConnectionOptionsFromUrl(databaseUrl);

    if (typeof options === "string") {
      throw unavailable();
    }

    assertCurrent();

    connection = await mysql.createConnection(options);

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
    if (connection && !verificationOwnsCleanup) {
      try {
        connection.destroy();
      } catch {
        // Never disclose driver cleanup errors.
      }
    }

    throw unavailable();
  }
}
