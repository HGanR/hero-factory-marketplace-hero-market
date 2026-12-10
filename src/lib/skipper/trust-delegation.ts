import { z } from "zod";
import { JarvaTrustIntakeSchema } from "@/lib/jarva/trust-intake-schema";

const text = z.string().trim().min(1).max(20000);
const assetRef = z.string().trim().min(1).max(2048);
export const CertificateDesignSchema = z.object({
  entityType: z.enum(["Trust","LLC","Corporation","Partnership","Foundation","Nonprofit","Estate","Sole Proprietorship","Grantor","Other"]),
  entityName: text,
  unitsAuthorized: z.number().int().positive().optional(),
  certificatePrefix: text.optional(),
  sealAssetRef: assetRef.optional(),
  watermarkAssetRef: assetRef.optional(),
  qrAssetRef: assetRef.optional(),
  barcodeAssetRef: assetRef.optional(),
  noticeQrAssetRef: assetRef.optional(),
  assetAddressUrl: z.string().url().optional(),
  barcodeOpacity: z.number().min(0).max(1).optional(),
  watermarkOpacity: z.number().min(0).max(1).optional(),
  watermarkScale: z.number().min(0.1).max(2).optional(),
  watermarkRotateDeg: z.number().min(-45).max(45).optional(),
  trusteesDisplayName: text.optional(),
}).strict();

export const TrustDelegationSchema = z.object({
  trustId: z.string().min(10).max(64),
  clientId: z.string().uuid().optional(),
  revocability: z.enum(["revocable","irrevocable"]),
  purpose: z.enum(["general","ecclesiastical"]),
  intake: JarvaTrustIntakeSchema,
  trusteePowers: text,
  distributionTerms: text,
  amendmentAndTerminationTerms: text,
  incapacityAndSuccessionTerms: text,
  certificateOfTrust: z.boolean(),
  beneficialInterest: z.object({
    ownerName: text,
    denominationUSD: z.number().finite().positive(),
    backingAssetIds: z.array(assetRef),
    notes: text.optional(),
    governingInstrumentAuthority: text,
  }).strict().optional(),
  certificateDesign: CertificateDesignSchema.optional(),
}).strict().superRefine((value, ctx) => {
  const required = [
    ["trustName", value.intake.trustName],
    ["governingState", value.intake.governingState],
    ["objectives", value.intake.objectives],
    ["grantor", value.intake.grantor?.name],
    ["trustee", value.intake.trustee?.name],
    ["beneficiariesSummary", value.intake.beneficiariesSummary],
    ["assetScheduleNotesDraft", value.intake.assetScheduleNotesDraft],
  ] as const;
  for (const [field, data] of required) {
    if (!data?.trim()) ctx.addIssue({code: z.ZodIssueCode.custom, path: ["intake",field], message: "Required for draft delegation"});
  }
  if (value.purpose === "ecclesiastical" && !value.intake.spiritualOrEcclesiasticalNotes?.trim()) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ["intake","spiritualOrEcclesiasticalNotes"], message: "Describe ecclesiastical purpose"});
  }
});
export type TrustDelegation = z.infer<typeof TrustDelegationSchema>;
// This contract validates draft intake only. Server-side account authorization,
// asset ownership, jurisdictional review and actual document assembly remain required.
// Never interpret successful validation as permission to sign, issue or mint.
