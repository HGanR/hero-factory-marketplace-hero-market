import "server-only";

import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "@/lib/db/schema";
import { aiAgents } from "@/lib/db/schema";

import {
  skipperWorkforceGovernance,
} from "./workforce-governance-schema";

import type {
  WorkforceCreationStore,
  WorkforceCreationTransaction,
} from "./workforce-atomic-creation";

type Db = MySql2Database<typeof schema>;

/**
 * Internal transaction adapter.
 *
 * This adapter does not authenticate administrators,
 * claim approvals, or authorize operational execution.
 *
 * Do not expose it through public endpoints until
 * workforce lifecycle enforcement is installed.
 */
export function createWorkforceDrizzleCreationStore(
  db: Db
): WorkforceCreationStore {
  return {
    async transaction<T>(
      work: (
        tx: WorkforceCreationTransaction
      ) => Promise<T>
    ): Promise<T> {
      return db.transaction(async tx => {
        return work({
          async insertAgent(row) {
            const [result] = await tx
              .insert(aiAgents)
              .values(row);

            if (result.affectedRows !== 1) {
              throw new Error(
                "Workforce agent insertion was not confirmed."
              );
            }
          },

          async insertGovernance(row) {
            const [result] = await tx
              .insert(skipperWorkforceGovernance)
              .values(row);

            if (result.affectedRows !== 1) {
              throw new Error(
                "Workforce governance insertion was not confirmed."
              );
            }
          },
        });
      });
    },
  };
}
