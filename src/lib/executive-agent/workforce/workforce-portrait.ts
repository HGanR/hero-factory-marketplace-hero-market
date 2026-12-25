export const MAX_PORTRAIT_BYTES = 2 * 1024 * 1024;

export const MAX_PORTRAIT_DATA_URI_LENGTH =
  Math.ceil(MAX_PORTRAIT_BYTES / 3) * 4 + 64;

export function isValidPortraitAgentId(
  value: unknown
): value is string {
  return typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,36}$/.test(value);
}

export function decodeWorkforcePortrait(
  value: unknown
) {
  if (
    typeof value !== "string" ||
    value.length > MAX_PORTRAIT_DATA_URI_LENGTH
  ) {
    return null;
  }

  const match = value.match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/
  );

  if (!match) return null;

  const mimeType = match[1];
  const encoded = match[2];

  if (encoded.length % 4 !== 0) return null;

  const bytes = Buffer.from(encoded, "base64");

  if (
    bytes.length === 0 ||
    bytes.length > MAX_PORTRAIT_BYTES ||
    bytes.toString("base64") !== encoded
  ) {
    return null;
  }

  const jpeg =
    bytes.length >= 5 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff &&
    bytes[bytes.length - 1] === 0xd9;

  const png =
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    );

  const webp =
    bytes.length >= 16 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP" &&
    bytes.readUInt32LE(4) + 8 === bytes.length;

  if (
    (mimeType === "image/jpeg" && !jpeg) ||
    (mimeType === "image/png" && !png) ||
    (mimeType === "image/webp" && !webp)
  ) {
    return null;
  }

  return {
    mimeType,
    bytes,
  };
}

export async function handleWorkforcePortrait(
  agentId: unknown,
  dependencies: {
    authorize: () => Promise<number | null>;
    readPortrait: (
      ownerUserId: number,
      agentId: string
    ) => Promise<unknown>;
  }
) {
  try {
    const ownerUserId = await dependencies.authorize();

    if (
      ownerUserId === null ||
      !Number.isSafeInteger(ownerUserId) ||
      ownerUserId <= 0
    ) {
      return { status: 401, portrait: null };
    }

    if (!isValidPortraitAgentId(agentId)) {
      return { status: 400, portrait: null };
    }

    const value = await dependencies.readPortrait(
      ownerUserId,
      agentId
    );

    const portrait = decodeWorkforcePortrait(value);

    if (!portrait) {
      return { status: 404, portrait: null };
    }

    return { status: 200, portrait };
  } catch {
    return { status: 503, portrait: null };
  }
}
