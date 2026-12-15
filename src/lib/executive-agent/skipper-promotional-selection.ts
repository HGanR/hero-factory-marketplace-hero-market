import type {
  SkipperPromotionalAssetId,
} from "./skipper-promotional-assets";

export function selectSkipperPromotionalAsset(
  bodyText: string
): SkipperPromotionalAssetId | null {
  if (
    typeof bodyText !== "string" ||
    !bodyText.trim() ||
    bodyText.length > 16000
  ) return null;

  // Exclude common quoted correspondence boundaries.
  const authored = bodyText
    .split(/\r?\n/)
    .filter(line => !/^\s*>/.test(line))
    .join("\n")
    .split(/\n\s*(?:On .+ wrote:|[- ]*Original Message[- ]*)/i)[0]
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  if (
    /\b(unsubscribe|opt[\s-]*out|stop|no thanks|not interested)\b/.test(authored) ||
    /\b(do not|don't|never|without)\b.{0,60}\b(send|attach|brochure|flyer|image)\b/.test(authored)
  ) return null;

  const requestsMaterial =
    /\b(send|share|attach|show|provide)\b.{0,100}\b(brochure|flyer|image|graphic|visual|infographic)\b/.test(authored);

  if (!requestsMaterial) return null;

  const beginner =
    /\b(beginner|novice|new to trusts|no experience|never administered|just starting)\b/.test(authored);

  const education =
    /\b(workshop|workshops|trust education|fiduciary academy|trust fundamentals|training)\b/.test(authored);

  const software =
    /\b(smart trust|smart trust os|desktop software)\b/.test(authored);

  const experienced =
    /\b(i administer|i manage an existing trust|experienced trustee|i have administered)\b/.test(authored);

  if (beginner) {
    return education ? "trust_education" : null;
  }

  if (education) return "trust_education";

  if (software && experienced) return "smart_trust";

  if (/\b(trust vault|digital trust recordkeeping)\b/.test(authored)) {
    return "trust_vault";
  }

  if (/\b(platform overview|troothhurtz introduction|general introduction)\b/.test(authored)) {
    return "introduction";
  }

  return null;
}
