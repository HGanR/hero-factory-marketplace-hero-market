import { createHash } from "node:crypto";

import {
  CAMPAIGN_VALIDATION_MODE_ENV,
  CAMPAIGN_VALIDATION_DATABASE_ENV,
  resolveCampaignValidationConfig,
} from "./skipper-campaign-validation-config";

type DatabaseEnvironment =
  Readonly<Record<string, string | undefined>>;

export function captureCampaignDatabaseBinding(
  env: DatabaseEnvironment = process.env
): string {
  const validationRequested =
    env[CAMPAIGN_VALIDATION_MODE_ENV] !== undefined ||
    env[CAMPAIGN_VALIDATION_DATABASE_ENV] !== undefined;

  if (validationRequested) {
    resolveCampaignValidationConfig(env);
  }

  const material = JSON.stringify([
    "skipper-campaign-database-binding-v1",
    validationRequested ? "validation" : "legacy",
    env[CAMPAIGN_VALIDATION_MODE_ENV] ?? null,
    env[CAMPAIGN_VALIDATION_DATABASE_ENV] ?? null,
    env.DATABASE_URL ?? null,
    env.DATABASE_SSL ?? null,
    env.VERCEL_ENV ?? null,
    env.NODE_ENV ?? null,
  ]);

  return createHash("sha256")
    .update(material, "utf8")
    .digest("hex");
}

export function campaignDatabaseBindingIsCurrent(
  expected: string,
  env: DatabaseEnvironment = process.env
): boolean {
  if (
    typeof expected !== "string" ||
    !/^[a-f0-9]{64}$/.test(expected)
  ) {
    return false;
  }

  try {
    return captureCampaignDatabaseBinding(env) === expected;
  } catch {
    return false;
  }
}
