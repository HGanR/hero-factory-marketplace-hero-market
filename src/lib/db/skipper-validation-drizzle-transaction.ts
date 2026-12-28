import "server-only";

import {
  getValidationPoolManager
} from "./skipper-validation-pool-manager";

import {
  createValidationDrizzleSession
} from "./skipper-validation-drizzle-session";

type Manager = ReturnType<
  typeof getValidationPoolManager
>;

type SessionClient = ReturnType<
  typeof createValidationDrizzleSession
>["client"];

export function createValidationDrizzleTransaction(
  manager: Manager = getValidationPoolManager()
) {
  return async function transaction<T>(
    run: (client: SessionClient) => Promise<T>
  ): Promise<T> {
    return manager.transaction(async connection => {
      const session =
        createValidationDrizzleSession(connection);

      let result: T;

      try {
        result = await run(session.client);

      } catch (error) {
        try {
          session.close();
        } catch {
          throw new Error(
            "General validation transaction has unfinished operations."
          );
        }

        throw error;
      }

      // Revoke all client references before commit.
      // Unfinished operations must prevent commit.
      session.close();

      return result;
    });
  };
}
