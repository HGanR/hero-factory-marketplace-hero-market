export const WORKFORCE_VALIDATION_SCHEMA =
  "skipper_validation";

export const WORKFORCE_DATABASE_ENV =
  "SKIPPER_WORKFORCE_DATABASE_URL";

export const WORKFORCE_DATABASE_HOST =
  "gateway01.us-east-1.prod.aws.tidbcloud.com";

export const WORKFORCE_DATABASE_PORT = 4000;

export const WORKFORCE_DATABASE_USER =
  "3NgLFcqZxAxMK2Q.skipper_wf2";

type Environment = Readonly<
  Record<string, string | undefined>
>;

export type WorkforceDatabaseConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: typeof WORKFORCE_VALIDATION_SCHEMA;
  ssl: {
    rejectUnauthorized: true;
    verifyIdentity: true;
  };
  connectTimeout: number;
  multipleStatements: false;
};

export function resolveWorkforceDatabaseConfig(
  env: Environment
): WorkforceDatabaseConfig {
  const unavailable = () =>
    new Error("Workforce validation database unavailable.");

  if (
    env.VERCEL_ENV !== undefined &&
    env.VERCEL_ENV !== "preview" &&
    env.VERCEL_ENV !== "development"
  ) {
    throw unavailable();
  }

  const raw = env[WORKFORCE_DATABASE_ENV];

  if (
    typeof raw !== "string" ||
    !raw ||
    raw.length > 8192 ||
    raw !== raw.trim()
  ) {
    throw unavailable();
  }

  if (
    env.DATABASE_URL &&
    raw === env.DATABASE_URL.trim()
  ) {
    throw unavailable();
  }

  try {
    const url = new URL(raw);

    if (
      url.protocol !== "mysql:" ||
      !url.hostname ||
      !url.username ||
      !url.password ||
      url.pathname !==
        `/${WORKFORCE_VALIDATION_SCHEMA}` ||
      url.search ||
      url.hash
    ) {
      throw unavailable();
    }

    const host = url.hostname.toLowerCase();

    if (host !== WORKFORCE_DATABASE_HOST) {
      throw unavailable();
    }

    const port = url.port
      ? Number(url.port)
      : WORKFORCE_DATABASE_PORT;

    if (port !== WORKFORCE_DATABASE_PORT) {
      throw unavailable();
    }

    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);

    if (
      user !== WORKFORCE_DATABASE_USER ||
      !password ||
      /[\x00-\x1f\x7f]/.test(user) ||
      /[\x00-\x1f\x7f]/.test(password)
    ) {
      throw unavailable();
    }

    if (env.DATABASE_URL) {
      const platform = new URL(env.DATABASE_URL);

      if (
        platform.hostname.toLowerCase() === host &&
        decodeURIComponent(platform.username) === user
      ) {
        throw unavailable();
      }
    }

    return {
      host,
      port,
      user,
      password,
      database: WORKFORCE_VALIDATION_SCHEMA,
      ssl: {
        rejectUnauthorized: true,
        verifyIdentity: true,
      },
      connectTimeout: 10000,
      multipleStatements: false,
    };
  } catch {
    throw unavailable();
  }
}
