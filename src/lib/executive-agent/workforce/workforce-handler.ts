export type WorkforceHandlerDependencies<T> = {
  authorize: () => Promise<number | null>;
  readRegistry: (ownerUserId: number) => Promise<T>;
};

/**
 * Authorization must succeed before workforce discovery.
 * Owner scope comes exclusively from authenticated identity.
 */
export async function handleWorkforceRequest<T>(
  deps: WorkforceHandlerDependencies<T>
): Promise<{
  status: number;
  body: unknown;
}> {
  try {
    const ownerUserId = await deps.authorize();

    if (
      ownerUserId === null ||
      !Number.isSafeInteger(ownerUserId) ||
      ownerUserId <= 0
    ) {
      return {
        status: 401,
        body: { error: "Unauthorized" },
      };
    }

    const registry = await deps.readRegistry(ownerUserId);

    return {
      status: 200,
      body: registry,
    };
  } catch {
    return {
      status: 503,
      body: {
        error: "Workforce intelligence unavailable",
      },
    };
  }
}
