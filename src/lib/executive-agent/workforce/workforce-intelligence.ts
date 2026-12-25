export const WORKFORCE_INTELLIGENCE_VERSION = "1.0.0";

export async function collectWorkforceIntelligence<
  Workforce,
  Town
>(
  ownerUserId: number,
  dependencies: {
    environment: string | undefined;
    readWorkforce: (ownerUserId: number) => Promise<Workforce>;
    readTown: (ownerUserId: number) => Promise<Town>;
  }
) {
  if (
    !Number.isSafeInteger(ownerUserId) ||
    ownerUserId <= 0
  ) {
    throw new Error("Invalid executive intelligence scope");
  }

  const workforce = await dependencies.readWorkforce(
    ownerUserId
  );

  let town: Town | null = null;

  let townSourceStatus:
    | "available"
    | "unavailable"
    | "environment-restricted" =
      "environment-restricted";

  if (dependencies.environment === "production") {
    try {
      town = await dependencies.readTown(ownerUserId);
      townSourceStatus = "available";
    } catch {
      townSourceStatus = "unavailable";
    }
  }

  return {
    version: WORKFORCE_INTELLIGENCE_VERSION,
    readOnly: true as const,
    accessScope: "authenticated-owner" as const,
    townSourceStatus,
    workforce,
    town,
  };
}
