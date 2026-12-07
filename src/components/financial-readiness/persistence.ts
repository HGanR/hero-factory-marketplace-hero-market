/**
 * Browser persistence for Financial Readiness — no extra dependencies.
 */

import { migrateVaultDocumentFromLegacy } from "./migrateState";
import { initialFinancialReadinessState, type FinancialReadinessState } from "./state";


// Fail closed until authenticated encrypted persistence is integrated.
// Legacy records are not read, migrated or silently deleted.
export function loadFinancialReadinessState(): FinancialReadinessState | null {
  return null;
}

export function saveFinancialReadinessState(_state: FinancialReadinessState): void {
  // Session-only beta mode; never write financial records in plaintext.
}

export function clearFinancialReadinessStorage(): void {
  // Do not delete legacy records without explicit migration or deletion consent.
}

/** Merge persisted partial state with defaults so new fields hydrate safely. */
export function mergeWithDefaults(partial: Partial<FinancialReadinessState>): FinancialReadinessState {
  const base = initialFinancialReadinessState;
  return {
    meta: { ...base.meta, ...partial.meta },
    hub: { ...base.hub, ...partial.hub },
    cases: Array.isArray(partial.cases) ? partial.cases : base.cases,
    activities: Array.isArray(partial.activities) ? partial.activities : base.activities,
    documents: Array.isArray(partial.documents)
      ? partial.documents.map((x) => migrateVaultDocumentFromLegacy(x as Parameters<typeof migrateVaultDocumentFromLegacy>[0]))
      : base.documents,
    foundation: {
      ...base.foundation,
      ...partial.foundation,
      utilization: {
        ...base.foundation.utilization,
        ...partial.foundation?.utilization,
      },
      checklist: { ...base.foundation.checklist, ...partial.foundation?.checklist },
      stepCompletion: { ...base.foundation.stepCompletion, ...partial.foundation?.stepCompletion },
    },
    optimization: {
      ...base.optimization,
      ...partial.optimization,
      activeCaseId:
        partial.optimization?.activeCaseId !== undefined
          ? partial.optimization.activeCaseId
          : base.optimization.activeCaseId,
      dispute: { ...base.optimization.dispute, ...partial.optimization?.dispute },
      disputeMeta: { ...base.optimization.disputeMeta, ...partial.optimization?.disputeMeta },
      creditorVerification: {
        ...base.optimization.creditorVerification,
        ...partial.optimization?.creditorVerification,
      },
      negativeItems: Array.isArray(partial.optimization?.negativeItems)
        ? partial.optimization!.negativeItems!
        : base.optimization.negativeItems,
    },
    resolution: {
      ...base.resolution,
      ...partial.resolution,
      activeCaseId:
        partial.resolution?.activeCaseId !== undefined
          ? partial.resolution.activeCaseId
          : base.resolution.activeCaseId,
      validationSources: {
        ...base.resolution.validationSources,
        ...partial.resolution?.validationSources,
      },
      ceaseSources: { ...base.resolution.ceaseSources, ...partial.resolution?.ceaseSources },
      interactions: Array.isArray(partial.resolution?.interactions)
        ? partial.resolution!.interactions!.map((e) => ({
            ...e,
            caseId: e.caseId ?? null,
          }))
        : base.resolution.interactions,
      stepCompletion: { ...base.resolution.stepCompletion, ...partial.resolution?.stepCompletion },
    },
  };
}
