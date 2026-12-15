import "server-only";

import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";

const ASSETS = {
  introduction: {
    path: "SOCIAL1.jpg",
    filename: "TroothHurtz-Introduction.jpg",
  },
  trust_education: {
    path: "skipper-promotional/fiduciary-academy.jpg",
    filename: "Fiduciary-Academy.jpg",
  },
  smart_trust: {
    path: "digital-trust/smart-trust-social-banner.jpg",
    filename: "Smart-Trust.jpg",
  },
  trust_vault: {
    path: "social/troo-town-trust-vault-v1.jpg",
    filename: "Troo-Town-Trust-Vault.jpg",
  },
} as const;

export type SkipperPromotionalAssetId = keyof typeof ASSETS;

export type SkipperPromotionalAttachment = {
  filename: string;
  contentType: "image/jpeg";
  bytes: Buffer;
  sha256: string;
};

export async function loadSkipperPromotionalAttachment(
  assetId: SkipperPromotionalAssetId
): Promise<SkipperPromotionalAttachment | null> {
  if (
    process.env.SKIPPER_PROMOTIONAL_ATTACHMENTS_ENABLED !== "true" ||
    !Object.prototype.hasOwnProperty.call(ASSETS, assetId)
  ) return null;

  const asset = ASSETS[assetId];

  // Approval is tied to the exact reviewed file contents.
  const approvedHash = process.env[
    "SKIPPER_PROMO_APPROVED_SHA256_" + assetId.toUpperCase()
  ]?.trim().toLowerCase();

  if (!approvedHash || !/^[a-f0-9]{64}$/.test(approvedHash)) {
    return null;
  }

  try {
    const path = join(process.cwd(), "public", asset.path);
    const info = await stat(path);

    if (
      !info.isFile() ||
      info.size < 4 ||
      info.size > 2097152
    ) return null;

    const bytes = await readFile(path);

    if (
      bytes.length < 4 ||
      bytes.length > 2097152 ||
      bytes[0] !== 0xff ||
      bytes[1] !== 0xd8 ||
      bytes[2] !== 0xff ||
      bytes[bytes.length - 2] !== 0xff ||
      bytes[bytes.length - 1] !== 0xd9
    ) return null;

    const hash = createHash("sha256")
      .update(bytes)
      .digest("hex");

    if (hash !== approvedHash) return null;

    return {
      filename: asset.filename,
      contentType: "image/jpeg",
      bytes,
      sha256: hash,
    };

  } catch {
    return null;
  }
}
