export const CAMPAIGN_VALIDATION_SCHEMA =
  "skipper_validation";

export const CAMPAIGN_VALIDATION_HOST =
  "gateway01.us-east-1.prod.aws.tidbcloud.com";

export const CAMPAIGN_VALIDATION_PORT = 4000;

export const CAMPAIGN_VALIDATION_USER =
  "3NgLFcqZxAxMK2Q.skipper_camp_v1";

export const CAMPAIGN_VALIDATION_ACCOUNT =
  `${CAMPAIGN_VALIDATION_USER}@%`;

export const CAMPAIGN_VALIDATION_MODE_ENV =
  "SKIPPER_CAMPAIGN_VALIDATION_MODE";

export const CAMPAIGN_VALIDATION_DATABASE_ENV =
  "SKIPPER_CAMPAIGN_VALIDATION_DATABASE_URL";

type ValidationEnvironment =
  Readonly<Record<string, string | undefined>>;

function reject(): never {
  throw new Error(
    "SKIPPER campaign validation configuration rejected."
  );
}

export function resolveCampaignValidationConfig(
  env: ValidationEnvironment
) {
  if (env[CAMPAIGN_VALIDATION_MODE_ENV] !== "true") {
    reject();
  }

  if (
    env.VERCEL_ENV !== undefined &&
    env.VERCEL_ENV !== "preview" &&
    env.VERCEL_ENV !== "development"
  ) {
    reject();
  }

  const raw = env[CAMPAIGN_VALIDATION_DATABASE_ENV];

  if (
    !raw ||
    raw.length > 8192 ||
    raw !== raw.trim() ||
    /\s/.test(raw) ||
    /[?#\x00-\x1f\x7f]/.test(raw) ||
    raw === env.DATABASE_URL
  ) {
    reject();
  }

  try {
    const url = new URL(raw);

    if (
      url.protocol !== "mysql:" ||
      url.hostname !== CAMPAIGN_VALIDATION_HOST ||
      url.port !== String(CAMPAIGN_VALIDATION_PORT) ||
      url.pathname !== `/${CAMPAIGN_VALIDATION_SCHEMA}` ||
      url.search ||
      url.hash
    ) {
      reject();
    }

    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);

    if (
      user !== CAMPAIGN_VALIDATION_USER ||
      !password ||
      /[\x00-\x1f\x7f]/.test(password)
    ) {
      reject();
    }

    if (env.DATABASE_URL) {
      const general = new URL(env.DATABASE_URL);

      if (
        general.hostname === url.hostname &&
        decodeURIComponent(general.username) === user
      ) {
        reject();
      }
    }

    return {
      host: CAMPAIGN_VALIDATION_HOST,
      port: CAMPAIGN_VALIDATION_PORT,
      user,
      password,
      database: CAMPAIGN_VALIDATION_SCHEMA,
      ssl: {
        rejectUnauthorized: true,
        verifyIdentity: true,
      },
      connectTimeout: 5000,
      multipleStatements: false,
    };
  } catch {
    return reject();
  }
}
