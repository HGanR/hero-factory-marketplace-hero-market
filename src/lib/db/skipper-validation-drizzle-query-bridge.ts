import "server-only";

import type {
  PoolConnection
} from "mysql2/promise";

import {
  getValidationPoolManager
} from "./skipper-validation-pool-manager";

type Manager = ReturnType<
  typeof getValidationPoolManager
>;

type QueryBridge = Readonly<
  Pick<PoolConnection, "query" | "execute">
>;

export function createValidationDrizzleQueryBridge(
  manager: Manager = getValidationPoolManager()
): QueryBridge {

  const query = ((
    ...args: Parameters<PoolConnection["query"]>
  ) => {
    return manager.withConnection(
      async connection => {
        return Reflect.apply(
          connection.query,
          connection,
          args
        );
      }
    );
  }) as PoolConnection["query"];

  const execute = ((
    ...args: Parameters<PoolConnection["execute"]>
  ) => {
    return manager.withConnection(
      async connection => {
        return Reflect.apply(
          connection.execute,
          connection,
          args
        );
      }
    );
  }) as PoolConnection["execute"];

  return Object.freeze({
    query,
    execute
  });
}
