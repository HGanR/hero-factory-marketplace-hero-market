import { normalizeFinancialCsv, type FinancialColumnMapping } from "./private-document-analysis";

/** Takes ownership of the supplied buffer. No storage, network or free-text output.
 * Clearing the buffer is best effort, not a guarantee of physical memory erasure.
 */
export function analyzeEphemeralFinancialCsv(bytes: ArrayBuffer, mapping: FinancialColumnMapping) {
  try {
    const result = normalizeFinancialCsv(bytes, mapping);
    return {
      transactions: result.transactions.map(({row,date,cents,possibleDuplicate}) => ({row,date,cents,possibleDuplicate})),
      rejectedRows: result.rejected.map(({row}) => row),
      receipt: {
        mode: "ephemeral" as const,
        originalPersistedByProcessor: false,
        networkUsedByProcessor: false,
        descriptionsExcluded: true,
        acceptedCount: result.transactions.length,
        rejectedCount: result.rejected.length,
      },
    };
  } finally {
    new Uint8Array(bytes).fill(0);
  }
}
