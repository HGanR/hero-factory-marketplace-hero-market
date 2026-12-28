import "server-only";

import type {
  PoolConnection
} from "mysql2/promise";

type SessionClient = Readonly<
  Pick<PoolConnection, "query" | "execute">
>;

export function createValidationDrizzleSession(
  connection: PoolConnection
) {
  let active = true;
  let pending = 0;

  const unavailable = () =>
    new Error("General validation session unavailable.");

  function assertActive(): void {
    if (!active) throw unavailable();
  }

  const query = (async (
    ...args: Parameters<PoolConnection["query"]>
  ) => {
    assertActive();
    pending++;

    try {
      const result = await Reflect.apply(
        connection.query,
        connection,
        args
      );

      assertActive();

      return result;
    } finally {
      pending--;
    }
  }) as PoolConnection["query"];

  const execute = (async (
    ...args: Parameters<PoolConnection["execute"]>
  ) => {
    assertActive();
    pending++;

    try {
      const result = await Reflect.apply(
        connection.execute,
        connection,
        args
      );

      assertActive();

      return result;
    } finally {
      pending--;
    }
  }) as PoolConnection["execute"];

  const client: SessionClient = Object.freeze({
    query,
    execute
  });

  return Object.freeze({
    client,

    close(): void {
      active = false;

      if (pending !== 0) {
        throw new Error(
          "General validation session has unfinished operations."
        );
      }
    }
  });
}
