import "server-only";

const HOST =
  "gateway01.us-east-1.prod.aws.tidbcloud.com";

const PORT = 4000;

const DATABASE = "skipper_validation";

const USER = "3NgLFcqZxAxMK2Q.skipper_app";

type Environment = Readonly<
  Record<string, string | undefined>
>;

export function resolveGeneralValidationConfig(
  env: Environment
) {
  const unavailable = () =>
    new Error("General validation database unavailable.");

  if (
    env.VERCEL_ENV !== "preview" ||
    env.SKIPPER_CAMPAIGN_VALIDATION_MODE !== "true"
  ) {
    throw unavailable();
  }

  const raw = env.DATABASE_URL;

  if (
    !raw ||
    raw.length > 8192 ||
    raw !== raw.trim() ||
    /[\s?#\x00-\x1f\x7f]/.test(raw)
  ) {
    throw unavailable();
  }

  try {
    const url = new URL(raw);

    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);

    if (
      url.protocol !== "mysql:" ||
      url.hostname !== HOST ||
      url.port !== String(PORT) ||
      url.pathname !== `/${DATABASE}` ||
      url.search ||
      url.hash ||
      user !== USER ||
      !password ||
      /[\x00-\x1f\x7f]/.test(password)
    ) {
      throw unavailable();
    }

    return {
      host: HOST,
      port: PORT,
      user: USER,
      password,
      database: DATABASE,
      ssl: {
        rejectUnauthorized: true as const,
        verifyIdentity: true as const,
      },
      connectTimeout: 5000,
      multipleStatements: false as const,
    };
  } catch {
    throw unavailable();
  }
}
