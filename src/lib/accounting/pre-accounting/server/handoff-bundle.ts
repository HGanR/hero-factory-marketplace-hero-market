import { createWriteStream, existsSync } from "fs";
import { mkdir } from "fs/promises";
import { finished } from "node:stream/promises";
import path from "path";
import archiver from "archiver";
import { getDb } from "@/lib/db";
import { accountingDocumentRecords, taxPreparerHandoffs } from "@/lib/db/schema.pre-accounting";
import { eq } from "drizzle-orm";
import { insertAccountingAuditLog } from "./audit";

export type HandoffPayload = {
  disclaimer: string;
  generatedAt: string;
  profileSummary: Record<string, unknown>;
  readiness: Record<string, unknown> | null;
  documents: Array<Record<string, unknown>>;
  probableForms: Array<Record<string, unknown>> | null;
  quarterlyBreakdown?: Record<string, unknown> | null;
  unresolvedLedgerSummary?: Record<string, unknown> | null;
};

function humanSummary(payload: HandoffPayload): string {
  const lines = [
    "TAX PREPARER HANDOFF PACKET (DRAFT)",
    "===================================",
    "",
    payload.disclaimer,
    "",
    `Generated: ${payload.generatedAt}`,
    "",
    "PROFILE (SUMMARY)",
    JSON.stringify(payload.profileSummary, null, 2),
    "",
  ];
  if (payload.readiness) {
    lines.push("READINESS", JSON.stringify(payload.readiness, null, 2), "");
  }
  lines.push("DOCUMENTS INDEX", JSON.stringify(payload.documents, null, 2), "");
  if (payload.quarterlyBreakdown) {
    lines.push("QUARTERLY", JSON.stringify(payload.quarterlyBreakdown, null, 2), "");
  }
  if (payload.unresolvedLedgerSummary) {
    lines.push("UNRESOLVED / REVIEW", JSON.stringify(payload.unresolvedLedgerSummary, null, 2), "");
  }
  if (payload.probableForms && payload.probableForms.length > 0) {
    lines.push(
      "PROBABLE FORMS (DISCUSSION — NOT A DETERMINATION)",
      JSON.stringify(payload.probableForms, null, 2)
    );
  }
  return lines.join("\n");
}

export async function buildAndStoreHandoffZip(input: {
  userId: number;
  profileId: number;
  handoffId: number;
  payload: HandoffPayload;
  /** Document record ids to include as files in the ZIP (subset of uploaded files). */
  zipDocumentIds: number[];
}): Promise<{ bundleUrl: string; storageKey: string }> {
  // Fail closed until authenticated private export storage is implemented.
  void input;
  throw new Error("Private handoff export is temporarily unavailable");
}
