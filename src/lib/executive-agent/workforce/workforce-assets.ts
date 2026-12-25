/**
 * Owner-scoped visual identity metadata.
 *
 * Does not expose binary image data, private storage paths,
 * credentials, or character download URLs.
 */

export type WorkforceProfileAssetSource = {
  agentId: string;
  userId: number;
  hasProfileImage: boolean;
};

export type WorkforceCharacterAssetSource = {
  agentId: string;
  userId: number;
  assetId: string;
  byteLength: number;
  animationNames: unknown;
  revision: number;
};

export type WorkforceAssetStatus =
  | "available"
  | "missing"
  | "unknown";

export function resolveWorkforceAssets(input: {
  ownerUserId: number;
  agentId: string;
  profiles: readonly WorkforceProfileAssetSource[] | null;
  characters: readonly WorkforceCharacterAssetSource[] | null;
}) {
  if (
    !Number.isSafeInteger(input.ownerUserId) ||
    input.ownerUserId <= 0 ||
    !input.agentId.trim()
  ) {
    throw new Error("Invalid workforce asset scope");
  }

  const profiles = (input.profiles ?? []).filter(
    (record) =>
      record.userId === input.ownerUserId &&
      record.agentId === input.agentId
  );

  const characters = (input.characters ?? []).filter(
    (record) =>
      record.userId === input.ownerUserId &&
      record.agentId === input.agentId
  );

  if (profiles.length > 1 || characters.length > 1) {
    throw new Error("Ambiguous workforce asset identity");
  }

  const profile = profiles[0];
  const character = characters[0];

  let animationNames: unknown = character?.animationNames;

  if (typeof animationNames === "string") {
    try {
      animationNames = JSON.parse(animationNames);
    } catch {
      animationNames = null;
    }
  }

  const animations = Array.isArray(animationNames)
    ? animationNames.filter(
        (name): name is string =>
          typeof name === "string" &&
          name.trim().length > 0
      )
    : null;

  const profileStatus: WorkforceAssetStatus =
    input.profiles === null
      ? "unknown"
      : profile?.hasProfileImage
        ? "available"
        : "missing";

  const characterStatus: WorkforceAssetStatus =
    input.characters === null
      ? "unknown"
      : character
        ? "available"
        : "missing";

  return {
    agentId: input.agentId,
    profile: {
      status: profileStatus,
    },
    character: {
      status: characterStatus,
      assetId: character?.assetId ?? null,
      byteLength: character?.byteLength ?? null,
      revision: character?.revision ?? null,
      animationCount: animations?.length ?? null,
      animationNames: animations,
    },
  };
}
