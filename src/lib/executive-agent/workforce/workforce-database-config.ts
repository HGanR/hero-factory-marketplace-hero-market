export const WORKFORCE_VALIDATION_SCHEMA =
  "skipper_validation";

export const WORKFORCE_DATABASE_ENV =
  "SKIPPER_WORKFORCE_DATABASE_URL";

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

    if (
      !host.endsWith(".tidbcloud.com") &&
      !host.endsWith(".tidb.io")
    ) {
      throw unavailable();
    }

    const port = url.port
      ? Number(url.port)
      : 4000;

    if (
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      throw unavailable();
    }

    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);

    if (
      !user.trim() ||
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
      },
      connectTimeout: 10000,
      multipleStatements: false,
    };
  } catch {
    throw unavailable();
  }
}
